"""Shared helper utilities for datetime parsing and pet/access validation.

This module is intentionally independent from `web.app` to avoid circular imports.
Helpers are imported into `web.app` and used by blueprints via `web.app.*`.
"""

from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Optional, Tuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bson import ObjectId
from bson.errors import InvalidId
from werkzeug.datastructures import FileStorage

import warnings

from web.ru_text import BIRTH_FUTURE_TEXT, is_strict_date, is_strict_time, too_far_ahead_text, too_far_back_text
import web.app as app  # use app.db and app.logger so test patches (web.app.db) are visible
from web import storage
from web.errors import error_response

_PIL_READY = False
_PIL_IMAGE = None
_PIL_IMAGE_OPS = None


def _pil():
    """Import Pillow and register the HEIC opener lazily on first image operation."""
    global _PIL_READY, _PIL_IMAGE, _PIL_IMAGE_OPS
    if not _PIL_READY:
        from PIL import Image, ImageOps

        try:
            # iPhones upload HEIC by default; without this Pillow can't open it, so
            # optimize_image fell back to storing the raw HEIC (uncompressed, and
            # undisplayable in Chrome/Firefox) instead of converting it to WebP.
            from pillow_heif import register_heif_opener

            register_heif_opener()
        except ImportError:  # pragma: no cover - optional dependency
            pass

        # A small file can declare a huge canvas: a 13k x 13k PNG of a few KB
        # decodes to over 500 MB and takes a worker down. Pillow only warns up
        # to twice its default limit; 40 MP covers any phone camera, and past it
        # opening the image fails instead of decoding.
        Image.MAX_IMAGE_PIXELS = 40_000_000
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        _PIL_IMAGE = Image
        _PIL_IMAGE_OPS = ImageOps
        _PIL_READY = True
    return _PIL_IMAGE, _PIL_IMAGE_OPS


logger = app.logger


def parse_datetime(
    date_str, time_str=None, allow_future=True, max_future_days=1, max_past_years=50, tz=None, future_text=None
):
    """
    Safely parse datetime from date and optional time strings.

    Args:
        date_str: Date string in format "YYYY-MM-DD"
        time_str: Optional time string in format "HH:MM"
        allow_future: Whether to allow future dates (default: True)
        max_future_days: Maximum days in the future allowed (default: 1)
        max_past_years: Maximum years in the past allowed (default: 50)
        tz: IANA zone the value was typed in; the limits are read on that zone's clock (see _entry_now)

    Returns:
        datetime object if parsing and validation succeed

    Raises:
        ValueError: If date format is invalid or date is out of allowed range
    """
    if not date_str:
        raise ValueError("Требуется строка с датой")

    try:
        # Exactly YYYY-MM-DD and HH:MM: strptime alone also takes «2026-1-5» and «8:5».
        if not is_strict_date(date_str) or (time_str and not is_strict_time(time_str)):
            raise ValueError("not strict")
        if time_str:
            dt = datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %H:%M")
        else:
            dt = datetime.strptime(date_str, "%Y-%m-%d")
    except ValueError:
        if time_str:
            raise ValueError("Неверный формат даты или времени")
        else:
            raise ValueError("Неверный формат даты")

    # The naive clock of the zone the value was typed in, or the server's own (see _entry_now).
    now = _entry_now(tz)
    max_future = now + timedelta(days=max_future_days) if allow_future else now
    max_past = now - timedelta(days=max_past_years * 365)

    if dt > max_future:
        raise ValueError(future_text or too_far_ahead_text(max_future_days))

    if dt < max_past:
        raise ValueError(too_far_back_text(max_past_years))

    return dt


