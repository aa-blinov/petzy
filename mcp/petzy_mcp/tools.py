"""Инструменты MCP: что спрашивается у API Petzy и что из ответа уходит модели.

Здесь нет ни MCP, ни HTTP: функции получают PetzyClient и аргументы инструмента. Аргументы проверяются до первого
запроса, ответы сжимаются до того, что нужно для работы. Ошибка это PetzyError с текстом для модели.
"""

import json
import re
from datetime import datetime
from typing import Any
from urllib.parse import quote

from .client import BAD_RESPONSE, PetzyClient, PetzyError

PET_ID = re.compile(r"[0-9a-fA-F]{24}")
DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
TIME = re.compile(r"[0-9]{2}:[0-9]{2}")
KEY_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,60}")
USERNAME_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")

TYPE_MAX_LENGTH = 60  # EventCreate.type
COMMENT_MAX_LENGTH = 500  # EventCreate.comment
TZ_MAX_LENGTH = 64  # EventCreate.tz
HISTORY_LIMIT_MIN = 1
HISTORY_LIMIT_MAX = 100
HISTORY_LIMIT_DEFAULT = 20
STATS_DAYS_MIN = 1
STATS_DAYS_MAX = 3650
MEDICAL_CARD_MAX_CHARS = 30_000
MEDICAL_RECORD_KINDS = ("vaccination", "parasite", "visit", "procedure")
ACCESS_ACTIONS = ("invite", "remove", "accept_invite", "decline_invite", "leave")
SHARE_DAYS = (1, 7, 30)

BAD_PET_ID = "Номер питомца выглядит неверно. Возьмите его из ответа list_pets"
BAD_RECORD_ID = "Номер записи выглядит неверно. Укажите 24-символьный идентификатор"
BAD_TYPE = "Укажите ключ типа записи из list_event_types"
BAD_DATE = "Дата должна быть в формате ГГГГ-ММ-ДД, например 2026-10-16"
BAD_TIME = "Время должно быть в формате ЧЧ:ММ, например 09:30"
BAD_FIELDS = "Поля записи передаются словарём «имя поля: значение»"
BAD_COMMENT = f"Комментарий не длиннее {COMMENT_MAX_LENGTH} символов"
BAD_TZ = "Часовой пояс передаётся строкой, например Europe/Moscow"
BAD_LIMIT = f"Сколько записей показать: число от {HISTORY_LIMIT_MIN} до {HISTORY_LIMIT_MAX}"
BAD_PAGE = "Номер страницы: целое число от 1"
BAD_DAYS = f"Период статистики: целое число дней от {STATS_DAYS_MIN} до {STATS_DAYS_MAX}"
BAD_KIND = "Тип медзаписи: vaccination, parasite, visit или procedure"
BAD_ACCESS_ACTION = "Действие с доступом: invite, remove, accept_invite, decline_invite или leave"
BAD_USERNAME = "Укажите логин пользователя (латинские буквы, цифры, точка, дефис или подчёркивание)"
BAD_SHARE_DAYS = "Срок ссылки для врача: 1, 7 или 30 дней"
BAD_AMOUNT = "Количество должно быть положительным числом"
BAD_EMPTY_UPDATE = "Не передано ни одного поля для изменения"
BAD_SCHEDULE = "Расписание передаётся словарём с days (список 0..6) и times (список ЧЧ:ММ)"
BAD_NON_EMPTY = "Поле не должно быть пустым"
UNCONFIRMED = (
    "Petzy не подтвердил сохранение записи. Проверьте через get_history, появилась ли она, прежде чем добавлять ещё раз"
)

# Что из записи дневника нужно модели. Логин того, кто записал, адрес питомца и служебные поля не уходят.
HISTORY_KEYS = (
    "record_type",
    "date_time",
    "fields",
    "comment",
    "medication_name",
    "dose_taken",
    "dose_unit",
    "skipped",
)
# Разделы медкарты, которые нужны интерфейсу, а не разговору о здоровье.
CARD_SKIPPED_SECTIONS = ("can_edit",)


# Pets & family --------------------------------------------------------------------------------------------------------


async def list_pets(api: PetzyClient) -> dict[str, Any]:
    response = await api.get("/api/pets")
    pets = _objects(response, "pets")
    return {"pets": [{"id": pet.get("_id"), "name": pet.get("name"), "species": pet.get("species")} for pet in pets]}


async def get_pet(api: PetzyClient, *, pet_id: Any) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    response = await api.get(f"/api/pets/{pet_id}")
    pet = response.get("pet") if isinstance(response, dict) else None
    if not isinstance(pet, dict):
        raise PetzyError(BAD_RESPONSE)
    return {"pet": _compact(pet)}


