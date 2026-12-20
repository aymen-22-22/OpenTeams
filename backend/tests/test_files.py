import io
from collections.abc import AsyncIterator
from dataclasses import dataclass
from urllib.parse import quote

import pypdfium2 as pdfium
import pytest
from httpx import AsyncClient, Response

from app.files.preview import WIDTH, render_first_page
from tests.conftest import FakeClock, logged_in


@dataclass
class Room:
    amina: AsyncClient
    lucas: AsyncClient
    karim: AsyncClient  # outsider
    conversation_id: str


@pytest.fixture
async def room() -> AsyncIterator[Room]:
    amina, _ = await logged_in("amina@example.com")
    lucas, lucas_user = await logged_in("lucas@example.com")
    karim, _ = await logged_in("karim@example.com")
    r = await amina.post("/api/v1/conversations/direct", json={"user_id": str(lucas_user.id)})
    yield Room(amina, lucas, karim, r.json()["id"])
    for c in (amina, lucas, karim):
        await c.aclose()


async def upload(client: AsyncClient, conv: str, name: str, data: bytes = b"hello") -> Response:
    return await client.post(
        f"/api/v1/conversations/{conv}/files",
        content=data,
        headers={"X-File-Name": quote(name), "Content-Type": "application/octet-stream"},
    )


async def download(client: AsyncClient, file_id: str, **params: int) -> bytes:
    link = await client.get(f"/api/v1/files/{file_id}/download-url", params=params)
    assert link.status_code == 200
    r = await client.get(link.json()["url"])
    assert r.status_code == 200
    return r.content


async def test_upload_list_download(room: Room) -> None:
    r = await upload(room.amina, room.conversation_id, "rapport été.pdf", b"%PDF-1.7 data")
    assert r.status_code == 201
    file = r.json()
    assert file["name"] == "rapport été.pdf"
    assert file["kind"] == "pdf"
    assert file["size"] == 13
    listed = (await room.lucas.get(f"/api/v1/conversations/{room.conversation_id}/files")).json()
    assert [f["id"] for f in listed] == [file["id"]]
    assert await download(room.lucas, file["id"]) == b"%PDF-1.7 data"


async def test_download_is_forced_attachment(room: Room) -> None:
    file = (await upload(room.amina, room.conversation_id, "photo.png")).json()
    link = (await room.amina.get(f"/api/v1/files/{file['id']}/download-url")).json()
    r = await room.amina.get(link["url"])
    assert r.headers["content-disposition"].startswith("attachment;")
    assert r.headers["content-type"] == "application/octet-stream"
    assert r.headers["x-content-type-options"] == "nosniff"


async def test_same_name_creates_version(room: Room) -> None:
    v1 = (await upload(room.amina, room.conversation_id, "budget.xlsx", b"one")).json()
    v2 = (await upload(room.lucas, room.conversation_id, "budget.xlsx", b"two!")).json()
    assert v2["id"] == v1["id"]
    assert v2["current_version"] == 2
    assert v2["size"] == 4
    assert await download(room.amina, v1["id"]) == b"two!"
    assert await download(room.amina, v1["id"], version=1) == b"one"


async def test_filter_by_kind(room: Room) -> None:
    await upload(room.amina, room.conversation_id, "a.pdf")
    await upload(room.amina, room.conversation_id, "b.png")
    url = f"/api/v1/conversations/{room.conversation_id}/files"
    images = (await room.amina.get(url, params={"kind": "image"})).json()
    assert [f["name"] for f in images] == ["b.png"]
    assert (await room.amina.get(url, params={"kind": "exe"})).status_code == 422


async def test_path_in_name_is_stripped(room: Room) -> None:
    r = await upload(room.amina, room.conversation_id, "../../etc/notes.txt")
    assert r.json()["name"] == "notes.txt"


async def test_disallowed_types_rejected(room: Room) -> None:
    for name in ("virus.exe", "page.html", "image.svg", "script.sh", "noextension"):
        r = await upload(room.amina, room.conversation_id, name)
        assert r.status_code == 415, name


async def test_upload_validation(room: Room) -> None:
    url = f"/api/v1/conversations/{room.conversation_id}/files"
    assert (await room.amina.post(url, content=b"x")).status_code == 422  # no X-File-Name
    assert (await upload(room.amina, room.conversation_id, "...")).status_code == 422
    assert (await upload(room.amina, room.conversation_id, "empty.txt", b"")).status_code == 422


async def test_too_large_rejected_and_not_stored(room: Room) -> None:
    big = b"x" * (1024 * 1024 + 1)  # limit is 1 MB in tests
    assert (await upload(room.amina, room.conversation_id, "big.zip", big)).status_code == 413
    files = (await room.amina.get(f"/api/v1/conversations/{room.conversation_id}/files")).json()
    assert files == []