def parse_date(date_str, allow_future=False, max_past_years=50, tz=None):
    """
    Safely parse date string (for birth_date).

    Args:
        date_str: Date string in format "YYYY-MM-DD"
        allow_future: Whether to allow future dates (default: False for birth dates)
        max_past_years: Maximum years in the past allowed (default: 50)
        tz: IANA zone the date was typed in: «today» is that zone's today

    Returns:
        datetime object if parsing and validation succeed, None if date_str is empty

    Raises:
        ValueError: If date format is invalid or date is out of allowed range
    """
    if not date_str:
        return None

    return parse_datetime(
        date_str,
        time_str=None,
        allow_future=allow_future,
        max_future_days=0,
        max_past_years=max_past_years,
        tz=tz,
        future_text=BIRTH_FUTURE_TEXT,
    )


def parse_event_datetime(date_str, time_str, context="", tz=None):
    """
    Safely parse event datetime with proper error handling.

    Args:
        date_str: Date string in format "YYYY-MM-DD"
        time_str: Time string in format "HH:MM"
        context: Context string for error messages
        tz: IANA zone the time was typed in (see _entry_now)

    Returns:
        datetime object if parsing succeeds, current datetime if both date_str and time_str are empty

    Raises:
        ValueError: If date format is invalid or date is out of allowed range
    """
    if date_str and time_str:
        return parse_datetime(date_str, time_str, allow_future=True, max_future_days=1, tz=tz)
    elif date_str or time_str:
        raise ValueError("Дата и время должны быть указаны вместе")
    else:
        return _now_to_the_minute(tz)


def valid_tz(name) -> Optional[str]:
    """The IANA zone name if it is a real one, else None.

    A record keeps the wall-clock time as it was entered, plus (when the app
    sends it) the zone that clock was in, so an export can show the time on
    the clock of whoever exports. Anything that isn't a known zone is
    dropped: the record is then read on the exporter's clock, as before.
    """
    if not isinstance(name, str) or not name or len(name) > 64:
        return None
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return None
    return name


def wall_clock_in(dt: datetime, from_tz: Optional[str], to_tz: Optional[str]) -> datetime:
    """A stored wall-clock time, moved from the zone it was entered in to
    another zone's clock. Unchanged when either zone is unknown."""
    source, target = valid_tz(from_tz), valid_tz(to_tz)
    if not source or not target or source == target:
        return dt
    return dt.replace(tzinfo=ZoneInfo(source)).astimezone(ZoneInfo(target)).replace(tzinfo=None)


def local_now(tz_name: Optional[str]) -> datetime:
    """The wall clock of the person's zone, naive: the form schedules and intakes are written in.

    A missing or unknown zone reads UTC, as the day counts did before a zone was sent.
    """
    zone = valid_tz(tz_name)
    return datetime.now(ZoneInfo(zone) if zone else timezone.utc).replace(tzinfo=None)


def local_day_start(tz_name: Optional[str]) -> datetime:
    """Midnight of today on the person's zone, naive: where «today» starts for the times stored in that zone."""
    return local_now(tz_name).replace(hour=0, minute=0, second=0, microsecond=0)


def _entry_now(tz_name: Optional[str]) -> datetime:
    """The naive now that a value typed in ``tz_name`` is judged against.

    The zone's clock when the request names a known zone. Without one, the server's own clock, as before: a client
    that sends no zone is judged exactly as it always was.
    """
    return local_now(tz_name) if valid_tz(tz_name) else datetime.now()


def check_pet_access(pet_id, username):
    """Check if user has access to pet."""
    try:
        pet = app.db["pets"].find_one({"_id": ObjectId(pet_id)})
        if not pet:
            return False
        return pet.get("owner") == username or username in pet.get("shared_with", [])
    except (InvalidId, TypeError, ValueError):
        return False


def validate_pet_access_and_get(pet_id, username):
    """
    Same validation as validate_pet_access, but also returns the pet
    document on success — for callers (e.g. require_pet_access) that need
    the pet right after checking access, so they don't have to fetch it
    a second time later in the same request.

    Returns:
        tuple: (pet, error_response) where error_response is None if
               successful, or (None, (jsonify_response, status_code)) if
               validation/access fails.
    """
    if not pet_id:
        return None, error_response("validation_error_pet_id_required")

    try:
        object_id = ObjectId(pet_id)
    except (InvalidId, TypeError, ValueError):
        return None, error_response("invalid_pet_id")

    pet = app.db["pets"].find_one({"_id": object_id})
    # Somebody else's pet answers exactly like a missing one: a 403 would
    # confirm the id belongs to a real pet.
    if not pet or not (pet.get("owner") == username or username in pet.get("shared_with", [])):
        return None, error_response("pet_not_found")

    return pet, None


