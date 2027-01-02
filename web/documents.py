"""Pet document attachments — vaccination certificates, lab results,
insurance papers, photos for the vet, etc. One record = one file.

Storage mirrors the pet-photo path in ``web/pets.py``: images go through
``optimize_image`` (WebP, resized) before landing in GridFS; everything
else (PDF) is stored byte-for-byte with its original content type.
"""

import os
import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote
from uuid import uuid4

from flask import Blueprint, g, jsonify, make_response, redirect, request, url_for
from flask_pydantic_spec import Request, Response

import web.app as app  # to access patched app.db/app.fs in tests
from web import storage
from web.app import api
from web.decorators import pat_allowed, require_pet_access, require_record_access
from web.errors import error_response
from web.medical_records import document_links, document_records, repeating_document_ids
from web.helpers import (
    PRIVATE_IMMUTABLE_CACHE,
    apply_pagination,
    delete_stored_file,
    load_image_variant,
    optimize_image,
    snap_thumbnail_size,
    store_file,
    valid_tz,
    validate_pet_access,
    validate_pet_access_and_get,
)
from web.messages import get_message
from web.pydantic_helpers import validate_request_data
from web.schemas import (
    DocumentCreate,
    DocumentDetailResponse,
    DocumentListQuery,
    DocumentListResponse,
    DocumentUpdate,
    DownloadLink,
    ErrorResponse,
    PhotoQueryParams,
    SuccessResponse,
    ScanUploadComplete,
    ScanUploadRequest,
    ScanUploadSlot,
    StorageStatus,
)
from web.picture_links import picture_route, signed_picture_url
from web.security import is_admin, login_required
from web.idempotency import idempotent
from web.save_lock import single_flight
from web.sync import log_deletion, now_utc
from web.helpers import utc_iso

documents_bp = Blueprint("documents", __name__)

# Images get the same WebP treatment as pet photos; PDF is stored as-is.
# Anything else is rejected — extend this set if a new type is needed.
ALLOWED_CONTENT_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "application/pdf",
}
# 10 MB: the host proxy in front of the stack caps request bodies there, so
# anything larger never arrived. Bigger files go in as scans (web/storage.py).
MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024

# How much a pet owner's documents and scans may take in the bucket, all
# their pets together: files are stored (and billed) under the owner,
# whoever uploads them. The admin has no cap. STORAGE_QUOTA_MB overrides.
STORAGE_QUOTA_BYTES = int(os.getenv("STORAGE_QUOTA_MB", "2048")) * 1024 * 1024
# Scan uploads a user may have reserved but not confirmed at once.
MAX_PENDING_UPLOADS = 3


def _starts_like(raw: bytes, content_type: str) -> bool:
    """The file's first bytes match its declared type (the browser's word
    for it is only a claim: HTML sent as application/pdf got stored as a PDF)."""
    if content_type == "application/pdf":
        return raw.startswith(b"%PDF-")
    if content_type == "image/jpeg":
        return raw.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return raw.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type == "image/webp":
        return raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
    if content_type in ("image/heic", "image/heif"):
        return raw[4:8] == b"ftyp"
    return False


def storage_used_bytes(owner: str) -> int:
    """Documents, scans and unconfirmed scan uploads on the owner's pets."""
    pet_ids = [str(p["_id"]) for p in app.db.pets.find({"owner": owner}, {"_id": 1})]
    if not pet_ids:
        return 0
    stored = app.db.documents.aggregate(
        [{"$match": {"pet_id": {"$in": pet_ids}}}, {"$group": {"_id": None, "total": {"$sum": "$file_size"}}}]
    )
    pending = app.db.document_uploads.aggregate(
        [{"$match": {"pet_id": {"$in": pet_ids}}}, {"$group": {"_id": None, "total": {"$sum": "$size"}}}]
    )
    return sum(row.get("total") or 0 for row in [*stored, *pending])


def _over_quota(owner: str, adding: int, credit: int = 0) -> bool:
    """Whether ``adding`` bytes would put the owner over the quota.

    ``credit`` is the size of the file the upload replaces: it is already
    counted in what the owner uses, so it comes off before the new size is
    added, and a replacement isn't refused for a full bucket.
    """
    if is_admin(owner):
        return False
    return storage_used_bytes(owner) - credit + adding > STORAGE_QUOTA_BYTES