async def create_pet(
    api: PetzyClient,
    *,
    name: Any,
    species: Any = None,
    breed: Any = None,
    birth_date: Any = None,
    gender: Any = None,
    is_neutered: Any = None,
    tz: Any = None,
    health_notes: Any = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {"name": _non_empty_str(name, "Укажите имя питомца")}
    if birth_date is not None:
        body["birth_date"] = _date(birth_date)
    if tz is not None:
        body["tz"] = _tz(tz)
    _put_opt(body, "species", species)
    _put_opt(body, "breed", breed)
    _put_opt(body, "gender", gender)
    if is_neutered is not None:
        if not isinstance(is_neutered, bool):
            raise PetzyError("is_neutered должно быть true или false")
        body["is_neutered"] = is_neutered
    _put_opt(body, "health_notes", health_notes)
    response = await api.post("/api/pets", body)
    pet = response.get("pet") if isinstance(response, dict) else None
    if not isinstance(pet, dict):
        raise PetzyError(BAD_RESPONSE)
    return {"pet": _compact(pet)}


async def update_pet(
    api: PetzyClient,
    *,
    pet_id: Any,
    name: Any = None,
    species: Any = None,
    breed: Any = None,
    birth_date: Any = None,
    gender: Any = None,
    is_neutered: Any = None,
    tz: Any = None,
    health_notes: Any = None,
    tiles_settings: Any = None,
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    body: dict[str, Any] = {}
    if name is not None:
        body["name"] = _non_empty_str(name, "Имя питомца не может быть пустым")
    if birth_date is not None:
        body["birth_date"] = _date(birth_date)
    if tz is not None:
        body["tz"] = _tz(tz)
    _put_opt(body, "species", species)
    _put_opt(body, "breed", breed)
    _put_opt(body, "gender", gender)
    if is_neutered is not None:
        if not isinstance(is_neutered, bool):
            raise PetzyError("is_neutered должно быть true или false")
        body["is_neutered"] = is_neutered
    _put_opt(body, "health_notes", health_notes)
    if tiles_settings is not None:
        if not isinstance(tiles_settings, dict):
            raise PetzyError("tiles_settings передаётся словарём")
        body["tiles_settings"] = tiles_settings
    if not body:
        raise PetzyError(BAD_EMPTY_UPDATE)
    return _compact(await api.put(f"/api/pets/{pet_id}", body))


async def delete_pet(api: PetzyClient, *, pet_id: Any, confirm: Any = False) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    if not isinstance(confirm, bool):
        raise PetzyError("confirm должно быть true или false")
    if not confirm:
        impact = await api.get(f"/api/pets/{pet_id}/deletion-impact")
        return {
            "confirmed": False,
            "impact": _compact(impact),
            "note": "Питомец не удалён. Попросите пользователя подтвердить и вызовите delete_pet с confirm=true",
        }
    result = await api.delete(f"/api/pets/{pet_id}")
    return {"confirmed": True, "result": _compact(result)}


async def update_pet_form_defaults(api: PetzyClient, *, pet_id: Any, form_defaults: Any) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    if not isinstance(form_defaults, dict):
        raise PetzyError("form_defaults передаётся словарём «тип записи: {поле: значение}»")
    return _compact(await api.put(f"/api/pets/{pet_id}/form-defaults", {"form_defaults": form_defaults}))


async def update_pet_look(
    api: PetzyClient,
    *,
    pet_id: Any,
    tagline: Any = None,
    accent: Any = None,
    font: Any = None,
    frame: Any = None,
    backdrop: Any = None,
    scene: Any = None,
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    body: dict[str, Any] = {}
    _put_opt(body, "tagline", tagline)
    _put_opt(body, "accent", accent)
    _put_opt(body, "font", font)
    _put_opt(body, "frame", frame)
    _put_opt(body, "backdrop", backdrop)
    _put_opt(body, "scene", scene)
    if not body:
        raise PetzyError(BAD_EMPTY_UPDATE)
    return _compact(await api.put(f"/api/pets/{pet_id}/look", body))


async def list_pet_invites(api: PetzyClient) -> dict[str, Any]:
    response = await api.get("/api/pets/invites")
    return {"invites": _compact(_objects(response, "invites"))}


async def manage_pet_access(api: PetzyClient, *, pet_id: Any, action: Any, username: Any = None) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    if not isinstance(action, str) or action not in ACCESS_ACTIONS:
        raise PetzyError(BAD_ACCESS_ACTION)
    if action in ("invite", "remove"):
        user = _username(username)
        if action == "invite":
            return _compact(await api.post(f"/api/pets/{pet_id}/share", {"username": user}))
        return _compact(await api.delete(f"/api/pets/{pet_id}/share/{quote(user, safe='')}"))
    if action == "accept_invite":
        return _compact(await api.post(f"/api/pets/{pet_id}/invite/accept"))
    if action == "decline_invite":
        return _compact(await api.post(f"/api/pets/{pet_id}/invite/decline"))
    return _compact(await api.post(f"/api/pets/{pet_id}/leave"))


# Event types ----------------------------------------------------------------------------------------------------------


async def list_event_types(api: PetzyClient) -> dict[str, Any]:
    response = await api.get("/api/event-types")
    return {"event_types": [_event_type(item) for item in _objects(response, "event_types")]}


async def create_event_type(
    api: PetzyClient,
    *,
    label: Any,
    icon: Any,
    color: Any,
    fields: Any = None,
    chart: Any = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "label": _non_empty_str(label, "Укажите название типа записи"),
        "icon": _non_empty_str(icon, "Укажите иконку типа записи"),
        "color": _non_empty_str(color, "Укажите цвет типа записи"),
    }
    if fields is not None:
        if not isinstance(fields, list):
            raise PetzyError("fields передаётся списком определений полей")
        body["fields"] = fields
    if chart is not None:
        if not isinstance(chart, dict):
            raise PetzyError("chart передаётся словарём настроек графика")
        body["chart"] = chart
    return _compact(await api.post("/api/event-types", body))


async def update_event_type(
    api: PetzyClient,
    *,
    key: Any,
    label: Any = None,
    icon: Any = None,
    color: Any = None,
    fields: Any = None,
    chart: Any = None,
) -> dict[str, Any]:
    type_key = _event_type_key_path(key)
    body: dict[str, Any] = {}
    _put_opt(body, "label", label)
    _put_opt(body, "icon", icon)
    _put_opt(body, "color", color)
    if fields is not None:
        if not isinstance(fields, list):
            raise PetzyError("fields передаётся списком определений полей")
        body["fields"] = fields
    if chart is not None:
        if not isinstance(chart, dict):
            raise PetzyError("chart передаётся словарём настроек графика")
        body["chart"] = chart
    if not body:
        raise PetzyError(BAD_EMPTY_UPDATE)
    return _compact(await api.put(f"/api/event-types/{type_key}", body))


async def delete_event_type(api: PetzyClient, *, key: Any, with_events: Any = False) -> dict[str, Any]:
    type_key = _event_type_key_path(key)
    if not isinstance(with_events, bool):
        raise PetzyError("with_events должно быть true или false")
    params = {"with_events": "true"} if with_events else None
    return _compact(await api.delete(f"/api/event-types/{type_key}", params=params))


# Events, history & stats ----------------------------------------------------------------------------------------------


async def add_event(
    api: PetzyClient,
    *,
    pet_id: Any,
    type: Any,
    date: Any,
    time: Any,
    fields: Any,
    comment: Any = "",
    tz: Any,
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    key = _type_key(type)
    date = _date(date)
    time = _time(time)
    values = _fields(fields)
    note = _comment(comment)
    body: dict[str, Any] = {
        "pet_id": pet_id,
        "type": key,
        "date": date,
        "time": time,
        "fields": values,
        "comment": note,
        "tz": _tz(tz),
    }
    response = await api.post("/api/events", body)
    record_id = response.get("id") if isinstance(response, dict) else None
    if not isinstance(record_id, str) or not record_id:
        raise PetzyError(UNCONFIRMED)
    # Сервер отвечает только id: остальное здесь показано так, как было отправлено.
    return {"id": record_id, "type": key, "date": date, "time": time, "fields": values, "comment": note}


async def update_event(
    api: PetzyClient,
    *,
    event_id: Any,
    date: Any = None,
    time: Any = None,
    fields: Any = None,
    comment: Any = None,
    tz: Any = None,
) -> dict[str, Any]:
    event_id = _object_id(event_id, BAD_RECORD_ID)
    body: dict[str, Any] = {}
    if date is not None:
        body["date"] = _date(date)
    if time is not None:
        body["time"] = _time(time)
    if fields is not None:
        body["fields"] = _fields(fields)
    if comment is not None:
        body["comment"] = _comment(comment)
    if tz is not None:
        body["tz"] = _tz(tz)
    if not body:
        raise PetzyError(BAD_EMPTY_UPDATE)
    return _compact(await api.put(f"/api/events/{event_id}", body))


async def delete_event(api: PetzyClient, *, event_id: Any) -> dict[str, Any]:
    event_id = _object_id(event_id, BAD_RECORD_ID)
    return _compact(await api.delete(f"/api/events/{event_id}"))


async def get_history(
    api: PetzyClient,
    *,
    pet_id: Any,
    limit: Any = HISTORY_LIMIT_DEFAULT,
    type: Any = None,
    page: Any = 1,
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    size = _limit(limit)
    page_num = _page(page)
    params: dict[str, Any] = {"pet_id": pet_id, "page": page_num, "page_size": size}
    if type is not None and str(type).strip():
        params["type"] = _type_key(type)
    response = await api.get("/api/history/timeline", params=params)
    items = [_history_item(item) for item in _objects(response, "items")]
    return {"items": items, "total": response.get("total")}


async def get_health_stats(api: PetzyClient, *, pet_id: Any, type: Any, days: Any = 30) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    key = _type_key(type)
    span = _days(days)
    response = await api.get("/api/stats/health", params={"pet_id": pet_id, "type": key, "days": span})
    return _compact(response)


# Medications & intakes ------------------------------------------------------------------------------------------------


async def list_medications(api: PetzyClient, *, pet_id: Any, client_date: Any = None, tz: Any = None) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    params: dict[str, Any] = {"pet_id": pet_id}
    if client_date is not None:
        params["client_date"] = _date(client_date)
    if tz is not None:
        params["tz"] = _tz(tz)
    return _compact(await api.get("/api/medications", params=params))


async def get_upcoming_doses(
    api: PetzyClient, *, pet_id: Any, client_datetime: Any = None, tz: Any = None
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    params: dict[str, Any] = {"pet_id": pet_id}
    if client_datetime is not None:
        params["client_datetime"] = _non_empty_str(client_datetime, "client_datetime не должен быть пустым")
    if tz is not None:
        params["tz"] = _tz(tz)
    return _compact(await api.get("/api/medications/upcoming", params=params))


async def list_medication_intakes(
    api: PetzyClient, *, pet_id: Any, page: Any = 1, limit: Any = HISTORY_LIMIT_DEFAULT
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    return _compact(
        await api.get(
            "/api/medications/intakes",
            params={"pet_id": pet_id, "page": _page(page), "page_size": _limit(limit)},
        )
    )


async def create_medication(
    api: PetzyClient,
    *,
    pet_id: Any,
    name: Any,
    type: Any,
    schedule: Any,
    default_dose: Any = 1.0,
    dose_unit: Any = None,
    form_factor: Any = None,
    strength: Any = None,
    dosage: Any = None,
    unit: Any = None,
    as_needed: Any = None,
    inventory_enabled: Any = None,
    inventory_total: Any = None,
    inventory_current: Any = None,
    inventory_warning_days: Any = None,
    started_on: Any = None,
    ended_on: Any = None,
    purpose: Any = None,
    prescribed_by: Any = None,
    comment: Any = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "pet_id": _pet_id(pet_id),
        "name": _non_empty_str(name, "Укажите название лекарства"),
        "type": _non_empty_str(type, "Укажите тип лекарства"),
        "schedule": _schedule(schedule),
        "default_dose": _number(default_dose, "default_dose должно быть числом"),
    }
    if started_on is not None:
        body["started_on"] = _date(started_on)
    if ended_on is not None:
        body["ended_on"] = _date(ended_on)
    for k, v in (
        ("dose_unit", dose_unit),
        ("form_factor", form_factor),
        ("strength", strength),
        ("dosage", dosage),
        ("unit", unit),
        ("purpose", purpose),
        ("prescribed_by", prescribed_by),
        ("comment", comment),
    ):
        _put_opt(body, k, v)
    if as_needed is not None:
        body["as_needed"] = _bool(as_needed, "as_needed")
    if inventory_enabled is not None:
        body["inventory_enabled"] = _bool(inventory_enabled, "inventory_enabled")
    for k, v in (
        ("inventory_total", inventory_total),
        ("inventory_current", inventory_current),
        ("inventory_warning_days", inventory_warning_days),
    ):
        if v is not None:
            body[k] = _number(v, f"{k} должно быть числом")
    return _compact(await api.post("/api/medications", body))


async def update_medication(
    api: PetzyClient,
    *,
    medication_id: Any,
    name: Any = None,
    type: Any = None,
    schedule: Any = None,
    default_dose: Any = None,
    dose_unit: Any = None,
    form_factor: Any = None,
    strength: Any = None,
    dosage: Any = None,
    unit: Any = None,
    as_needed: Any = None,
    inventory_enabled: Any = None,
    inventory_total: Any = None,
    inventory_current: Any = None,
    inventory_warning_days: Any = None,
    is_active: Any = None,
    started_on: Any = None,
    ended_on: Any = None,
    purpose: Any = None,
    prescribed_by: Any = None,
    comment: Any = None,
) -> dict[str, Any]:
    med_id = _object_id(medication_id, BAD_RECORD_ID)
    body: dict[str, Any] = {}
    if name is not None:
        body["name"] = _non_empty_str(name, "Название лекарства не может быть пустым")
    if type is not None:
        body["type"] = _non_empty_str(type, "Тип лекарства не может быть пустым")
    if schedule is not None:
        body["schedule"] = _schedule(schedule)
    if default_dose is not None:
        body["default_dose"] = _number(default_dose, "default_dose должно быть числом")
    if started_on is not None:
        body["started_on"] = _date(started_on)
    if ended_on is not None:
        body["ended_on"] = _date(ended_on)
    for k, v in (
        ("dose_unit", dose_unit),
        ("form_factor", form_factor),
        ("strength", strength),
        ("dosage", dosage),
        ("unit", unit),
        ("purpose", purpose),
        ("prescribed_by", prescribed_by),
        ("comment", comment),
    ):
        _put_opt(body, k, v)
    for k, v in (("as_needed", as_needed), ("inventory_enabled", inventory_enabled), ("is_active", is_active)):
        if v is not None:
            body[k] = _bool(v, k)
    for k, v in (
        ("inventory_total", inventory_total),
        ("inventory_current", inventory_current),
        ("inventory_warning_days", inventory_warning_days),
    ):
        if v is not None:
            body[k] = _number(v, f"{k} должно быть числом")
    if not body:
        raise PetzyError(BAD_EMPTY_UPDATE)
    return _compact(await api.put(f"/api/medications/{med_id}", body))


async def delete_medication(api: PetzyClient, *, medication_id: Any) -> dict[str, Any]:
    med_id = _object_id(medication_id, BAD_RECORD_ID)
    return _compact(await api.delete(f"/api/medications/{med_id}"))


async def log_medication_intake(
    api: PetzyClient,
    *,
    medication_id: Any,
    date: Any,
    time: Any,
    tz: Any,
    dose_taken: Any = None,
    skipped: Any = False,
    slot_date: Any = None,
    slot_time: Any = None,
    comment: Any = None,
    force: Any = False,
) -> dict[str, Any]:
    med_id = _object_id(medication_id, BAD_RECORD_ID)
    body: dict[str, Any] = {
        "date": _date(date),
        "time": _time(time),
        "tz": _tz(tz),
        "skipped": _bool(skipped, "skipped"),
        "force": _bool(force, "force"),
    }
    if dose_taken is not None:
        body["dose_taken"] = _number(dose_taken, "dose_taken должно быть числом")
    if slot_date is not None:
        body["slot_date"] = _date(slot_date)
    if slot_time is not None:
        body["slot_time"] = _time(slot_time)
    if comment is not None:
        body["comment"] = _comment(comment)
    return _compact(await api.post(f"/api/medications/{med_id}/log", body))


async def update_medication_intake(
    api: PetzyClient, *, intake_id: Any, date: Any, time: Any, tz: Any
) -> dict[str, Any]:
    iid = _object_id(intake_id, BAD_RECORD_ID)
    body = {"date": _date(date), "time": _time(time), "tz": _tz(tz)}
    return _compact(await api.put(f"/api/medications/intakes/{iid}", body))


async def delete_medication_intake(api: PetzyClient, *, intake_id: Any) -> dict[str, Any]:
    iid = _object_id(intake_id, BAD_RECORD_ID)
    return _compact(await api.delete(f"/api/medications/intakes/{iid}"))


async def restock_medication(api: PetzyClient, *, medication_id: Any, amount: Any) -> dict[str, Any]:
    med_id = _object_id(medication_id, BAD_RECORD_ID)
    qty = _number(amount, BAD_AMOUNT)
    if qty <= 0:
        raise PetzyError(BAD_AMOUNT)
    return _compact(await api.post(f"/api/medications/{med_id}/restock", {"amount": qty}))


# Medical card, records, profile, visit prep & vet shares --------------------------------------------------------------


async def get_medical_card(api: PetzyClient, *, pet_id: Any, tz: Any = None) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    params = {"tz": _tz(tz)} if tz is not None else None
    response = await api.get(f"/api/pets/{pet_id}/medical-card", params=params)
    card = response.get("card") if isinstance(response, dict) else None
    if not isinstance(card, dict):
        raise PetzyError(BAD_RESPONSE)
    sections: dict[str, Any] = {}
    for name, value in card.items():
        if name in CARD_SKIPPED_SECTIONS:
            continue
        compact = _compact(value)
        if compact is not None and compact != "":
            sections[name] = compact
    kept, left_out = _within_limit(sections, MEDICAL_CARD_MAX_CHARS)
    result: dict[str, Any] = {"card": kept, "truncated": bool(left_out)}
    if left_out:
        result["note"] = "ответ обрезан: не поместились разделы " + ", ".join(left_out)
    return result


async def get_medical_alerts(api: PetzyClient, *, pet_id: Any, tz: Any = None) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    params = {"tz": _tz(tz)} if tz is not None else None
    return _compact(await api.get(f"/api/pets/{pet_id}/medical-card/alerts", params=params))


async def list_medical_records(api: PetzyClient, *, pet_id: Any, kind: Any = None, tz: Any = None) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    params: dict[str, Any] = {"pet_id": pet_id}
    if kind is not None:
        if kind not in MEDICAL_RECORD_KINDS:
            raise PetzyError(BAD_KIND)
        params["kind"] = kind
    if tz is not None:
        params["tz"] = _tz(tz)
    return _compact(await api.get("/api/medical-records", params=params))


async def list_vaccine_catalog(api: PetzyClient) -> dict[str, Any]:
    return _compact(await api.get("/api/vaccines/catalog"))


async def add_medical_record(
    api: PetzyClient,
    *,
    pet_id: Any,
    kind: Any,
    date: Any,
    title: Any,
    next_due: Any = None,
    clinic: Any = None,
    vet: Any = None,
    note: Any = None,
    batch: Any = None,
    target: Any = None,
    protects: Any = None,
    complaint: Any = None,
    diagnosis: Any = None,
    recommendations: Any = None,
    document_ids: Any = None,
) -> dict[str, Any]:
    if not isinstance(kind, str) or kind not in MEDICAL_RECORD_KINDS:
        raise PetzyError(BAD_KIND)
    body: dict[str, Any] = {
        "pet_id": _pet_id(pet_id),
        "kind": kind,
        "date": _date(date),
        "title": _non_empty_str(title, "Укажите название записи"),
    }
    if next_due is not None:
        body["next_due"] = _date(next_due)
    for k, v in (
        ("clinic", clinic),
        ("vet", vet),
        ("note", note),
        ("batch", batch),
        ("target", target),
        ("protects", protects),
        ("complaint", complaint),
        ("diagnosis", diagnosis),
        ("recommendations", recommendations),
    ):
        _put_opt(body, k, v)
    if document_ids is not None:
        body["document_ids"] = _object_id_list(document_ids)
    return _compact(await api.post("/api/medical-records", body))


async def update_medical_record(
    api: PetzyClient,
    *,
    record_id: Any,
    date: Any,
    title: Any,
    next_due: Any = None,
    clinic: Any = None,
    vet: Any = None,
    note: Any = None,
    batch: Any = None,
    target: Any = None,
    protects: Any = None,
    complaint: Any = None,
    diagnosis: Any = None,
    recommendations: Any = None,
    document_ids: Any = None,
) -> dict[str, Any]:
    rid = _object_id(record_id, BAD_RECORD_ID)
    body: dict[str, Any] = {
        "date": _date(date),
        "title": _non_empty_str(title, "Укажите название записи"),
    }
    if next_due is not None:
        body["next_due"] = _date(next_due)
    for k, v in (
        ("clinic", clinic),
        ("vet", vet),
        ("note", note),
        ("batch", batch),
        ("target", target),
        ("protects", protects),
        ("complaint", complaint),
        ("diagnosis", diagnosis),
        ("recommendations", recommendations),
    ):
        _put_opt(body, k, v)
    if document_ids is not None:
        body["document_ids"] = _object_id_list(document_ids)
    return _compact(await api.put(f"/api/medical-records/{rid}", body))


async def delete_medical_record(api: PetzyClient, *, record_id: Any) -> dict[str, Any]:
    rid = _object_id(record_id, BAD_RECORD_ID)
    return _compact(await api.delete(f"/api/medical-records/{rid}"))


async def update_medical_profile(
    api: PetzyClient,
    *,
    pet_id: Any,
    chip_number: Any = None,
    blood_type: Any = None,
    allergies: Any = None,
    allergies_none_known: Any = None,
    conditions: Any = None,
    diet: Any = None,
    living: Any = None,
    reproduction: Any = None,
    clinics: Any = None,
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    body: dict[str, Any] = {}
    for k, v in (
        ("chip_number", chip_number),
        ("blood_type", blood_type),
        ("diet", diet),
        ("living", living),
        ("reproduction", reproduction),
    ):
        _put_opt(body, k, v)
    if allergies is not None:
        if not isinstance(allergies, list):
            raise PetzyError("allergies передаётся списком")
        body["allergies"] = allergies
    if allergies_none_known is not None:
        body["allergies_none_known"] = _bool(allergies_none_known, "allergies_none_known")
    if conditions is not None:
        if not isinstance(conditions, list):
            raise PetzyError("conditions передаётся списком")
        body["conditions"] = conditions
    if clinics is not None:
        if not isinstance(clinics, list):
            raise PetzyError("clinics передаётся списком")
        body["clinics"] = clinics
    return _compact(await api.put(f"/api/pets/{pet_id}/medical-profile", body))


async def update_visit_prep(
    api: PetzyClient, *, pet_id: Any, complaint: Any = None, checks: Any = None
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    body: dict[str, Any] = {}
    _put_opt(body, "complaint", complaint)
    if checks is not None:
        if not isinstance(checks, dict):
            raise PetzyError("checks передаётся словарём признаков")
        body["checks"] = checks
    return _compact(await api.put(f"/api/pets/{pet_id}/visit-prep", body))


async def list_medical_shares(api: PetzyClient, *, pet_id: Any) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    return _compact(await api.get(f"/api/pets/{pet_id}/medical-card/shares"))


async def create_medical_share(
    api: PetzyClient, *, pet_id: Any, days: Any = 7, include_documents: Any = False
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    if isinstance(days, bool) or days not in SHARE_DAYS:
        raise PetzyError(BAD_SHARE_DAYS)
    if not isinstance(include_documents, bool):
        raise PetzyError("include_documents передаётся как true или false")
    body: dict[str, Any] = {"days": days}
    if include_documents:
        body["include_documents"] = True
    return _compact(await api.post(f"/api/pets/{pet_id}/medical-card/shares", body))


async def revoke_medical_share(api: PetzyClient, *, pet_id: Any, share_id: Any) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    sid = _object_id(share_id, BAD_RECORD_ID)
    return _compact(await api.delete(f"/api/pets/{pet_id}/medical-card/shares/{sid}"))


# Documents ------------------------------------------------------------------------------------------------------------


async def list_documents(
    api: PetzyClient,
    *,
    pet_id: Any,
    category: Any = None,
    page: Any = 1,
    limit: Any = HISTORY_LIMIT_DEFAULT,
) -> dict[str, Any]:
    pet_id = _pet_id(pet_id)
    params: dict[str, Any] = {"pet_id": pet_id, "page": _page(page), "page_size": _limit(limit)}
    if category is not None and str(category).strip():
        params["category"] = str(category).strip()
    return _compact(await api.get("/api/documents", params=params))


async def get_document(api: PetzyClient, *, document_id: Any) -> dict[str, Any]:
    doc_id = _object_id(document_id, BAD_RECORD_ID)
    detail = await api.get(f"/api/documents/{doc_id}")
    download = await api.get(f"/api/documents/{doc_id}/download")
    return {
        "document": _compact(detail.get("document") if isinstance(detail, dict) else detail),
        "download": _compact(download),
    }


async def update_document(
    api: PetzyClient,
    *,
    document_id: Any,
    title: Any = None,
    category: Any = None,
    note: Any = None,
    document_date: Any = None,
    expires_at: Any = None,
) -> dict[str, Any]:
    doc_id = _object_id(document_id, BAD_RECORD_ID)
    body: dict[str, Any] = {}
    _put_opt(body, "title", title)
    _put_opt(body, "category", category)
    _put_opt(body, "note", note)
    if document_date is not None:
        body["document_date"] = "" if document_date == "" else _date(document_date)
    if expires_at is not None:
        body["expires_at"] = "" if expires_at == "" else _date(expires_at)
    if not body:
        raise PetzyError(BAD_EMPTY_UPDATE)
    return _compact(await api.put(f"/api/documents/{doc_id}", body))


async def delete_document(api: PetzyClient, *, document_id: Any) -> dict[str, Any]:
    doc_id = _object_id(document_id, BAD_RECORD_ID)
    return _compact(await api.delete(f"/api/documents/{doc_id}"))


# Helpers & validation -------------------------------------------------------------------------------------------------


def _objects(response: Any, key: str) -> list[dict[str, Any]]:
    items = response.get(key) if isinstance(response, dict) else None
    if not isinstance(items, list):
        raise PetzyError(BAD_RESPONSE)
    return [item for item in items if isinstance(item, dict)]


def _event_type(item: dict[str, Any]) -> dict[str, Any]:
    fields = item.get("fields")
    return {
        "key": item.get("key"),
        "label": item.get("label"),
        "fields": [_field(field) for field in fields if isinstance(field, dict)] if isinstance(fields, list) else [],
    }


def _field(field: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "name": field.get("name"),
        "label": field.get("label"),
        "type": field.get("type"),
        "required": bool(field.get("required")),
    }
    for key in ("min", "max", "step"):
        if field.get(key) is not None:
            out[key] = field[key]
    options = field.get("options")
    if isinstance(options, list):
        out["options"] = [{"value": o.get("value"), "text": o.get("text")} for o in options if isinstance(o, dict)]
    return out


def _history_item(item: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"id": item.get("_id")}
    for key in HISTORY_KEYS:
        value = item.get(key)
        if value is None or value == "" or value == {} or value is False:
            continue
        if key == "date_time" and isinstance(value, str) and len(value) >= 16 and value[10] == "T":
            # The clock as typed, the form this tool has always shown; the zone is not part of the answer.
            value = f"{value[:10]} {value[11:16]}"
        out[key] = value
    return out


def _compact(value: Any) -> Any:
    """Без null и пустых строк. Нули, false и пустые списки остаются: «аллергий нет» тоже ответ."""
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for key, item in value.items():
            compact = _compact(item)
            if compact is not None and compact != "":
                out[key] = compact
        return out
    if isinstance(value, list):
        compact_items = [_compact(item) for item in value]
        return [item for item in compact_items if item is not None and item != ""]
    return value


def _within_limit(sections: dict[str, Any], limit: int) -> tuple[dict[str, Any], list[str]]:
    """Разделы целиком, пока они помещаются. Что не поместилось, назвать по имени, а не обрезать посреди JSON."""
    kept: dict[str, Any] = {}
    used = 0
    for name, value in sections.items():
        size = len(json.dumps({name: value}, ensure_ascii=False, separators=(",", ":")))
        if used + size > limit:
            return kept, [left for left in sections if left not in kept]
        kept[name] = value
        used += size
    return kept, []


def _put_opt(body: dict[str, Any], key: str, value: Any) -> None:
    if value is not None:
        body[key] = value


def _pet_id(value: Any) -> str:
    return _object_id(value, BAD_PET_ID)


def _object_id(value: Any, error: str) -> str:
    if not isinstance(value, str) or not PET_ID.fullmatch(value):
        raise PetzyError(error)
    return value


def _object_id_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        raise PetzyError("document_ids передаётся списком идентификаторов")
    return [_object_id(item, BAD_RECORD_ID) for item in value]


def _type_key(value: Any) -> str:
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > TYPE_MAX_LENGTH:
        raise PetzyError(BAD_TYPE)
    return value.strip()


def _event_type_key_path(value: Any) -> str:
    if not isinstance(value, str) or not KEY_PATTERN.fullmatch(value.strip()):
        raise PetzyError(BAD_TYPE)
    return quote(value.strip(), safe="")


def _username(value: Any) -> str:
    if not isinstance(value, str) or not USERNAME_PATTERN.fullmatch(value.strip()):
        raise PetzyError(BAD_USERNAME)
    return value.strip()


def _non_empty_str(value: Any, error: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise PetzyError(error)
    return value.strip()


def _bool(value: Any, name: str) -> bool:
    if not isinstance(value, bool):
        raise PetzyError(f"{name} должно быть true или false")
    return value


def _number(value: Any, error: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise PetzyError(error)
    return float(value)


def _schedule(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise PetzyError(BAD_SCHEDULE)
    days = value.get("days")
    times = value.get("times")
    if (
        not isinstance(days, list)
        or not days
        or any(isinstance(d, bool) or not isinstance(d, int) or not 0 <= d <= 6 for d in days)
    ):
        raise PetzyError(BAD_SCHEDULE)
    if not isinstance(times, list) or not times:
        raise PetzyError(BAD_SCHEDULE)
    checked_times = [_time(t) for t in times]
    return {"days": days, "times": checked_times}


def _date(value: Any) -> str:
    if not isinstance(value, str) or not DATE.fullmatch(value):
        raise PetzyError(BAD_DATE)
    try:
        datetime.strptime(value, "%Y-%m-%d")
    except ValueError:
        raise PetzyError(BAD_DATE) from None
    return value


def _time(value: Any) -> str:
    if not isinstance(value, str) or not TIME.fullmatch(value):
        raise PetzyError(BAD_TIME)
    try:
        datetime.strptime(value, "%H:%M")
    except ValueError:
        raise PetzyError(BAD_TIME) from None
    return value


def _fields(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict) or not all(isinstance(name, str) for name in value):
        raise PetzyError(BAD_FIELDS)
    return value


def _comment(value: Any) -> str:
    if value is None:
        return ""
    if not isinstance(value, str) or len(value) > COMMENT_MAX_LENGTH:
        raise PetzyError(BAD_COMMENT)
    return value


def _tz(value: Any) -> str:
    if not isinstance(value, str) or not value or len(value) > TZ_MAX_LENGTH:
        raise PetzyError(BAD_TZ)
    return value


def _limit(value: Any) -> int:
    # bool is an int in Python, but true is not a number of records.
    if isinstance(value, bool) or not isinstance(value, int) or not HISTORY_LIMIT_MIN <= value <= HISTORY_LIMIT_MAX:
        raise PetzyError(BAD_LIMIT)
    return value


def _page(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise PetzyError(BAD_PAGE)
    return value


def _days(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not STATS_DAYS_MIN <= value <= STATS_DAYS_MAX:
        raise PetzyError(BAD_DAYS)
    return value