async def test_outsider_cannot_upload_list_or_download(room: Room) -> None:
    file = (await upload(room.amina, room.conversation_id, "secret.pdf")).json()
    assert (await upload(room.karim, room.conversation_id, "x.pdf")).status_code == 404
    url = f"/api/v1/conversations/{room.conversation_id}/files"
    assert (await room.karim.get(url)).status_code == 404
    assert (await room.karim.get(f"/api/v1/files/{file['id']}/download-url")).status_code == 404


async def test_files_require_auth(client: AsyncClient, room: Room) -> None:
    assert (
        await client.get(f"/api/v1/conversations/{room.conversation_id}/files")
    ).status_code == 401
    assert (await upload(client, room.conversation_id, "a.pdf")).status_code == 401


async def test_download_link_expires(room: Room, fake_clock: FakeClock) -> None:
    file = (await upload(room.amina, room.conversation_id, "a.pdf")).json()
    link = (await room.amina.get(f"/api/v1/files/{file['id']}/download-url")).json()
    fake_clock.advance(minutes=6)
    assert (await room.amina.get(link["url"])).status_code == 410


async def test_forged_download_token(room: Room) -> None:
    assert (await room.amina.get("/api/v1/files/download?token=abc")).status_code == 403


async def test_unknown_version(room: Room) -> None:
    file = (await upload(room.amina, room.conversation_id, "a.pdf")).json()
    r = await room.amina.get(f"/api/v1/files/{file['id']}/download-url", params={"version": 9})
    assert r.status_code == 404


# --- files sent with a message ----------------------------------------------------------

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


async def send(client: AsyncClient, conv: str, **body: object) -> Response:
    return await client.post(f"/api/v1/conversations/{conv}/messages", json=body)


async def test_message_with_attachments_and_no_text(room: Room) -> None:
    pic = (await upload(room.amina, room.conversation_id, "photo.png", PNG)).json()
    doc = (await upload(room.amina, room.conversation_id, "devis.pdf")).json()
    r = await send(room.amina, room.conversation_id, body="", file_ids=[pic["id"], doc["id"]])
    assert r.status_code == 201
    assert r.json()["body"] == "" and [f["name"] for f in r.json()["files"]] == [
        "photo.png",
        "devis.pdf",
    ]
    page = (await room.lucas.get(f"/api/v1/conversations/{room.conversation_id}/messages")).json()
    assert [f["kind"] for f in page["items"][-1]["files"]] == ["image", "pdf"]
    # The other member is told what was sent.
    note = (await room.lucas.get("/api/v1/notifications")).json()["items"][0]
    assert note["body"] == "📎 photo.png, devis.pdf"
    # Still listed in the Files tab.
    assert (
        len((await room.lucas.get(f"/api/v1/conversations/{room.conversation_id}/files")).json())
        == 2
    )


async def test_attachment_rules(room: Room) -> None:
    mine = (await upload(room.amina, room.conversation_id, "a.pdf")).json()
    theirs = (await upload(room.lucas, room.conversation_id, "b.pdf")).json()
    conv = room.conversation_id
    # Someone else's upload cannot be attached by me.
    assert (await send(room.amina, conv, body="x", file_ids=[theirs["id"]])).status_code == 422
    # Unknown file.
    assert (
        await send(room.amina, conv, body="x", file_ids=["00000000-0000-0000-0000-000000000000"])
    ).status_code == 422
    # A file already sent with a message cannot be attached again.
    assert (await send(room.amina, conv, body="x", file_ids=[mine["id"]])).status_code == 201
    assert (await send(room.amina, conv, body="y", file_ids=[mine["id"]])).status_code == 422
    # A message needs text or a file; at most 10 files.
    assert (await send(room.amina, conv, body="  ")).status_code == 422
    assert (await send(room.amina, conv, body="x", file_ids=[mine["id"]] * 11)).status_code == 422
    # Files of another conversation cannot be attached.
    other = (
        await room.amina.post(
            "/api/v1/conversations/direct",
            json={"user_id": str((await room.karim.get("/api/v1/users/me")).json()["id"])},
        )
    ).json()["id"]
    elsewhere = (await upload(room.amina, other, "c.pdf")).json()
    assert (await send(room.amina, conv, body="x", file_ids=[elsewhere["id"]])).status_code == 422
    # Nothing half-done: the refused messages were not stored.
    page = (await room.amina.get(f"/api/v1/conversations/{conv}/messages")).json()
    assert [m["body"] for m in page["items"]] == ["x"]


