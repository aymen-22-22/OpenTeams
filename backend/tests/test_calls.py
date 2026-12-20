"""Video calls: passes only for members, who is in the call, alerts when a call starts."""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

import httpx
import jwt
import pytest
from httpx import AsyncClient

from app.calls import livekit
from app.core.settings import get_settings
from tests.conftest import logged_in

KEY, SECRET = "devkey", "a-livekit-secret-of-at-least-32-chars"


@dataclass
class FakeLiveKit:
    """Who is in each room, as LiveKit would answer."""

    rooms: dict[str, list[dict[str, str]]] = field(default_factory=dict)

    async def participants(self, room: str) -> list[dict[str, str]]:
        return self.rooms.get(room, [])


@dataclass
class Call:
    amina: AsyncClient
    lucas: AsyncClient
    karim: AsyncClient  # not in the conversation
    lucas_id: str
    conversation_id: str
    lk: FakeLiveKit


@pytest.fixture
async def call(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Call]:
    monkeypatch.setattr(get_settings(), "livekit_api_key", KEY)
    monkeypatch.setattr(get_settings(), "livekit_api_secret", SECRET)
    lk = FakeLiveKit()
    monkeypatch.setattr(livekit, "participants", lk.participants)
    amina, _ = await logged_in("amina@example.com")
    lucas, lucas_user = await logged_in("lucas@example.com")
    karim, _ = await logged_in("karim@example.com")
    r = await amina.post("/api/v1/conversations/direct", json={"user_id": str(lucas_user.id)})
    yield Call(amina, lucas, karim, str(lucas_user.id), r.json()["id"], lk)
    for c in (amina, lucas, karim):
        await c.aclose()


def url(c: Call, path: str = "") -> str:
    return f"/api/v1/conversations/{c.conversation_id}/call{path}"


async def test_join_gives_a_pass_for_this_room_only(call: Call) -> None:
    r = await call.lucas.post(url(call, "/join"))
    assert r.status_code == 200
    claims = jwt.decode(r.json()["token"], SECRET, algorithms=["HS256"])
    assert claims["iss"] == KEY and claims["sub"] == call.lucas_id
    assert claims["video"]["room"] == f"conv-{call.conversation_id}"
    assert claims["video"]["roomJoin"] is True and "roomAdmin" not in claims["video"]


async def test_starting_a_call_alerts_the_others_once(call: Call) -> None:
    await call.amina.post(url(call, "/join"))
    notes = (await call.lucas.get("/api/v1/notifications")).json()
    assert [n["title"] for n in notes["items"]] == ["📞 Amina"]
    # Joining a call already running alerts nobody.
    call.lk.rooms[f"conv-{call.conversation_id}"] = [{"identity": "x", "name": "Amina"}]
    before = len((await call.amina.get("/api/v1/notifications")).json()["items"])
    await call.lucas.post(url(call, "/join"))
    assert len((await call.amina.get("/api/v1/notifications")).json()["items"]) == before


async def test_state_lists_who_is_in_the_call(call: Call) -> None:
    call.lk.rooms[f"conv-{call.conversation_id}"] = [{"identity": "u1", "name": "Amina"}]
    state = (await call.lucas.get(url(call))).json()
    assert state == {"enabled": True, "participants": [{"id": "u1", "name": "Amina"}]}


async def test_outsiders_get_nothing(call: Call) -> None:
    assert (await call.karim.get(url(call))).status_code == 404
    assert (await call.karim.post(url(call, "/join"))).status_code == 404


async def test_calls_off_until_configured(call: Call, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "livekit_api_secret", "")
    assert (await call.lucas.get(url(call))).json() == {"enabled": False, "participants": []}
    r = await call.lucas.post(url(call, "/join"))
    assert r.status_code == 503 and r.json()["error"]["code"] == "calls_disabled"


async def test_participants_asks_livekit_with_an_admin_pass(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "livekit_api_key", KEY)
    monkeypatch.setattr(get_settings(), "livekit_api_secret", SECRET)
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if json.loads(request.content)["room"] == "empty":
            return httpx.Response(404, json={"code": "not_found"})
        return httpx.Response(200, json={"participants": [{"identity": "u1", "name": "Amina"}]})

    transport = httpx.MockTransport(handler)
    assert await livekit.participants("conv-1", transport) == [{"identity": "u1", "name": "Amina"}]
    assert await livekit.participants("empty", transport) == []
    token = seen[0].headers["authorization"].removeprefix("Bearer ")
    grants = jwt.decode(token, SECRET, algorithms=["HS256"])["video"]
    assert grants == {"room": "conv-1", "roomAdmin": True}
    assert seen[0].url.path == "/twirp/livekit.RoomService/ListParticipants"

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    assert await livekit.participants("conv-1", httpx.MockTransport(down)) == []
