"""Pure medical record due-status and document-link rules (no Flask dependency)."""

from datetime import date, datetime
from typing import Optional

from web.vaccine_catalog import effective_protects

# How many days before a repeat it counts as «скоро», by kind. A vaccination
# is the same 14 days as the push for an expiring document; a treatment is
# repeated more often and noticed a week ahead.
SOON_DAYS = {"vaccination": 14, "parasite": 7}
# Kinds for which «when to repeat» means something and a newer record replaces an older.
REPEATING_KINDS = tuple(SOON_DAYS)


def normalize_title(title: str) -> str:
    """«Нобивак  DHPPi» and «нобивак dhppi» are one vaccine."""
    return " ".join((title or "").casefold().split())


def due_status(kind: str, next_due: Optional[str], today: date) -> tuple[str, Optional[int]]:
    if not next_due or kind not in SOON_DAYS:
        return "none", None
    try:
        due = datetime.strptime(next_due[:10], "%Y-%m-%d").date()
    except ValueError:
        return "none", None
    days_left = (due - today).days
    if days_left < 0:
        return "overdue", days_left
    return ("soon" if days_left <= SOON_DAYS[kind] else "ok"), days_left


def _latest_key(record: dict):
    return (record.get("date") or "", str(record.get("created_at") or ""), str(record["_id"]))


def group_key(record: dict) -> tuple:
    """What makes two records one line of the card: a newer one replaces an older one with the same key.

    A vaccination is the same by what it is against (a change of brand is not a new vaccine), a treatment by what it is for;
    when that is not known, by the name."""
    kind = record["kind"]
    protects = effective_protects(record)
    if kind == "vaccination" and protects:
        return (kind, "protects", protects)
    if kind == "parasite" and record.get("target"):
        return (kind, "target", record["target"])
    return (kind, "title", normalize_title(record.get("title", "")))


def record_states(records: list[dict], today: date) -> dict[str, dict]:
    """For every record: its status, days to the repeat, and whether a newer one replaced it."""
    latest: dict[tuple, dict] = {}
    for record in records:
        if record.get("kind") not in REPEATING_KINDS:
            continue
        key = group_key(record)
        if key not in latest or _latest_key(record) > _latest_key(latest[key]):
            latest[key] = record
    # A treatment against both fleas/ticks and worms also covers each of them: a newer «both» replaces an older
    # «fleas_ticks» and an older «worms», or the old one would stay overdue and keep sending alerts.
    both = latest.get(("parasite", "target", "both"))

    def covered_by_both(record: dict) -> bool:
        return (
            both is not None
            and record.get("kind") == "parasite"
            and record.get("target") in ("fleas_ticks", "worms")
            and _latest_key(both) > _latest_key(record)
        )

    states = {}
    for record in records:
        rid = str(record["_id"])
        kind = record.get("kind")
        if kind in REPEATING_KINDS and (latest[group_key(record)]["_id"] != record["_id"] or covered_by_both(record)):
            states[rid] = {"status": "none", "days_left": None, "superseded": True}
            continue
        status, days_left = due_status(kind, record.get("next_due"), today)
        states[rid] = {"status": status, "days_left": days_left, "superseded": False}
    return states


def document_links_for_db(pet_id: str, db) -> dict[str, list[str]]:
    """For each document some record points at: the kinds of those records."""
    links: dict[str, list[str]] = {}
    for record in db.medical_records.find({"pet_id": pet_id}, {"document_ids": 1, "kind": 1}):
        for doc_id in record.get("document_ids") or []:
            kinds = links.setdefault(doc_id, [])
            if record["kind"] not in kinds:
                kinds.append(record["kind"])
    return links


def repeating_document_ids_for_db(pet_id: str, db) -> set[str]:
    """Documents linked to a vaccination or treatment record that has a repeat date: that record's reminder
    covers them. A record with no repeat date reminds about nothing, so a certificate attached to it keeps
    its own «скоро истекает»: the date the person typed must not go quiet because of a record."""
    covered: set[str] = set()
    cursor = db.medical_records.find(
        {"pet_id": pet_id, "kind": {"$in": list(REPEATING_KINDS)}, "next_due": {"$nin": [None, ""]}},
        {"document_ids": 1},
    )
    for record in cursor:
        covered.update(record.get("document_ids") or [])
    return covered