# Where scan archives go; photos and PDFs of scans can sit there too.
SCAN_CATEGORY = "imaging"

# A client-made id for one upload attempt (32 hex characters, the shape
# crypto.randomUUID() gives without its dashes). It rides along with the
# request so «Остановить» can call for the removal of a file whose request
# had already been answered when the button was pressed.
UPLOAD_ID = re.compile(r"^[0-9a-f]{32}$")


def clean_upload_id(value: Optional[str]) -> Optional[str]:
    """The client's upload id if it has the expected shape, else None."""
    if not isinstance(value, str):
        return None
    value = value.strip().lower()
    return value if UPLOAD_ID.match(value) else None


def prepare_file(file_storage, owner: str, quota_credit: int = 0):
    """Check an uploaded file and turn it into what is stored.

    Returns ``(prepared, error_response)``: either the bytes to store with
    the content type and the names behind them, or the answer to give back
    (``prepared`` is then None). ``quota_credit`` is what the file replaces:
    a replacement doesn't count twice against the owner's quota.
    """
    content_type = file_storage.content_type or "application/octet-stream"
    if content_type not in ALLOWED_CONTENT_TYPES:
        return None, error_response("document_unsupported_type")

    raw_bytes = file_storage.read()
    if len(raw_bytes) > MAX_DOCUMENT_SIZE_BYTES:
        return None, error_response("document_file_too_large")
    if not _starts_like(raw_bytes[:16], content_type):
        return None, error_response("document_content_mismatch")
    if _over_quota(owner, len(raw_bytes), quota_credit):
        return None, error_response("storage_quota_exceeded")
    file_storage.seek(0)

    original_filename = file_storage.filename

    if content_type.startswith("image/"):
        optimized_result = optimize_image(file_storage)
        if optimized_result:
            optimized_file, stored_content_type = optimized_result
            stored_bytes = optimized_file.getvalue()
            filename_stem = original_filename.rsplit(".", 1)[0] if "." in original_filename else original_filename
            stored_filename = f"{filename_stem}.webp"
        else:
            stored_bytes = raw_bytes
            stored_content_type = content_type
            stored_filename = original_filename
    else:
        stored_bytes = raw_bytes
        stored_content_type = content_type
        stored_filename = original_filename

    ext = "." + stored_filename.rsplit(".", 1)[-1].lower() if "." in stored_filename else ""
    return (
        {
            "bytes": stored_bytes,
            "content_type": stored_content_type,
            "original_filename": original_filename,
            "ext": ext,
        },
        None,
    )


def _serialize_document(
    doc: dict, links: Optional[dict] = None, reminded: Optional[set] = None, records: Optional[dict] = None
) -> dict:
    """Convert an internal Mongo document doc into the JSON-friendly shape.

    ``links``: which kinds of medical record point at each document (see
    ``medical_records.document_links``), so the lists can say «В медкарте».
    ``reminded``: the documents whose record has a repeat date, so the record's reminder speaks for them
    (and the document's own expiry is not shown as a second verdict).
    """
    doc["_id"] = str(doc["_id"])
    doc["medical_record_kinds"] = (links or {}).get(doc["_id"], [])
    doc["record_reminds"] = doc["_id"] in (reminded or set())
    # Where the file came from: the records that hold it (a visit, a vaccination), for the line under it and for search.
    doc["medical_records"] = (records or {}).get(doc["_id"], [])
    doc["pet_id"] = str(doc.get("pet_id", ""))
    # A document added before the field has no zone; the response says so
    # explicitly rather than leaving the client to guess (DocumentItem.tz).
    doc["tz"] = doc.get("tz")
    # A picture (not a scan) gets an address signed for the person asking, as a pet's photo does: a native app shows
    # it without the headers of its session.
    file_ref = doc.get("file_id")
    if file_ref and not doc.get("scan") and str(doc.get("content_type") or "").startswith("image/"):
        version = storage.file_version(file_ref)
        doc["file_url"] = signed_picture_url(
            url_for("documents.get_document_file", id=doc["_id"], _external=False),
            "document-file",
            doc["_id"],
            version,
            f"v={version}",
        )
    else:
        doc["file_url"] = None
    # Where a file sits in the bucket is ours to know, not the client's.
    doc.pop("file_id", None)
    # A row written before the field existed has none, and the answer needs a date either way.
    doc.setdefault("document_date", None)
    created_at = doc.get("created_at")
    if isinstance(created_at, datetime):
        created_at = utc_iso(created_at)
    doc["created_at"] = created_at or ""
    return doc