def validate_pet_access(pet_id, username):
    """
    Validate pet_id format and check if user has access to the pet.

    Returns:
        tuple: (success, error_response) where success is True if access granted,
               or (False, (jsonify_response, status_code)) if validation/access fails
    """
    pet, error = validate_pet_access_and_get(pet_id, username)
    return pet is not None, error


def _now_to_the_minute(tz) -> datetime:
    """«Now» for a record that was given no time: whole minutes, as every time the app writes (HH:MM)."""
    return _entry_now(tz).replace(second=0, microsecond=0)


def parse_event_datetime_safe(
    date_str, time_str, context="", pet_id=None, username=None, max_future_days=1, tz=None, allow_now=True
):
    """
    Safely parse event datetime with error handling and logging.

    ``tz`` is the IANA zone the time was typed in (the request's ``tz``): the limit and an empty time are read on that
    zone's clock. The server runs in UTC, so without it a person whose clock is ahead of the server's is refused
    a morning that is still within the limit on their own clock.

    Returns:
        tuple: (datetime_object, error_response) where error_response is None if parsing succeeds,
               or (None, (jsonify_response, status_code)) if parsing fails
    """
    if date_str and time_str:
        try:
            event_dt = parse_datetime(date_str, time_str, allow_future=True, max_future_days=max_future_days, tz=tz)
            return event_dt, None
        except ValueError as e:
            log_context = f"pet_id={pet_id}, user={username}" if pet_id and username else ""
            logger.warning(f"Invalid datetime format for {context}: {log_context}, error={e}")
            return None, error_response("validation_error", str(e))
    if date_str or time_str or not allow_now:
        # One half given: «now» would silently drop the half that was typed (a date with an empty time became today).
        message = "Дата и время должны быть указаны вместе"
        log_context = f"pet_id={pet_id}, user={username}" if pet_id and username else ""
        logger.warning(f"Half a datetime for {context}: {log_context}")
        return None, error_response("validation_error", message)
    return _now_to_the_minute(tz), None


# A deleted event stays in the stand as a tombstone for 30 days, so that the devices that sync can remove it. No
# ordinary read takes the tombstones: every query on the events collection adds this condition.
LIVE_EVENT_FILTER = {"is_deleted": {"$ne": True}}


# What a missing record is called to the person, by collection: «<Объект> не найден(а/о)». The code stays record_not_found.
_NOT_FOUND_TEXT = {
    "documents": "Документ не найден",
    "medications": "Лекарство не найдено",
    "medication_intakes": "Приём не найден",
}


def get_record_and_validate_access(record_id, collection_name, username, extra_filter=None):
    """
    Get record by ID and validate user access.

    Returns:
        tuple: (record, pet_id, error_response) where error_response is None if successful,
               or (None, None, (jsonify_response, status_code)) if validation fails
    """
    try:
        record_id_obj = ObjectId(record_id)
    except (InvalidId, TypeError, ValueError):
        return None, None, error_response("invalid_record_id")

    existing = app.db[collection_name].find_one({"_id": record_id_obj, **(extra_filter or {})})
    if not existing:
        return None, None, error_response("record_not_found", _NOT_FOUND_TEXT.get(collection_name))

    pet_id = existing.get("pet_id")
    if not pet_id:
        return None, None, error_response("validation_error_invalid_record")

    # Like a missing record: someone else's mustn't be told apart from none.
    if not check_pet_access(pet_id, username):
        return None, None, error_response("record_not_found", _NOT_FOUND_TEXT.get(collection_name))

    return existing, pet_id, None


