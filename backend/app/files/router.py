import uuid
from datetime import timedelta
from typing import Annotated, Literal
from urllib.parse import quote, unquote

import jwt
from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import select

from app.admin import audit
from app.auth.deps import DB, CurrentUser
from app.chat.access import require_conversation
from app.chat.events import commit_and_publish
from app.core import clock
from app.core.errors import AppError
from app.core.settings import get_settings
from app.core.storage import get_storage
from app.files.models import File, FileVersion
from app.files.preview import can_preview, first_page
from app.files.schemas import DownloadUrl, FileOut
from app.files.service import max_bytes, store_file
from app.reminders.models import NotificationType
from app.reminders.notify import notify_members, push

router = APIRouter(tags=["files"])

Kind = Literal["pdf", "spreadsheet", "document", "image", "other"]


@router.post("/conversations/{conversation_id}/files", response_model=FileOut, status_code=201)
async def upload_file(
    conversation_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    db: DB,
    x_file_name: Annotated[str, Header(max_length=1024)],
    content_length: Annotated[int | None, Header()] = None,
) -> FileOut:
    """Upload the raw request body as a file. The name is sent URL-encoded in X-File-Name."""
    await require_conversation(db, conversation_id, user.id)
    if content_length is not None and content_length > max_bytes():
        raise AppError("too_large", "File is too large", 413)
    file = await store_file(db, conversation_id, user.id, unquote(x_file_name), request.stream())
    out = FileOut.model_validate(file)
    created = await notify_members(
        db, conversation_id, user.id, NotificationType.FILE, file.name, user.display_name
    )
    await commit_and_publish(db, conversation_id, "file.created", out.model_dump(mode="json"))
    await push(db, created)
    return out


@router.get("/conversations/{conversation_id}/files", response_model=list[FileOut])
async def list_files(
    conversation_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    kind: Kind | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
) -> list[File]:
    await require_conversation(db, conversation_id, user.id)
    query = select(File).where(File.conversation_id == conversation_id)
    if kind:
        query = query.where(File.kind == kind)
    return list(await db.scalars(query.order_by(File.updated_at.desc()).limit(limit)))


@router.get("/files/{file_id}/download-url", response_model=DownloadUrl)
async def download_url(
    file_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    version: Annotated[int | None, Query(ge=1)] = None,
    inline: bool = False,
    preview: bool = False,
) -> DownloadUrl:
    """Short-lived signed link. Membership is checked here, when the link is created.

    `inline` (pictures only: PNG, JPEG, GIF, WEBP) lets the browser show it in the chat.
    `preview` (PDF only) links to a picture of the first page instead of the file.
    """
    file = await db.get(File, file_id)
    if file is None:
        raise AppError("not_found", "File not found", 404)
    await require_conversation(db, file.conversation_id, user.id)
    v = await db.scalar(
        select(FileVersion).where(
            FileVersion.file_id == file_id, FileVersion.version == (version or file.current_version)
        )
    )
    if v is None:
        raise AppError("not_found", "Version not found", 404)

    settings = get_settings()
    if inline and _inline_type(file.name) is None:
        raise AppError("not_inline", "Only pictures can be shown inline", 422)
    if preview and not can_preview(file.name):
        raise AppError("no_preview", "Only PDF files have a preview", 422)
    token = jwt.encode(
        {
            "vid": str(v.id),
            "uid": str(user.id),
            "inl": inline,
            "pv": preview,
            "exp": clock.now() + timedelta(seconds=settings.download_url_seconds),
        },
        settings.secret_key,
        algorithm="HS256",
    )
    if not (inline or preview):  # what the chat shows is not a download
        audit.record(db, user.id, "file.download_link", "file", file.id, version=v.version)
    await db.commit()
    return DownloadUrl(
        url=f"/api/v1/files/download?token={token}", expires_in=settings.download_url_seconds
    )


@router.get("/files/download")
async def download(token: str, db: DB) -> Response:
    try:
        claims = jwt.decode(
            token, get_settings().secret_key, algorithms=["HS256"], options={"verify_exp": False}
        )
        if claims["exp"] <= clock.now().timestamp():
            raise AppError("link_expired", "Download link expired", 410)
        version = await db.get(FileVersion, uuid.UUID(claims["vid"]))
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise AppError("invalid_link", "Invalid download link", 403) from exc
    file = await db.get(File, version.file_id) if version else None
    if version is None or file is None:
        raise AppError("not_found", "File not found", 404)

    if claims.get("pv"):
        jpeg = await first_page(version.storage_key)
        if jpeg is None:
            raise AppError("no_preview", "This file has no preview", 404)
        return Response(jpeg, media_type="image/jpeg", headers=_SHOWN)

    picture = _inline_type(file.name) if claims.get("inl") else None
    headers = {
        # Downloads are never rendered; pictures (raster formats only, never SVG) may be shown,
        # in a sandbox with no script, so uploaded content cannot run in our origin.
        "Content-Disposition": f"{'inline' if picture else 'attachment'}; "
        f"filename*=UTF-8''{quote(file.name)}",
        "Content-Length": str(version.size),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=300" if picture else "private, no-store",
    }
    return StreamingResponse(
        get_storage().open(version.storage_key),
        media_type=picture or "application/octet-stream",
        headers=headers,
    )


# Headers for what the chat shows (pictures, PDF previews): no script, no sniffing.
_SHOWN = {
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private, max-age=300",
}

INLINE_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "gif": "image/gif",
    "webp": "image/webp",
}


def _inline_type(name: str) -> str | None:
    return INLINE_TYPES.get(name.rsplit(".", 1)[-1].lower()) if "." in name else None