@documents_bp.route("/api/documents", methods=["POST"])
@login_required
@api.validate(
    body=Request(DocumentCreate),
    resp=Response(HTTP_404=ErrorResponse, HTTP_201=SuccessResponse, HTTP_422=ErrorResponse),
    tags=["documents"],
)
@single_flight
@idempotent
def create_document():
    """Attach a new document (image or PDF) to a pet.

    Request must be ``multipart/form-data`` with the ``DocumentCreate``
    fields (``pet_id``, ``category``, ``title``, optional ``note``, ``expires_at``, ``tz``, and ``upload_id``,
    32 hex, to be able to cancel it) as form fields and the file itself under the ``file`` field; unlike
    pet creation, the file is mandatory here. ``category``: vaccination, lab_result, conclusion, imaging,
    insurance or other. JPEG, PNG, WebP, HEIC/HEIF or PDF up to 10 MB (422 ``document_file_too_large``; a body
    over 16 MB stops at 413, and the server's proxy may stop it after 10 MB). Another type answers 422
    ``document_unsupported_type``, no file ``document_file_required``, content that is not what its type says
    ``document_content_mismatch``, an exceeded quota ``storage_quota_exceeded``: the quota is the pet owner's,
    whoever uploads.
    """
    try:
        # @api.validate(body=Request(DocumentCreate)) already parsed and
        # validated the form fields (aborting with its own error response
        # if they were invalid), so this call only re-parses to get the
        # model back — same two-step dance pets.create_pet's identical
        # multipart route uses, rather than relying on the private
        # request.context.body attribute directly.
        data, _ = validate_request_data(request, DocumentCreate, context="document creation")

        username = request.current_user

        # Not @require_pet_access: that decorator reads pet_id from
        # request.context.query/body before this route body runs, and
        # pet creation's own multipart route (create_pet) avoids it for
        # the same reason — do the check explicitly instead.
        pet, access_error = validate_pet_access_and_get(data.pet_id, username)
        if access_error:
            return access_error

        if "file" not in request.files or not request.files["file"].filename:
            return error_response("document_file_required")

        prepared, file_error = prepare_file(request.files["file"], pet["owner"])
        if file_error:
            return file_error

        file_id = store_file(
            pet["owner"], data.pet_id, "documents", prepared["bytes"], prepared["content_type"], prepared["ext"]
        )

        document_data = {
            "pet_id": data.pet_id,
            "updated_at": now_utc(),
            "username": username,
            "category": data.category,
            "title": data.title,
            "note": data.note or "",
            "document_date": data.document_date,
            "expires_at": data.expires_at,
            "file_id": file_id,
            "original_filename": prepared["original_filename"],
            "content_type": prepared["content_type"],
            "file_size": len(prepared["bytes"]),
            "created_at": datetime.now(timezone.utc),
        }
        # The zone the file was added in, so «Добавлен <дата>» reads the same
        # everywhere. Absent for documents added before the field and for
        # clients that don't say.
        zone = valid_tz(data.tz)
        if zone:
            document_data["tz"] = zone
        # Lets «Остановить» take back a file the server stored while the
        # client was already walking away from the request.
        upload_id = clean_upload_id(request.form.get("upload_id"))
        if upload_id:
            document_data["upload_id"] = upload_id
        result = app.db.documents.insert_one(document_data)
        app.logger.info(f"Document created: id={result.inserted_id}, pet_id={data.pet_id}, user={username}")
        return get_message("document_created", status=201, id=str(result.inserted_id))
    except storage.StorageNotConfigured:
        return error_response("storage_not_configured")
    except Exception as e:
        app.logger.error(f"Error creating document: {e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents/storage", methods=["GET"])