def get_pet_and_validate(pet_id, username, require_owner=False):
    """
    Get pet by ID and validate user access.

    Returns:
        tuple: (pet, error_response) where error_response is None if successful,
               or (None, (jsonify_response, status_code)) if validation fails
    """
    try:
        pet = app.db["pets"].find_one({"_id": ObjectId(pet_id)})
        if not pet:
            return None, error_response("pet_not_found")

        # Somebody else's pet answers like a missing one. Only a member,
        # who can see the pet anyway, hears that an action is the owner's.
        if not check_pet_access(pet_id, username):
            return None, error_response("pet_not_found")
        if require_owner and pet.get("owner") != username:
            return None, error_response("owner_action_forbidden")

        return pet, None
    except (InvalidId, TypeError, ValueError):
        return None, error_response("invalid_pet_id")


def apply_pagination(query, page: int, page_size: int):
    """
    Apply pagination to MongoDB query.

    Args:
        query: MongoDB query object
        page: Page number (1-based)
        page_size: Number of items per page

    Returns:
        tuple: (paginated_query, skip_value) where paginated_query has limit and skip applied
    """
    skip = (page - 1) * page_size
    return query.skip(skip).limit(page_size), skip


def optimize_image(
    file_storage: FileStorage, max_width: int = 1920, max_height: int = 1920, quality: int = 85
) -> Optional[Tuple[BytesIO, str]]:
    """
    Optimize image by converting to WebP format and resizing if necessary.

    Args:
        file_storage: Werkzeug FileStorage object containing the image
        max_width: Maximum width for the image (default: 1920)
        max_height: Maximum height for the image (default: 1920)
        quality: WebP quality (0-100, default: 85)

    Returns:
        Tuple of (BytesIO object with optimized image, content_type) or None if optimization fails
    """

    try:
        Image, ImageOps = _pil()
        # Read the original image
        file_storage.seek(0)
        image = Image.open(file_storage)
        if _is_ready_webp(image, max_width, max_height):
            # The crop modal already exports WebP at a sane size; decoding
            # and re-encoding it again only stacks a second lossy pass.
            file_storage.seek(0)
            output = BytesIO(file_storage.read())
            file_storage.seek(0)
            return output, "image/webp"
        # Phones store rotation as an EXIF tag rather than rotating the
        # pixels; re-encoding to WebP drops that tag, so without this a
        # portrait photo was stored (and shown) sideways.
        image = ImageOps.exif_transpose(image)

        # Convert RGBA to RGB if necessary (WebP supports both, but RGB is smaller)
        if image.mode in ("RGBA", "LA", "P"):
            # Create white background for transparency
            rgb_image = Image.new("RGB", image.size, (255, 255, 255))
            if image.mode == "P":
                image = image.convert("RGBA")
            rgb_image.paste(image, mask=image.split()[-1] if image.mode in ("RGBA", "LA") else None)
            image = rgb_image
        elif image.mode != "RGB":
            image = image.convert("RGB")

        # Resize if image is too large
        if image.width > max_width or image.height > max_height:
            image.thumbnail((max_width, max_height), Image.Resampling.LANCZOS)

        # Save to WebP format
        output = BytesIO()
        image.save(output, format="WEBP", quality=quality, method=6)
        output.seek(0)

        # Reset original file position
        file_storage.seek(0)

        return output, "image/webp"
    except Exception as e:
        logger.warning(f"Failed to optimize image: {e}", exc_info=True)
        return None


def _is_ready_webp(image, max_width: int, max_height: int) -> bool:
    """True for a WebP that optimize_image would only re-encode, not change."""
    if image.format != "WEBP" or image.width > max_width or image.height > max_height:
        return False
    if image.getexif().get(0x0112, 1) != 1:  # needs rotating
        return False
    if image.mode == "RGB":
        return True
    # A canvas export may carry an alpha channel that is fully opaque.
    return image.mode == "RGBA" and image.getchannel("A").getextrema() == (255, 255)


# Private, per-user files: fine to cache forever in the viewer's own
# browser (every URL is versioned or immutable), never in a shared cache.
PRIVATE_IMMUTABLE_CACHE = "private, max-age=31536000, immutable"