async def test_deleted_message_hides_its_files(room: Room) -> None:
    pic = (await upload(room.amina, room.conversation_id, "photo.png", PNG)).json()
    msg = (await send(room.amina, room.conversation_id, file_ids=[pic["id"]])).json()
    await room.amina.delete(f"/api/v1/messages/{msg['id']}")
    page = (await room.lucas.get(f"/api/v1/conversations/{room.conversation_id}/messages")).json()
    assert page["items"][-1]["files"] == []


async def test_pictures_can_be_shown_inline_safely(room: Room) -> None:
    pic = (await upload(room.amina, room.conversation_id, "photo.png", PNG)).json()
    link = await room.lucas.get(
        f"/api/v1/files/{pic['id']}/download-url", params={"inline": "true"}
    )
    assert link.status_code == 200
    r = await room.lucas.get(link.json()["url"])
    assert r.status_code == 200 and r.content == PNG
    assert r.headers["content-type"] == "image/png"
    assert r.headers["content-disposition"].startswith("inline")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in r.headers["content-security-policy"]
    # Other types are never inline; outsiders get nothing.
    doc = (await upload(room.amina, room.conversation_id, "page.pdf")).json()
    assert (
        await room.lucas.get(f"/api/v1/files/{doc['id']}/download-url", params={"inline": "true"})
    ).status_code == 422
    assert (
        await room.karim.get(f"/api/v1/files/{pic['id']}/download-url", params={"inline": "true"})
    ).status_code == 404
    # A normal link is still a forced download.
    plain = await room.lucas.get(f"/api/v1/files/{pic['id']}/download-url")
    r = await room.lucas.get(plain.json()["url"])
    assert (
        r.headers["content-disposition"].startswith("attachment")
        and r.headers["content-type"] == "application/octet-stream"
    )


async def test_resending_the_same_name_keeps_each_message_its_own_version(room: Room) -> None:
    conv = room.conversation_id
    v1 = (await upload(room.amina, conv, "photo.png", PNG + b"one")).json()
    first = (await send(room.amina, conv, file_ids=[v1["id"]])).json()
    v2 = (await upload(room.amina, conv, "photo.png", PNG + b"two-longer")).json()
    assert v2["id"] == v1["id"] and v2["current_version"] == 2  # same file, new version
    second = await send(room.amina, conv, body="encore", file_ids=[v2["id"]])
    assert second.status_code == 201  # not refused because the file was sent before
    page = (await room.lucas.get(f"/api/v1/conversations/{conv}/messages")).json()
    shown = {m["id"]: m["files"][0]["current_version"] for m in page["items"]}
    assert shown == {first["id"]: 1, second.json()["id"]: 2}
    # Each message's picture is its own version.
    assert await download(room.lucas, v1["id"], version=1) == PNG + b"one"
    assert await download(room.lucas, v1["id"], version=2) == PNG + b"two-longer"


# First-page previews of PDF files


def make_pdf(width: float = 595, height: float = 842) -> bytes:
    doc = pdfium.PdfDocument.new()
    doc.new_page(width, height)
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


async def preview(
    client: AsyncClient, file_id: str, **params: str
) -> tuple[int, bytes, dict[str, str]]:
    link = await client.get(
        f"/api/v1/files/{file_id}/download-url", params={"preview": "true", **params}
    )
    if link.status_code != 200:
        return link.status_code, b"", {}
    r = await client.get(link.json()["url"])
    return r.status_code, r.content, dict(r.headers)


async def test_pdf_preview_is_a_safe_jpeg_made_once(room: Room) -> None:
    pdf = (await upload(room.amina, room.conversation_id, "report.pdf", make_pdf())).json()
    status, body, headers = await preview(room.lucas, pdf["id"])
    assert status == 200 and body.startswith(b"\xff\xd8")
    assert headers["content-type"] == "image/jpeg"
    assert headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in headers["content-security-policy"]
    # The second time it is read back from storage: the same picture.
    assert (await preview(room.amina, pdf["id"], version="1"))[1] == body


async def test_preview_only_for_members_and_pdfs(room: Room) -> None:
    pdf = (await upload(room.amina, room.conversation_id, "report.pdf", make_pdf())).json()
    doc = (await upload(room.amina, room.conversation_id, "notes.docx")).json()
    assert (await preview(room.karim, pdf["id"]))[0] == 404  # outsider
    assert (await preview(room.lucas, doc["id"]))[0] == 422  # not a PDF


async def test_broken_pdf_has_no_preview(room: Room) -> None:
    bad = (await upload(room.amina, room.conversation_id, "broken.pdf", b"not a pdf")).json()
    assert (await preview(room.lucas, bad["id"]))[0] == 404


def test_tall_pages_show_only_the_top() -> None:
    from PIL import Image

    jpeg = render_first_page(make_pdf(600, 3000))
    assert jpeg is not None
    image = Image.open(io.BytesIO(jpeg))
    assert image.width == WIDTH and image.height <= round(WIDTH * 1.42) + 1