@login_required
@api.validate(resp=Response(HTTP_200=StorageStatus), tags=["documents"])
def storage_status():
    """Whether scans (large archives in object storage) can be uploaded.

    Says whether the storage is set up at all and how large an upload may be, so the form can offer the right door instead of failing at the end.
    """
    return jsonify({"scans_enabled": storage.storage_configured(), "max_scan_bytes": storage.MAX_SCAN_BYTES})


@documents_bp.route("/api/documents/scans", methods=["POST"])
@login_required
@api.validate(
    body=Request(ScanUploadRequest),
    resp=Response(HTTP_404=ErrorResponse, HTTP_201=ScanUploadSlot, HTTP_422=ErrorResponse, HTTP_503=ErrorResponse),
    tags=["documents"],
)
def create_scan_upload():
    """Reserve a slot and a signed URL to PUT a scan archive to storage.

    The file never passes through this process (see web/storage.py); it is
    checked when the client confirms the upload. The format is taken from the ``filename`` extension only:
    .zip, .7z, .rar, .tar, .tar.gz, .tgz, .gz, .dcm, .iso (422 ``scan_unsupported_type`` otherwise, a DICOM file
    without .dcm included), up to the storage's size (422 ``scan_too_large``). The reserved size counts against
    the quota at once (422 ``storage_quota_exceeded``). At most 3 unconfirmed uploads begun in the last hour per
    person (429 ``too_many_pending_uploads``). A slot left unconfirmed is swept after 6 hours. Scans take no ``tz``.
    """
    if not storage.storage_configured():
        return error_response("storage_not_configured")
    data = request.context.body  # type: ignore[attr-defined]
    username = request.current_user

    pet, access_error = validate_pet_access_and_get(data.pet_id, username)
    if access_error:
        return access_error

    fmt = storage.scan_format(data.filename)
    if fmt is None:
        return error_response("scan_unsupported_type")
    if data.size > storage.MAX_SCAN_BYTES:
        return error_response("scan_too_large")
    # Only slots whose upload link still works: a failed upload stops
    # counting once its link has expired, not when the sweep removes it.
    live_since = datetime.now(timezone.utc) - timedelta(seconds=storage.UPLOAD_URL_MAX_TTL_SECONDS)
    live_slots = {"username": username, "created_at": {"$gte": live_since}}
    if app.db.document_uploads.count_documents(live_slots) >= MAX_PENDING_UPLOADS:
        return error_response("too_many_pending_uploads")
    if _over_quota(pet["owner"], data.size):
        return error_response("storage_quota_exceeded")
    ext, content_type, family = fmt

    try:
        upload_id = uuid4().hex
        # Under the pet owner's prefix; the real filename is kept in Mongo.
        key = storage.new_key(app.db, pet["owner"], data.pet_id, "scans", ext)
        upload_url = storage.upload_url(key, content_type, data.size)
        app.db.document_uploads.insert_one(
            {
                "_id": upload_id,
                "key": key,
                "pet_id": data.pet_id,
                "username": username,
                "filename": data.filename,
                "size": data.size,
                "content_type": content_type,
                "family": family,
                "created_at": datetime.now(timezone.utc),
            }
        )
    except Exception as e:
        app.logger.error(f"Error creating scan upload slot: {e}")
        return error_response("internal_error")

    return (
        jsonify(
            {
                "upload_id": upload_id,
                "upload_url": upload_url,
                "content_type": content_type,
                "max_bytes": storage.MAX_SCAN_BYTES,
            }
        ),
        201,
    )


