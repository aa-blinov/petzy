"""Pure medication scheduling helpers shared with the reminders worker (no Flask dependency)."""

from datetime import datetime

from web.dose_slots import group_by_day

# How far ahead get_upcoming_doses will look for the next scheduled dose
# once today's are all given (see its own "look ahead" branch below).
# log_intake's own future-date bound must cover the same span — otherwise
# the dashboard widget could offer a dose as "pre-loggable" that logging
# it would then reject.
UPCOMING_LOOKAHEAD_DAYS = 7


def is_as_needed(med: dict) -> bool:
    """Whether this course is «по необходимости», as it is stored or as it was written before.

    A course made before the flag kept its mode in the schedule: no times meant
    «по необходимости». Those are read that way still, so an old course keeps
    the doses it has always had (and keeps not being reminded about); only a
    course with a real schedule is due at its times.

    A course with the flag may keep a schedule: it is stored and shown in the
    card, but nothing is reminded about it.
    """
    flag = med.get("as_needed")
    if flag is None:
        return not ((med.get("schedule") or {}).get("times") or [])
    return bool(flag)


def load_day_intakes(db, med_ids: list, window_start: datetime, window_end: datetime) -> dict:
    """(medication_id, 'YYYY-MM-DD') -> the intakes that count for that day, with the slot each carries.

    Shared by the dose widget (get_upcoming_doses), the medication list and the reminder sender, so «is this dose
    already given» cannot drift between them. See web/dose_slots.py for how an intake closes a slot.
    """
    found = db.medication_intakes.find(
        {"medication_id": {"$in": med_ids}, "date_time": {"$gte": window_start, "$lt": window_end}}
    )
    return group_by_day(found)
