"""Video calls in a conversation (direct chat, channel or task chat), through LiveKit."""

import uuid

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app.admin import audit
from app.auth.deps import DB, CurrentUser
from app.calls import livekit
from app.chat.access import require_conversation
from app.chat.events import commit_and_publish
from app.chat.models import ConversationMember
from app.core.errors import AppError
from app.core.settings import get_settings
from app.reminders.models import NotificationType
from app.reminders.notify import notify, push

router = APIRouter(prefix="/conversations/{conversation_id}/call", tags=["calls"])


class Participant(BaseModel):
    id: str
    name: str


class CallState(BaseModel):
    enabled: bool
    participants: list[Participant]


class CallPass(BaseModel):
    url: str  # empty: this site
    token: str


def room_of(conversation_id: uuid.UUID) -> str:
    return f"conv-{conversation_id}"


async def _in_call(conversation_id: uuid.UUID) -> list[Participant]:
    people = await livekit.participants(room_of(conversation_id))
    return [Participant(id=p["identity"], name=p["name"]) for p in people]


@router.get("", response_model=CallState)
async def call_state(conversation_id: uuid.UUID, user: CurrentUser, db: DB) -> CallState:
    """Whether calls are set up, and who is in this conversation's call right now."""
    await require_conversation(db, conversation_id, user.id)
    if not get_settings().calls_enabled:
        return CallState(enabled=False, participants=[])
    return CallState(enabled=True, participants=await _in_call(conversation_id))


@router.post("/join", response_model=CallPass)
async def join_call(conversation_id: uuid.UUID, user: CurrentUser, db: DB) -> CallPass:
    """A pass for this conversation's call. Starting a call alerts the other members."""
    await require_conversation(db, conversation_id, user.id)
    settings = get_settings()
    if not settings.calls_enabled:
        raise AppError("calls_disabled", "Video calls are not set up", 503)

    starting = all(p.id == str(user.id) for p in await _in_call(conversation_id))
    created = []
    if starting:  # in-app and push only: an email would arrive after the call
        others = await db.scalars(
            select(ConversationMember.user_id).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id != user.id,
            )
        )
        link = f"/conversations/{conversation_id}"
        created = [
            await notify(
                db,
                uid,
                NotificationType.MESSAGE,
                f"📞 {user.display_name}",
                "",
                link,
                allow_email=False,
            )
            for uid in list(others)
        ]
    audit.record(db, user.id, "call.joined", "conversation", conversation_id)
    event = "call.started" if starting else "call.joined"
    await commit_and_publish(
        db, conversation_id, event, {"user_id": str(user.id), "name": user.display_name}
    )
    await push(db, created)
    token = livekit.join_pass(room_of(conversation_id), str(user.id), user.display_name)
    return CallPass(url=settings.livekit_url, token=token)