@documents_bp.route("/api/documents/scans/<upload_id>/complete", methods=["POST"])
@login_required
@api.validate(
    body=Request(ScanUploadComplete),
    resp=Response(HTTP_201=SuccessResponse, HTTP_404=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["documents"],
)
def complete_scan_upload(upload_id):
    """Check the uploaded object and turn it into a document.

    The last step of uploading a large scan: the object is checked to be really there and really what was sent, and only then does the document appear, in category ``imaging``. A file that is missing, cut short or of another size than declared answers 422 ``scan_upload_incomplete`` and the slot stays, so the PUT can be retried and confirmed. A file whose first bytes are not what its extension says is deleted with its slot (422 ``scan_content_mismatch``). An unknown, swept or another person's upload answers 404 ``scan_upload_not_found``.
    """
    if not storage.storage_configured():
        return error_response("storage_not_configured")
    data = request.context.body  # type: ignore[attr-defined]
    username = request.current_user

    slot = app.db.document_uploads.find_one({"_id": upload_id, "username": username})
    if not slot:
        return error_response("scan_upload_not_found")
    # Access is checked again: the pet may have been unshared meanwhile.
    success, access_error = validate_pet_access(slot["pet_id"], username)
    if not success:
        return access_error

    def discard():
        try:
            storage.delete_object(slot["key"])
        finally:
            app.db.document_uploads.delete_one({"_id": upload_id})

    try:
        size = storage.object_size(slot["key"])
        if size is None or size != slot["size"]:
            # Not there yet, or cut short: keep the slot so a retried PUT
            # can still be confirmed.
            return error_response("scan_upload_incomplete")
        if size > storage.MAX_SCAN_BYTES:
            discard()
            return error_response("scan_too_large")
        if not storage.matches_family(storage.read_head(slot["key"]), slot["family"]):
            discard()
            return error_response("scan_content_mismatch")

        document_data = {
            "pet_id": slot["pet_id"],
            "username": username,
            "category": SCAN_CATEGORY,
            "title": data.title,
            "note": data.note or "",
            "document_date": data.document_date,
            "expires_at": data.expires_at,
            "file_id": slot["key"],
            # Downloaded through a signed redirect, never streamed by us.
            "scan": True,
            "original_filename": slot["filename"],
            "content_type": slot["content_type"],
            "file_size": size,
            "created_at": datetime.now(timezone.utc),
            "updated_at": now_utc(),
        }
        result = app.db.documents.insert_one(document_data)
        app.db.document_uploads.delete_one({"_id": upload_id})
        app.logger.info(f"Scan document created: id={result.inserted_id}, pet_id={slot['pet_id']}, user={username}")
        return get_message("document_created", status=201, id=str(result.inserted_id))
    except Exception as e:
        app.logger.error(f"Error completing scan upload: {e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents", methods=["GET"])
@login_required
@pat_allowed("documents:read")
@api.validate(
    query=DocumentListQuery,
    resp=Response(HTTP_404=ErrorResponse, HTTP_200=DocumentListResponse, HTTP_422=ErrorResponse),
    tags=["documents"],
)
@require_pet_access
def get_documents():
    """List documents for a pet, optionally filtered by category.

    Newest first. Each document says which records of the medical card point at it, if any.
    """
    try:
        query_params = request.context.query  # type: ignore[attr-defined]
        pet_id = g.pet_id
        page = query_params.page
        page_size = query_params.page_size

        mongo_query: dict = {"pet_id": pet_id}
        if query_params.category:
            mongo_query["category"] = query_params.category

        total = app.db.documents.count_documents(mongo_query)
        base_query = app.db.documents.find(mongo_query).sort("created_at", -1)
        paginated_query, _ = apply_pagination(base_query, page, page_size)
        links = document_links(pet_id)
        reminded = repeating_document_ids(pet_id)
        records = document_records(pet_id)
        documents = [_serialize_document(d, links, reminded, records) for d in paginated_query]

        return jsonify({"documents": documents, "page": page, "page_size": page_size, "total": total})
    except Exception as e:
        app.logger.error(f"Error listing documents: {e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents/<id>", methods=["GET"])
@login_required
@pat_allowed("documents:read")
@api.validate(
    resp=Response(HTTP_200=DocumentDetailResponse, HTTP_404=ErrorResponse),
    tags=["documents"],
)
@require_record_access("documents")
def get_document(id):
    """Fetch a single document's metadata by id.

    The metadata and what links to it, not the file itself. A document of a pet the caller cannot see answers like a missing one.
    """
    try:
        return jsonify(
            {
                "document": _serialize_document(
                    g.record, document_links(g.pet_id), repeating_document_ids(g.pet_id), document_records(g.pet_id)
                )
            }
        )
    except Exception as e:
        app.logger.error(f"Error fetching document: {e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents/<id>", methods=["PUT"])
@login_required
@pat_allowed("documents:write")
@api.validate(
    body=Request(DocumentUpdate),
    resp=Response(HTTP_200=SuccessResponse, HTTP_404=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["documents"],
)
@require_record_access("documents")
def update_document(id):
    """Update a document's metadata (category, title, note, expires_at).

    The file itself is replaced by its own route (PUT .../<id>/file), not
    here: this one takes JSON, so it has nowhere to put a file. A scan stays in ``imaging``
    (422 ``scan_category_fixed``). ``category`` is one of the six known values; ``expires_at`` is cleared with
    an empty string (``null`` means "not sent"); an empty body answers 422 ``validation_error_no_update_data``.
    """
    try:
        document = g.record
        data = request.context.body  # type: ignore[attr-defined]
        update_data = {k: v for k, v in data.model_dump().items() if v is not None}

        if not update_data:
            return error_response("validation_error_no_update_data")
        # A scan archive is downloaded, never previewed: it stays in its
        # own category rather than showing up among photos and PDFs.
        if document.get("scan") and update_data.get("category", SCAN_CATEGORY) != SCAN_CATEGORY:
            return error_response("scan_category_fixed")

        update_data["updated_at"] = now_utc()
        app.db.documents.update_one({"_id": document["_id"]}, {"$set": update_data})
        return get_message("document_updated")
    except Exception as e:
        app.logger.error(f"Error updating document: {e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents/<id>/file", methods=["PUT"])
@api.validate(
    resp=Response(HTTP_200=SuccessResponse, HTTP_404=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["documents"],
)
@require_record_access("documents")
def replace_document_file(id):
    """Put another file behind a document.

    ``multipart/form-data`` with the file under ``file``, checked exactly as
    at creation (type, size, first bytes, quota). The old file is removed
    only once the new one is stored and the document says so: a rejected or
    lost upload leaves the document with the file it had.

    The document keeps its id, so what it is attached to in the medical card
    (medical_record_kinds) stays as it was, and the new file gets its own
    key, so the old thumbnail is thrown away with the old file and the ETag
    of ``/file`` changes with it (storage.file_version hashes the key). A scan whose file is replaced
    becomes an ordinary document. No file answers 422 ``document_file_required``.
    """
    document = g.record
    username = g.username
    try:
        pet, access_error = validate_pet_access_and_get(g.pet_id, username)
        if access_error:
            return access_error

        if "file" not in request.files or not request.files["file"].filename:
            return error_response("document_file_required")

        # The file being replaced is still counted, so it is credited back.
        prepared, file_error = prepare_file(request.files["file"], pet["owner"], int(document.get("file_size") or 0))
        if file_error:
            return file_error

        file_id = store_file(
            pet["owner"], document["pet_id"], "documents", prepared["bytes"], prepared["content_type"], prepared["ext"]
        )

        old_file_id = document.get("file_id")
        # A scan archive was downloaded through a signed link; an ordinary
        # file (photo or PDF) is served and previewed, so the flag goes.
        app.db.documents.update_one(
            {"_id": document["_id"]},
            {
                "$set": {
                    "updated_at": now_utc(),
                    "file_id": file_id,
                    "original_filename": prepared["original_filename"],
                    "content_type": prepared["content_type"],
                    "file_size": len(prepared["bytes"]),
                },
                "$unset": {"scan": ""},
            },
        )

        # The document already points at the new file: from here the old one
        # is rubbish, and a failure to delete it must not fail the request.
        try:
            delete_stored_file(old_file_id)
        except Exception as file_error:
            app.logger.warning(f"Failed to delete replaced document file: file_id={old_file_id}, error={file_error}")

        app.logger.info(f"Document file replaced: id={id}, pet_id={document['pet_id']}, user={username}")
        return get_message("document_updated")
    except storage.StorageNotConfigured:
        return error_response("storage_not_configured")
    except Exception as e:
        app.logger.error(f"Error replacing document file: id={id}, error={e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents/uploads/<upload_id>/cancel", methods=["POST"])
@login_required
@api.validate(resp=Response(HTTP_200=SuccessResponse), tags=["documents"])
def cancel_document_upload(upload_id):
    """Take back a file whose request the user stopped.

    Pressing «Остановить» cuts the request, and a file the server never
    received was never stored. But the answer may already have left the
    server when the button is pressed, and then the document and its file
    are there with nobody to show them to. The client sends the id of the
    upload it stopped, and the document made by that one upload goes with
    its file.

    A replacement writes no upload id, so stopping one never takes the
    document away: by then its file is the new one, and the form says so.
    Only a document the caller uploaded is removed. The answer is always 200, for an unknown or malformed id
    and when there is nothing to remove too.
    """
    username = request.current_user
    clean_id = clean_upload_id(upload_id)
    # The client shows its own toast; this only says the call went through.
    # The text stays here rather than in web/messages.py, which is not this
    # file's to change.
    done = jsonify({"success": True, "message": "Загрузка отменена"})
    if not clean_id:
        return done

    document = app.db.documents.find_one({"upload_id": clean_id, "username": username})
    if not document:
        return done

    try:
        app.db.documents.delete_one({"_id": document["_id"]})
        log_deletion("document", document["_id"], document["pet_id"])
        app.db.medical_records.update_many(
            {"document_ids": str(document["_id"])},
            {"$pull": {"document_ids": str(document["_id"])}, "$set": {"updated_at": now_utc()}},
        )
        try:
            delete_stored_file(document["file_id"])
        except Exception as file_error:
            app.logger.warning(
                f"Failed to delete cancelled upload file: file_id={document['file_id']}, error={file_error}"
            )
        app.logger.info(f"Cancelled document upload removed: id={document['_id']}, user={username}")
        return done
    except Exception as e:
        app.logger.error(f"Error cancelling document upload: {e}")
        return error_response("internal_error")


@documents_bp.route("/api/documents/<id>", methods=["DELETE"])
@login_required
@pat_allowed("documents:write")
@api.validate(
    resp=Response(HTTP_200=SuccessResponse, HTTP_404=ErrorResponse),
    tags=["documents"],
)
@require_record_access("documents")
def delete_document(id):
    """Delete a document and its underlying file.

    The file goes from storage with it. A medical record that pointed at this file stops pointing at anything rather than at a file that is no longer there.
    """
    try:
        document = g.record
        app.db.documents.delete_one({"_id": document["_id"]})
        log_deletion("document", document["_id"], document["pet_id"])
        # A medical record that pointed at this file no longer does.
        app.db.medical_records.update_many(
            {"document_ids": str(document["_id"])},
            {"$pull": {"document_ids": str(document["_id"])}, "$set": {"updated_at": now_utc()}},
        )
        try:
            delete_stored_file(document["file_id"])
        except Exception as file_error:
            app.logger.warning(f"Failed to delete document file: file_id={document['file_id']}, error={file_error}")
        return get_message("document_deleted")
    except Exception as e:
        app.logger.error(f"Error deleting document: {e}")
        return error_response("internal_error")


_EXTENSION_BY_TYPE = {
    "image/webp": ".webp",
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    # Scans keep their own extension: ".tar.gz" vs ".tgz" vs ".gz" all
    # share one content type, so there's no single right one to force.
}


def content_disposition(disposition: str, original_filename: str, content_type: str) -> str:
    """A Content-Disposition value that survives any filename.

    The raw original name went straight into ``filename="…"``: a Cyrillic
    name can't be encoded into a latin-1 header, so the download failed,
    and a ``"`` in the name broke the header. RFC 5987 ``filename*`` carries
    the real UTF-8 name, with a plain-ASCII ``filename`` fallback. The
    extension follows what's actually stored — images are converted to
    WebP, so "photo.jpg" is served as "photo.webp".
    """
    stem, _, ext = original_filename.rpartition(".")
    if not stem:
        stem, ext = original_filename, ""
    ext = _EXTENSION_BY_TYPE.get(content_type, f".{ext}" if ext else "")
    name = f"{stem}{ext}"
    ascii_stem = "".join(c for c in stem if 32 <= ord(c) < 127 and c not in '"\\').strip() or "document"
    return f"{disposition}; filename=\"{ascii_stem}{ext}\"; filename*=UTF-8''{quote(name)}"


def _scan_download_url(document: dict) -> str:
    """A 10-minute signed link that downloads the scan under its own name."""
    disposition = content_disposition("attachment", document["original_filename"], document["content_type"])
    return storage.download_url(document["file_id"], disposition)


@documents_bp.route("/api/documents/<id>/download", methods=["GET"])
@login_required
@pat_allowed("documents:read")
@api.validate(
    resp=Response(HTTP_200=DownloadLink, HTTP_404=ErrorResponse, HTTP_503=ErrorResponse),
    tags=["documents"],
)
@require_record_access("documents")
def get_document_download(id):
    """Where to download the document's file from, as JSON.

    The app asks here first instead of navigating to ``/file``: an error
    (session gone, access revoked) then comes back to the page as a
    message, rather than replacing the app with a bare error response. For an ordinary file ``url`` is
    ``/api/documents/{id}/file`` and ``expires_in`` is null; for a scan it is a signed storage link that lives
    600 seconds.
    """
    document = g.record
    if not document.get("scan"):
        return jsonify({"url": url_for("documents.get_document_file", id=id), "expires_in": None})
    if not storage.storage_configured():
        return error_response("storage_not_configured")
    response = jsonify({"url": _scan_download_url(document), "expires_in": storage.DOWNLOAD_URL_TTL_SECONDS})
    response.headers.set("Cache-Control", "private, no-store")
    return response


def _document_session(view):
    """What a document's file asked of a session before a signed address could open it."""
    return login_required(require_record_access("documents")(view))


@documents_bp.route("/api/documents/<id>/file", methods=["GET"])
@picture_route("document-file", _document_session)
@api.validate(
    query=PhotoQueryParams,
    resp=Response(HTTP_200=None, HTTP_404=ErrorResponse),
    tags=["documents"],
)
def get_document_file(id):
    """Serve the document's underlying file bytes.

    Images support the same optional ``?w=&h=`` thumbnail resize as pet
    photos (``pets.get_pet_photo``); PDF and anything else is streamed
    unchanged. ``w`` and ``h`` are rounded up to a standard size; above 1440 px the original goes out.
    A picture that could not be converted at upload goes out as it came (PNG, HEIC, HEIF). An ordinary file
    that cannot be read answers 404 ``upload_error``; 503 is for scans only.
    The answer carries an ETag; a matching ``If-None-Match`` gets an empty 304. A scan answers 302 to a
    temporary storage link.
    """
    document = g.record
    if document.get("scan"):
        # Up to 500 MB: hand out a short-lived signed link rather than
        # streaming it through this process.
        if not storage.storage_configured():
            return error_response("storage_not_configured")
        response = redirect(_scan_download_url(document), code=302)
        response.headers.set("Cache-Control", "private, no-store")
        return response

    width = snap_thumbnail_size(request.args.get("w", type=int))
    height = snap_thumbnail_size(request.args.get("h", type=int))
    etag = f"{storage.file_version(document['file_id'])}_{width}_{height}"
    if request.if_none_match.contains(etag):
        response = make_response("", 304)
        response.set_etag(etag)
        response.headers.set("Cache-Control", PRIVATE_IMMUTABLE_CACHE)
        return response

    try:
        data, content_type = load_image_variant(document["file_id"], width, height, document.get("content_type"))

        is_inline = content_type.startswith("image/") or content_type == "application/pdf"
        disposition = "inline" if is_inline else "attachment"

        response = make_response(data)
        response.headers.set("Content-Type", content_type)
        response.headers.set(
            "Content-Disposition", content_disposition(disposition, document["original_filename"], content_type)
        )
        response.headers.set("Cache-Control", PRIVATE_IMMUTABLE_CACHE)
        response.set_etag(etag)
        return response
    except Exception as e:
        app.logger.error(f"Error retrieving document file: id={id}, error={e}", exc_info=True)
        return error_response("upload_error")
