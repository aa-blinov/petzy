"""A pet's medical card: one read-only page assembled from what the app
already keeps (the pet's profile, weight records, active medications,
vaccination documents, recent results), and the same page as a PDF to give
to a vet.

Nothing here is stored. The card is built on request, so it is never stale
and there is no second copy of anything to keep in step: a weight entered a
minute ago is on it a minute later.
"""

import uuid
from datetime import date, datetime, timezone
from typing import Optional
from urllib.parse import quote

from flask import Blueprint, jsonify, make_response, request
from flask_pydantic_spec import Request, Response

import web.app as app  # db, logger
from web.courses import ACTIVE, ENDED, course_status
from web.app import api
from web.errors import error_response
from web.helpers import LIVE_EVENT_FILTER, get_pet_and_validate, local_now, ru_dose_unit, zoned_iso
from web.medications import has_overdue_dose, is_as_needed
from web.medical_records import document_records, linked_document_ids, normalize_title, pet_records, record_states
from web.schemas import (
    MEDICAL_KINDS,
    ErrorResponse,
    MedicalAlertsResponse,
    MedicalCardQuery,
    MedicalCardResponse,
    MedicalProfile,
    MedicalProfileOut,
    MedicalProfileResponse,
    VisitPrep,
    VisitPrepOut,
    VisitPrepResponse,
)
from web.decorators import pat_allowed
from web.security import get_current_user, login_required
from web.helpers import utc_iso
from web.sync import now_utc

medical_card_bp = Blueprint("medical_card", __name__)

# How many days before its end a vaccination counts as «скоро истекает». The
# same window as the push reminder for documents
# (DOCUMENT_EXPIRY_REMINDER_DAYS_BEFORE in scripts/send_medication_reminders.py)
# and the orange badge in the documents list.
EXPIRY_SOON_DAYS = 14

WEIGHT_POINTS = 12
RECENT_DOCUMENTS = 5
RECORDS_PER_KIND = 10
PAST_COURSES = 10
# Documents a vet reads: results and conclusions. Scans are big and
# insurance is paperwork; both stay in «Документы».
RECENT_DOCUMENT_CATEGORIES = ("lab_result", "conclusion")
WEEKDAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"]

# A pet stores a code for the species and the gender; the card shows words
# (frontend/src/utils/species.ts and constants.ts). An old free-text value
# («Кот», «Мужской») is shown as it was typed.
SPECIES_LABELS = {
    "cat": "Кот",
    "dog": "Собака",
    "rabbit": "Кролик",
    "ferret": "Хорёк",
    "guinea_pig": "Морская свинка",
    "chinchilla": "Шиншилла",
    "rat": "Крыса",
    "hamster": "Хомяк",
    "bird": "Птица",
    "fish": "Рыбка",
    "turtle": "Черепаха",
    "reptile": "Ящерица или змея",
    "other": "Другой питомец",
}
GENDER_LABELS = {"male": "Мальчик", "female": "Девочка", "Мужской": "Мальчик", "Женский": "Девочка"}


def _plural(n: int, one: str, few: str, many: str) -> str:
    mod10, mod100 = n % 10, n % 100
    if mod10 == 1 and mod100 != 11:
        return one
    if 2 <= mod10 <= 4 and not 12 <= mod100 <= 14:
        return few
    return many


