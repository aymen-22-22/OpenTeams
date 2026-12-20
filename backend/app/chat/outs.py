"""Messages as the API returns them: with the files sent along (one query for a whole page)."""

import uuid
from collections import defaultdict
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.chat.models import Message
from app.chat.schemas import MessageOut
from app.files.models import File, FileVersion
from app.files.schemas import FileOut


async def message_outs(db: AsyncSession, messages: Sequence[Message]) -> list[MessageOut]:
    ids = [m.id for m in messages]
    by_message: dict[uuid.UUID, list[FileOut]] = defaultdict(list)
    if ids:
        rows = await db.execute(
            select(FileVersion, File)
            .join(File, File.id == FileVersion.file_id)
            .where(FileVersion.message_id.in_(ids))
            .order_by(FileVersion.created_at)
        )
        for version, file in rows.all():
            assert version.message_id is not None
            # The version sent with this message, even if the file was updated since.
            out = FileOut.model_validate(file).model_copy(
                update={"current_version": version.version, "size": version.size}
            )
            by_message[version.message_id].append(out)
    return [
        # A deleted message keeps its files in the Files tab, but no longer shows them.
        MessageOut.of(m).model_copy(update={"files": [] if m.deleted_at else by_message[m.id]})
        for m in messages
    ]


async def message_out(db: AsyncSession, message: Message) -> MessageOut:
    return (await message_outs(db, [message]))[0]