def resize_image_bytes(data: bytes, width: Optional[int], height: Optional[int]) -> Optional[bytes]:
    """Downscale stored image bytes for a ``?w=&h=`` request, as WebP.

    Returns None when no resize applies (no size given, or the image is
    already smaller). Runs on every cache miss, so it uses WebP ``method=4``
    — much faster than the ``method=6`` used once at upload, for a
    negligible size difference at thumbnail sizes.
    """
    if not width and not height:
        return None
    Image, _ = _pil()
    img = Image.open(BytesIO(data))
    if width and not height:
        height = max(1, int(img.height * (width / img.width)))
    elif height and not width:
        width = max(1, int(img.width * (height / img.height)))
    if img.width <= width and img.height <= height:
        return None
    img.thumbnail((width, height), Image.Resampling.LANCZOS)
    output = BytesIO()
    img.save(output, format="WEBP", quality=85, method=4)
    return output.getvalue()


# Requested thumbnail sizes are rounded up to one of these, so ``?w=1..4000``
# can't fill the cache with thousands of variants of one photo; the browser
# scales the slightly larger image down. Anything bigger is served as the
# original, which upload already caps at 1920px.
THUMBNAIL_SIZES = (20, 40, 48, 64, 96, 128, 144, 192, 256, 288, 384, 512, 768, 1024, 1440)


def snap_thumbnail_size(value: Optional[int]) -> Optional[int]:
    if not value:
        return None
    return next((size for size in THUMBNAIL_SIZES if value <= size), None)


def store_file(owner_username: str, pet_id, kind: str, data: bytes, content_type: str, ext: str) -> str:
    """Put a file in object storage under its owner's prefix; returns the key.

    ``kind`` is the folder under the pet ("photos", "documents"). The key
    is what the record keeps in ``photo_file_id`` / ``file_id``.
    """
    key = storage.new_key(app.db, owner_username, pet_id, kind, ext)
    storage.put_bytes(key, data, content_type)
    return key


def read_stored_file(ref: str, content_type: Optional[str] = None) -> Tuple[bytes, str]:
    """Bytes and content type of a stored file.

    ``ref`` is an object-storage key, or for records not yet moved by
    scripts/migrate_files_to_s3.py, a legacy GridFS id.
    """
    if storage.is_storage_key(ref):
        data, stored_type = storage.get_bytes(ref)
        return data, content_type or stored_type
    grid_file = app.fs.get(ObjectId(ref))
    return grid_file.read(), content_type or grid_file.content_type or "application/octet-stream"


def load_image_variant(ref: str, width: Optional[int], height: Optional[int], content_type: Optional[str] = None):
    """Bytes and content type to serve for a stored file at ``?w=&h=``.

    Resized variants are kept in object storage next to their original
    (``<key>.thumbs/<w>x<h>.webp``): resizing a 1920px photo on every
    cache miss cost a full read plus a WebP encode, and a list of pets
    asks for several sizes per photo. ``width`` and ``height`` should
    already be snapped with ``snap_thumbnail_size``. Raises if the
    original can't be read.
    """
    in_storage = storage.is_storage_key(ref)
    if (width or height) and in_storage:
        cached = storage.get_bytes_if_exists(storage.thumb_key(ref, width, height))
        if cached:
            return cached[0], "image/webp"

    data, content_type = read_stored_file(ref, content_type)
    if not (width or height) or not content_type.startswith("image/"):
        return data, content_type

    try:
        resized = resize_image_bytes(data, width, height)
    except Exception as e:
        logger.warning(f"Thumbnail resize failed: ref={ref}, error={e}")
        return data, content_type
    if resized is None:
        return data, content_type

    if in_storage:
        try:
            storage.put_bytes(storage.thumb_key(ref, width, height), resized, "image/webp")
        except Exception as e:  # the thumbnail is still served, just not cached
            logger.warning(f"Failed to cache thumbnail: ref={ref}, error={e}")
    return resized, "image/webp"


