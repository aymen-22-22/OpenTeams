"""The LiveKit server: access passes for browsers, and who is in a room right now."""

import logging
from datetime import timedelta
from typing import Any

import httpx
import jwt

from app.core import clock
from app.core.settings import get_settings

log = logging.getLogger(__name__)

PASS_TTL = timedelta(hours=6)  # LiveKit only checks it when joining (and reconnecting)


def _token(subject: str, video: dict[str, Any], ttl: timedelta, name: str = "") -> str:
    s = get_settings()
    now = clock.now()
    claims: dict[str, Any] = {
        "iss": s.livekit_api_key,
        "sub": subject,
        "nbf": int(now.timestamp()) - 30,  # small allowance for clock differences
        "exp": int((now + ttl).timestamp()),
        "video": video,
    }
    if name:
        claims["name"] = name
    return jwt.encode(claims, s.livekit_api_secret, algorithm="HS256")


def join_pass(room: str, identity: str, name: str) -> str:
    """Lets one person join one room, with camera, microphone and screen sharing."""
    grants = {
        "room": room,
        "roomJoin": True,
        "canPublish": True,
        "canSubscribe": True,
        "canPublishData": True,
    }
    return _token(identity, grants, PASS_TTL, name)


async def participants(
    room: str, transport: httpx.AsyncBaseTransport | None = None
) -> list[dict[str, str]]:
    """People in the room now ({identity, name}). Empty if the room is empty or LiveKit is down."""
    s = get_settings()
    token = _token("openteams-api", {"room": room, "roomAdmin": True}, timedelta(minutes=1))
    try:
        async with httpx.AsyncClient(timeout=5, transport=transport) as client:
            r = await client.post(
                f"{s.livekit_api_url.rstrip('/')}/twirp/livekit.RoomService/ListParticipants",
                json={"room": room},
                headers={"Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError as exc:
        log.warning("livekit unreachable: %s", type(exc).__name__)
        return []
    if r.status_code != 200:  # "not_found" when nobody has joined yet
        return []
    return [
        {"identity": str(p.get("identity", "")), "name": str(p.get("name", ""))}
        for p in r.json().get("participants", [])
    ]