def age_text(birth_date: Optional[str], today: date) -> Optional[str]:
    """«5 лет», «8 месяцев», «3 недели»: the same wording as the app's pet card."""
    if not birth_date:
        return None
    try:
        born = datetime.strptime(str(birth_date)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None
    months = (today.year - born.year) * 12 + today.month - born.month
    if today.day < born.day:
        months -= 1
    if months < 0:
        return None
    if months < 1:
        days = max(0, (today - born).days)
        if days < 7:
            return f"{days} {_plural(days, 'день', 'дня', 'дней')}"
        weeks = days // 7
        return f"{weeks} {_plural(weeks, 'неделя', 'недели', 'недель')}"
    if months < 12:
        return f"{months} {_plural(months, 'месяц', 'месяца', 'месяцев')}"
    years = months // 12
    return f"{years} {_plural(years, 'год', 'года', 'лет')}"


def _number(value) -> str:
    """1.0 -> «1», 0.5 -> «0,5»."""
    text = f"{float(value):g}"
    return text.replace(".", ",")


def schedule_text(schedule: dict) -> str:
    days = sorted(set(schedule.get("days") or []))
    times = ", ".join(sorted(schedule.get("times") or []))
    when = f"в {times}" if times else ""
    if len(days) == 7:
        return f"Ежедневно {when}".strip()
    names = ", ".join(WEEKDAYS[d] for d in days if 0 <= d < 7)
    return f"По {names} {when}".strip() if names else when


def _today(tz_name: Optional[str]) -> date:
    return local_now(tz_name).date()


def neutered_text(is_neutered, gender) -> Optional[str]:
    """«кастрирован» for a male, «стерилизована» for a female, both when the gender isn't set."""
    if is_neutered is None:
        return None
    not_ = "" if is_neutered else "не "
    if gender in ("male", "Мужской"):
        return f"{not_}кастрирован"
    if gender in ("female", "Женский"):
        return f"{not_}стерилизована"
    return "кастрация или стерилизация: " + ("да" if is_neutered else "нет")


def _as_date_str(value) -> Optional[str]:
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d")
    return str(value)[:10] if value else None


def _vaccination_status(expires_at: Optional[str], today: date) -> tuple[str, Optional[int]]:
    if not expires_at:
        return "none", None
    try:
        ends = datetime.strptime(expires_at[:10], "%Y-%m-%d").date()
    except ValueError:
        return "none", None
    days_left = (ends - today).days
    if days_left < 0:
        return "expired", days_left
    return ("soon" if days_left <= EXPIRY_SOON_DAYS else "valid"), days_left


def _weight(pet_id: str, limit: Optional[int] = WEIGHT_POINTS) -> Optional[dict]:
    """The latest measurement and the last ``limit`` of them, old to new; every one when ``limit`` is None."""
    cursor = app.db.events.find({"pet_id": pet_id, "type": "weight", **LIVE_EVENT_FILTER}).sort("date_time", -1)
    if limit is not None:
        cursor = cursor.limit(limit * 3)
    points = []
    for record in cursor:
        value = (record.get("fields") or {}).get("weight")
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        points.append({"date": _as_date_str(record.get("date_time")), "value": float(value)})
        if limit is not None and len(points) == limit:
            break
    if not points:
        return None
    return {"latest": points[0], "series": list(reversed(points))}


def _intake_stats(med_ids: list[str]) -> dict[str, dict]:
    """Per course: doses given and skipped, and the days/timestamp of the first and last given dose."""
    stats: dict[str, dict] = {}
    if not med_ids:
        return stats
    for intake in app.db.medication_intakes.find({"medication_id": {"$in": med_ids}}):
        row = stats.setdefault(
            intake["medication_id"],
            {"given": 0, "skipped": 0, "first": None, "last": None, "last_dt": None, "last_key": None, "last_tz": None},
        )
        if intake.get("skipped"):
            row["skipped"] += 1
            continue
        row["given"] += 1
        dt = intake.get("date_time")
        day = _as_date_str(dt)
        if day:
            row["first"] = day if row["first"] is None or day < row["first"] else row["first"]
            row["last"] = day if row["last"] is None or day > row["last"] else row["last"]
        if dt:
            dt_key = dt.strftime("%Y-%m-%d %H:%M:%S") if isinstance(dt, datetime) else str(dt)
            if row["last_key"] is None or dt_key > row["last_key"]:
                row["last_key"] = dt_key
                row["last_dt"] = dt
                row["last_tz"] = intake.get("tz")
    return stats


def _courses(pet_id: str, today: date, past_limit: Optional[int] = PAST_COURSES) -> tuple[list[dict], list[dict]]:
    """``(current, past)``: the courses going on or still to begin, and the finished ones.

    A course made before dates existed has none stored: its start is then its
    first given dose (or the day it was added), and, once it is switched off,
    its end is the last given dose.
    """
    today_key = today.isoformat()
    meds = list(app.db.medications.find({"pet_id": pet_id}))
    stats = _intake_stats([str(m["_id"]) for m in meds])
    current, past = [], []
    for med in meds:
        status = course_status(med, today_key)
        stat = stats.get(
            str(med["_id"]),
            {"given": 0, "skipped": 0, "first": None, "last": None, "last_dt": None, "last_key": None, "last_tz": None},
        )
        started = _as_date_str(med.get("started_on")) or stat["first"] or _as_date_str(med.get("created_at"))
        ended = _as_date_str(med.get("ended_on")) or (stat["last"] if status == ENDED else None)
        # «1 таб» even when the course was written with «tablet». The PDF prints the same
        # text, so both languages stay out of the same place.
        unit = ru_dose_unit(med.get("dose_unit"))
        dose = med.get("default_dose")
        item = {
            "id": str(med["_id"]),
            "name": med.get("name", ""),
            "type": med.get("type") or None,
            "strength": med.get("strength") or None,
            "dose_text": f"{_number(dose)} {unit}".strip() if dose else None,
            # «По необходимости» с расписанием: в карте показываем, что приём назначают по надобности,
            # а не «Ежедневно в 08:00». У курсов до признака режим жил в расписании, и там текст прежний.
            "schedule_text": ("По необходимости" if is_as_needed(med) else schedule_text(med.get("schedule") or {})),
            "comment": med.get("comment") or None,
            "purpose": med.get("purpose") or None,
            "prescribed_by": med.get("prescribed_by") or None,
            "status": status,
            "started_on": started,
            "ended_on": ended,
            "given": stat["given"],
            "skipped": stat["skipped"],
            "last_taken_at": zoned_iso(stat["last_dt"], stat["last_tz"]) if stat.get("last_dt") else None,
            "last_taken_tz": stat.get("last_tz"),
        }
        (past if status == ENDED else current).append(item)
    current.sort(key=lambda c: (c["status"] != ACTIVE, c["name"].casefold()))
    # The latest finished first; one with no known end goes last.
    past.sort(key=lambda c: (c["ended_on"] or "", c["name"]), reverse=True)
    return current, (past if past_limit is None else past[:past_limit])


def _vaccinations(pet_id: str, today: date) -> list[dict]:
    result = []
    # A certificate that has become a record is shown as that record, not twice.
    linked = linked_document_ids(pet_id)
    # A shot of the same vaccine entered after the certificate was filed is the renewal: the old certificate does not
    # stay «истекла» beside it for ever.
    shots: dict = {}
    for r in app.db.medical_records.find({"pet_id": pet_id, "kind": "vaccination"}, {"title": 1, "date": 1}):
        key = normalize_title(r.get("title", ""))
        shots[key] = max(shots.get(key, ""), r.get("date") or "")
    for doc in app.db.documents.find({"pet_id": pet_id, "category": "vaccination"}):
        if str(doc["_id"]) in linked:
            continue
        filed = doc.get("created_at")
        filed_day = filed.strftime("%Y-%m-%d") if isinstance(filed, datetime) else ""
        if shots.get(normalize_title(doc.get("title", "")), "") >= filed_day > "":
            continue
        expires = _as_date_str(doc.get("expires_at"))
        status, days_left = _vaccination_status(expires, today)
        result.append(
            {
                "id": str(doc["_id"]),
                "title": doc.get("title", ""),
                "expires_at": expires,
                "status": status,
                "days_left": days_left,
                "note": doc.get("note") or None,
            }
        )
    # The latest cover first (ISO dates sort as text); the ones with no end date last.
    dated = sorted((v for v in result if v["expires_at"]), key=lambda v: v["expires_at"], reverse=True)
    return dated + [v for v in result if not v["expires_at"]]


def _recent_documents(pet_id: str) -> list[dict]:
    refs = document_records(pet_id)
    docs = list(app.db.documents.find({"pet_id": pet_id, "category": {"$in": list(RECENT_DOCUMENT_CATEGORIES)}}))
    items = []
    for doc in docs:
        doc_id = str(doc["_id"])
        created = _as_date_str(doc.get("created_at")) or ""
        linked_dates = [r["date"] for r in refs.get(doc_id, []) if r.get("date")]
        explicit = (doc.get("document_date") or "").strip()
        effective = explicit or (max(linked_dates) if linked_dates else created)
        items.append(
            (
                effective,
                created,
                {
                    "id": doc_id,
                    "title": doc.get("title", ""),
                    "category": doc.get("category", ""),
                    "added": effective,
                },
            )
        )
    items.sort(key=lambda row: (row[0], row[1]), reverse=True)
    return [row[2] for row in items[:RECENT_DOCUMENTS]]


def _profile(pet: dict) -> dict:
    """The stored profile as the API shows it; an empty one when nothing is filled in."""
    stored = pet.get("medical_profile") or {}
    try:
        return MedicalProfileOut.model_validate(stored).model_dump()
    except Exception:  # a hand-edited or half-written document must not take the card down
        app.logger.warning(f"Unreadable medical_profile on pet {pet.get('_id')}")
        return MedicalProfileOut().model_dump()


def _visit_prep(pet: dict):
    """What the household wants to tell the vet next time, or nothing."""
    stored = pet.get("visit_prep")
    if not stored:
        return None
    try:
        return VisitPrepOut.model_validate(stored).model_dump()
    except Exception:
        app.logger.warning(f"Unreadable visit_prep on pet {pet.get('_id')}")
        return None


def build_medical_card(pet: dict, username: str, today: date) -> dict:
    pet_id = str(pet["_id"])
    birth = _as_date_str(pet.get("birth_date"))
    current_courses, every_past_course = _courses(pet_id, today, past_limit=None)
    every_record = pet_records(pet_id, today)
    return {
        "pet": {
            "name": pet.get("name", ""),
            "species": SPECIES_LABELS.get(pet.get("species"), pet.get("species")) or None,
            "breed": pet.get("breed") or None,
            "birth_date": birth,
            "age_text": age_text(birth, today),
            "gender": GENDER_LABELS.get(pet.get("gender"), pet.get("gender")) or None,
            "neutered_text": neutered_text(pet.get("is_neutered"), pet.get("gender")),
            "health_notes": (pet.get("health_notes") or "").strip() or None,
        },
        "visit_prep": _visit_prep(pet),
        "profile": _profile(pet),
        "records": {kind: [r for r in every_record if r["kind"] == kind][:RECORDS_PER_KIND] for kind in MEDICAL_KINDS},
        # Whatever is overdue, from all the records and not only the latest ten shown: the strip and the dot say the same.
        "overdue_records": [
            r
            for r in every_record
            if r["kind"] in ("vaccination", "parasite") and r["status"] == "overdue" and not r["superseded"]
        ],
        "record_counts": {kind: sum(1 for r in every_record if r["kind"] == kind) for kind in MEDICAL_KINDS},
        "weight": _weight(pet_id),
        "medications": current_courses,
        "past_courses": every_past_course[:PAST_COURSES],
        "past_courses_total": len(every_past_course),
        "vaccinations": _vaccinations(pet_id, today),
        "documents": _recent_documents(pet_id),
        "generated_at": today.isoformat(),
        "can_edit": pet.get("owner") == username,
    }


def build_medical_alerts(pet_id: str, today: date, now_local: Optional[datetime] = None) -> dict:
    """Whether a vaccination or a parasite treatment is overdue: the card's own rule (a newer record of the same
    name replaces the older, a certificate that became a record counts once), read without building the card."""
    records = list(app.db.medical_records.find({"pet_id": pet_id, "kind": {"$in": ["vaccination", "parasite"]}}))
    states = record_states(records, today)

    def overdue(kind: str) -> bool:
        return any(states[str(r["_id"])]["status"] == "overdue" for r in records if r["kind"] == kind)

    return {
        "vaccination": overdue("vaccination") or any(v["status"] == "expired" for v in _vaccinations(pet_id, today)),
        "parasite": overdue("parasite"),
        # Not the card's, but the same read serves the «Лекарства» tab and the pet switcher.
        "medication": has_overdue_dose(app.db, pet_id, now_local or datetime.combine(today, datetime.min.time())),
    }


def _card_for(pet_id: str):
    """``(card, None)`` for a pet the user may see, else ``(None, error)``."""
    username, _ = get_current_user()
    pet, access_error = get_pet_and_validate(pet_id, username, require_owner=False)
    if access_error:
        return None, access_error
    query = request.context.query  # type: ignore[attr-defined]
    return build_medical_card(pet, username, _today(query.tz)), None


@medical_card_bp.route("/api/pets/<pet_id>/medical-card", methods=["GET"])
@login_required
@pat_allowed("medical:read")
@api.validate(
    query=MedicalCardQuery,
    resp=Response(HTTP_200=MedicalCardResponse, HTTP_404=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["pets"],
)
def get_medical_card(pet_id):
    """The pet's medical card: profile, weight, medications, vaccinations, recent results.

    Read only: nothing here is edited, the card is put together on the spot out of
    what the pet already has. Anyone the pet is shared with may read it. The answer
    is marked no-store, and so is the PDF, because a card carries the owner's notes
    about their animal. ``records`` always has all four kinds, empty lists included. ``weight.series`` holds
    at most 12 points; ``documents`` the latest 5 results and conclusions (``lab_result``, ``conclusion``);
    ``vaccinations`` leaves out a certificate attached to a record, or renewed by a vaccination record with
    the same title dated on or after the day the certificate was filed. ``tz`` decides which day «today» is;
    an unknown zone is read as UTC.
    """
    card, error = _card_for(pet_id)
    if error:
        return error[0], error[1]
    response = jsonify({"card": card})
    response.headers["Cache-Control"] = "private, no-store"
    return response


@medical_card_bp.route("/api/pets/<pet_id>/medical-card/alerts", methods=["GET"])
@login_required
@pat_allowed("medical:read")
@api.validate(
    query=MedicalCardQuery,
    resp=Response(HTTP_200=MedicalAlertsResponse, HTTP_404=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["pets"],
)
def get_medical_alerts(pet_id):
    """What is overdue on the pet's card: the dot on the «Медкарта» tab, without the whole card.

    Three booleans: ``vaccination``, a vaccination is late (a record past its repeat date or an
    expired certificate); ``parasite``, a parasite treatment is late; ``medication``, a scheduled dose
    went unmarked for more than an hour. A newer record against the same thing (the same protection,
    the same target, otherwise the same name) counts and an older one does not. Cheap enough to ask about every pet in the switcher.
    """
    username, _ = get_current_user()
    pet, access_error = get_pet_and_validate(pet_id, username, require_owner=False)
    if access_error:
        return access_error[0], access_error[1]
    now_local = local_now(request.context.query.tz)  # type: ignore[attr-defined]
    response = jsonify({"alerts": build_medical_alerts(pet_id, now_local.date(), now_local)})
    response.headers["Cache-Control"] = "private, no-store"
    return response


@medical_card_bp.route("/api/pets/<pet_id>/medical-card/pdf", methods=["GET"])
@login_required
@api.validate(
    query=MedicalCardQuery,
    resp=Response(HTTP_200=None, HTTP_404=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["pets"],
)
def get_medical_card_pdf(pet_id):
    """The medical card as a PDF, to hand to a vet: page one is «now», the pages after are the whole history.

    Page one is the consultation: who the pet is, allergies, what is late, what is
    being taken now. The rest is the history. The file name carries the pet's name
    and the date, so two cards in a phone's downloads do not look alike. A failure to build the file
    answers 500 ``internal_error``.
    """
    from web.medical_card_full import build_full_card
    from web.medical_card_pdf import render_medical_card_pdf

    username, _ = get_current_user()
    pet, access_error = get_pet_and_validate(pet_id, username, require_owner=False)
    if access_error:
        return access_error[0], access_error[1]
    today = _today(request.context.query.tz)  # type: ignore[attr-defined]
    try:
        content = render_medical_card_pdf(build_full_card(pet, username, today))
    except Exception as e:  # a font or layout failure must not be a bare 500 page
        app.logger.error(f"Medical card PDF failed: pet_id={pet_id}, error={e}", exc_info=True)
        return error_response("internal_error")
    name = "".join(c for c in pet.get("name", "") if c.isalnum() or c in " -_").strip().replace(" ", "_") or "pet"
    filename = f"медкарта_{name}_{today.strftime('%Y%m%d')}.pdf"
    response = make_response(content)
    response.headers["Content-Type"] = "application/pdf"
    response.headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(filename)}"
    response.headers["Access-Control-Expose-Headers"] = "Content-Disposition"
    response.headers["Cache-Control"] = "private, no-store"
    return response


@medical_card_bp.route("/api/pets/<pet_id>/medical-profile", methods=["PUT"])
@login_required
@pat_allowed("medical:write")
@api.validate(
    body=Request(MedicalProfile),
    resp=Response(
        HTTP_200=MedicalProfileResponse, HTTP_404=ErrorResponse, HTTP_409=ErrorResponse, HTTP_422=ErrorResponse
    ),
    tags=["pets"],
)
def put_medical_profile(pet_id):
    """Replace the pet's medical profile (allergies, conditions, chip, blood type, clinic).

    Anyone with access to the pet may: it is the household's shared knowledge
    about the animal, like its weight and medicines, not the owner's setting.
    Unlike the pet card, which only the owner edits. A save made from an older copy answers 409 and
    brings ``profile``, the profile as it is now. Without ``base_version`` the check is skipped and the save
    overwrites what is stored; ``""`` means the copy had no version yet. Allergies together with
    ``allergies_none_known: true`` answer 422.
    """
    username, _ = get_current_user()
    pet, access_error = get_pet_and_validate(pet_id, username, require_owner=False)
    if access_error:
        return access_error[0], access_error[1]

    data = request.context.body  # type: ignore[attr-defined]
    profile = data.model_dump(exclude={"base_version"})
    # The form was made from a version of the profile; someone else may have saved since, and saving the old copy
    # would wipe their allergy without a word. The client is told, and shown what is there now.
    # «» is a form made from a profile that had no version yet (never saved, or saved before versions existed).
    stored_version = (pet.get("medical_profile") or {}).get("version")
    if data.base_version is not None and data.base_version != (stored_version or ""):
        response, status = error_response("conflict", "Профиль изменил другой человек, пока вы его правили")
        body = response.get_json()
        body["profile"] = _profile(pet)
        return jsonify(body), status
    # No author is stored: the field would outlive the account it names.
    profile["updated_at"] = utc_iso(datetime.now(timezone.utc))
    profile["version"] = uuid.uuid4().hex
    # Taken only if nobody saved between the read above and now: two saves in the same instant do not both win.
    result = app.db.pets.update_one(
        {"_id": pet["_id"], "medical_profile.version": stored_version}
        if stored_version is not None
        else {"_id": pet["_id"]},
        {"$set": {"medical_profile": profile, "updated_at": now_utc()}},
    )
    if stored_version is not None and result.matched_count == 0:
        response, status = error_response("conflict", "Профиль изменил другой человек, пока вы его правили")
        body = response.get_json()
        body["profile"] = _profile(app.db.pets.find_one({"_id": pet["_id"]}) or pet)
        return jsonify(body), status
    app.logger.info(f"Medical profile updated: pet_id={pet_id}, user={username}")
    return jsonify({"profile": profile})


def _visit_prep_conflict(pet: dict):
    """409 with the note as it is now, so the client can show it and let the person choose.

    The same answer the vet profile gives when two forms were made from one copy
    (see ``put_medical_profile``).
    """
    response, status = error_response("conflict", "Заметку изменили в другом месте, пока вы её правили")
    body = response.get_json()
    body["visit_prep"] = _visit_prep(pet)
    return jsonify(body), status


@medical_card_bp.route("/api/pets/<pet_id>/visit-prep", methods=["PUT"])
@login_required
@pat_allowed("medical:write")
@api.validate(
    body=Request(VisitPrep),
    resp=Response(HTTP_200=VisitPrepResponse, HTTP_404=ErrorResponse, HTTP_409=ErrorResponse, HTTP_422=ErrorResponse),
    tags=["pets"],
)
def put_visit_prep(pet_id):
    """What to tell the vet at the next appointment: the complaint and what has changed.

    Anyone with access to the pet may write it, like the profile. Empty (a blank ``complaint`` and ``checks``
    ``{}``) clears it and answers ``{"visit_prep": null}``; the visit form does that once the visit is recorded.
    Without ``base_version`` the check is skipped and the save overwrites what is stored.

    The note carries a version like the vet profile does: two phones editing it used to
    leave whoever pressed last as the only truth, silently. A save made from an older
    copy is refused and the other person's note comes back with it.
    """
    username, _ = get_current_user()
    pet, access_error = get_pet_and_validate(pet_id, username, require_owner=False)
    if access_error:
        return access_error[0], access_error[1]

    data = request.context.body  # type: ignore[attr-defined]
    # «» is a form made from a note that had no version yet (never saved, or saved before versions existed).
    stored_version = (pet.get("visit_prep") or {}).get("version")
    if data.base_version is not None and data.base_version != (stored_version or ""):
        return _visit_prep_conflict(pet)

    # Taken only if nobody saved between the read above and now: two saves in the same instant do not both win.
    guard = (
        {"_id": pet["_id"], "visit_prep.version": stored_version} if stored_version is not None else {"_id": pet["_id"]}
    )
    # The pet's own stamp moves with the note, so a device that follows /api/sync sees the change.
    if not data.complaint and not data.checks:
        result = app.db.pets.update_one(guard, {"$unset": {"visit_prep": ""}, "$set": {"updated_at": now_utc()}})
    else:
        prep = data.model_dump(exclude={"base_version"})
        prep["updated_at"] = utc_iso(datetime.now(timezone.utc))
        prep["version"] = uuid.uuid4().hex
        result = app.db.pets.update_one(guard, {"$set": {"visit_prep": prep, "updated_at": now_utc()}})
    if stored_version is not None and result.matched_count == 0:
        return _visit_prep_conflict(app.db.pets.find_one({"_id": pet["_id"]}) or pet)
    if not data.complaint and not data.checks:
        return jsonify({"visit_prep": None})
    app.logger.info(f"Visit prep updated: pet_id={pet_id}, user={username}")
    return jsonify({"visit_prep": prep})