def delete_stored_file(ref: str) -> None:
    """Delete a stored file together with its thumbnails."""
    if storage.is_storage_key(ref):
        storage.delete_object(ref)
        storage.delete_prefix(storage.thumb_prefix(ref))
        return
    app.db.image_thumbnails.delete_many({"source_file_id": ref})
    app.fs.delete(ObjectId(ref))


# What a dose is counted in, as the app writes it. A course may also arrive with a unit from a
# script or an older client: the form offers «таб», «капс», «кап», «мл», «шт», and anything else is
# kept as it came — the server accepts any string, and a unit nobody recognises is better shown as
# it was than guessed at.
_DOSE_UNITS = {
    # pieces
    "tablet": "таб",
    "tablets": "таб",
    "tab": "таб",
    "tabs": "таб",
    "таблетка": "таб",
    "таблетки": "таб",
    "таблеток": "таб",
    "capsule": "капс",
    "capsules": "капс",
    "cap": "капс",
    "caps": "капс",
    "капсула": "капс",
    "капсулы": "капс",
    "капсул": "капс",
    "drop": "кап",
    "drops": "кап",
    "капля": "кап",
    "капли": "кап",
    "капель": "кап",
    "piece": "шт",
    "pieces": "шт",
    "pc": "шт",
    "pcs": "шт",
    "штука": "шт",
    "штуки": "шт",
    "штук": "шт",
    # volume
    "ml": "мл",
    "milliliter": "мл",
    "milliliters": "мл",
    "millilitre": "мл",
    "millilitres": "мл",
    "миллилитр": "мл",
    "миллилитра": "мл",
    "миллилитров": "мл",
    # mass
    "mg": "мг",
    "milligram": "мг",
    "milligrams": "мг",
    "миллиграмм": "мг",
    "миллиграмма": "мг",
    "g": "г",
    "gram": "г",
    "grams": "г",
    "грамм": "г",
    "грамма": "г",
    "kg": "кг",
    "kilogram": "кг",
    "kilograms": "кг",
    "килограмм": "кг",
    "килограмма": "кг",
    "mg/ml": "мг/мл",
}


def ru_dose_unit(value) -> str:
    """A dose unit as the app writes it: «tablet» becomes «таб», «2 ML» becomes «мл».

    Only the whole trimmed unit is matched, so «мг/мл» and «г» never turn into each other, and an
    unrecognised unit comes back exactly as it was. Called where a dose is shown to a person (the
    medication screens, the feed, the medical card and its PDF), never where it is stored: the
    course keeps what its owner or a script wrote, and only the reading of it is in Russian.
    """
    if not isinstance(value, str):
        return ""
    unit = value.strip()
    return _DOSE_UNITS.get(unit.lower(), unit)


def utc_iso(moment: datetime) -> str:
    """A moment as the API writes every timestamp: UTC to the second with a Z, «2026-10-18T08:12:33Z».

    A moment without a zone is taken as UTC, which is how the database keeps them. Seconds and no fraction: the default
    ISO 8601 decoder of Swift reads this form and refuses milliseconds or microseconds.
    """
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def zoned_iso(wall: datetime, tz_name) -> str:
    """A clock a person typed, as an ISO 8601 moment with the offset of its zone: «2026-10-18T08:12:00+05:00».

    The clock is kept as entered; the zone only names the offset. A record with no zone the app knows (saved before a
    zone was kept) is written with the offset of UTC, and its clock is shown as entered: such a record has no tz.
    """
    name = valid_tz(tz_name)
    zone = ZoneInfo(name) if name else timezone.utc
    return wall.replace(tzinfo=zone).isoformat(timespec="seconds")


def clock_in_zone(moment: datetime, tz_name) -> datetime:
    """The clock of a zone at an instant, with no zone: the form the schedule and the day limits are read in.

    A moment with no zone already is a clock, and comes back unchanged.
    """
    if moment.tzinfo is None:
        return moment
    name = valid_tz(tz_name)
    return moment.astimezone(ZoneInfo(name) if name else moment.tzinfo).replace(tzinfo=None)
