"""MCP-сервер Petzy: полное управление дневником питомца (44 инструмента) через OAuth 2.1 или личный токен.

Инструмент отвечает CallToolResult, а не исключением. Модель получает русский текст ошибки без служебного префикса
SDK, а журнал не получает трассировок на ожидаемые ошибки.
"""

import json
from collections.abc import Awaitable, Callable, Mapping
from typing import Annotated, Any

import httpx
from mcp.server.mcpserver import Context, MCPServer
from mcp.types import CallToolResult, TextContent, ToolAnnotations
from pydantic import Field

from . import __version__, tools
from .auth import MISSING_TOKEN_TEXT, TokenError, personal_token
from .client import PetzyClient, PetzyError

INSTRUCTIONS = (
    "Дневник питомца Petzy. Работайте по порядку. 1) list_pets: найдите питомца по имени, которое назвал "
    "пользователь, и возьмите его id. Если имя не совпадает ни с одним или совпадает с двумя, спросите пользователя. "
    "2) list_event_types: ключ типа (key) и имена полей (fields) для add_event берите только оттуда. "
    "Обязательные поля (required), которых пользователь не назвал, спросите у пользователя. "
    "3) add_event: одна запись за один вызов. Дату «сегодня» берите из контекста, если там есть текущая дата, "
    "иначе спросите. Время не выдумывайте: если его не назвали, спросите. Пояс (tz) тоже не выдумывайте: "
    "спросите, если его не знаете. "
    "4) Перед update_medical_profile сначала вызовите get_medical_card, потому что профиль перезаписывается целиком. "
    "5) Перед удалением питомца вызовите delete_pet с confirm=false, покажите последствия и дождитесь подтверждения. "
    "Перед удалением записей, курсов лекарств, медзаписей, документов или отзывом доступа тоже просите подтверждение."
)

READ_ONLY = ToolAnnotations(read_only_hint=True, destructive_hint=False, idempotent_hint=True, open_world_hint=False)
WRITE_OP = ToolAnnotations(read_only_hint=False, destructive_hint=False, idempotent_hint=False, open_world_hint=False)
IDEMPOTENT_WRITE = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, idempotent_hint=True, open_world_hint=False
)
DESTRUCTIVE = ToolAnnotations(read_only_hint=False, destructive_hint=True, idempotent_hint=False, open_world_hint=False)


def token_for_call(ctx: Context, stdio_token: str | None) -> str:
    """Токен доступа для одного вызова (OAuth 2.1 или личный).

    Вызов по HTTP несёт свой заголовок Authorization, и токен берётся только из него: запасной токен сервера в такой
    вызов не подставляется. У вызова через stdio заголовков нет, и его токен задан при запуске (PETZY_TOKEN).
    """
    headers = _headers(ctx)
    if headers is None:
        if stdio_token is None:
            raise PetzyError(MISSING_TOKEN_TEXT)
        return stdio_token
    try:
        return personal_token(headers.get("authorization"))
    except TokenError as exc:
        raise PetzyError(exc.message) from None


def _headers(ctx: Context) -> Mapping[str, str] | None:
    try:
        return ctx.headers
    except ValueError:  # вызов сделан прямо в коде, не из запроса: заголовков нет
        return None


def _result(text: str, *, is_error: bool = False) -> CallToolResult:
    return CallToolResult(content=[TextContent(type="text", text=text)], is_error=is_error)


def build_server(
    api_url: str,
    *,
    api_transport: httpx.AsyncBaseTransport | None = None,
    stdio_token: str | None = None,
) -> MCPServer:
    """MCP-сервер с 44 инструментами. Для HTTP stdio_token не задают: каждый запрос несёт свой доступ."""
    server = MCPServer("petzy", instructions=INSTRUCTIONS, version=__version__)

    async def run_tool(ctx: Context, call: Callable[[PetzyClient], Awaitable[Any]], scope: str) -> CallToolResult:
        try:
            token = token_for_call(ctx, stdio_token)
            async with PetzyClient(api_url, token, api_transport, scope=scope) as api:
                data = await call(api)
        except PetzyError as exc:
            return _result(exc.message, is_error=True)
        return _result(json.dumps(data, ensure_ascii=False, separators=(",", ":")))

    # Pets & family ----------------------------------------------------------------------------------------------------

    @server.tool(
        description=(
            "Питомцы, к которым есть доступ у этого токена: номер (id), имя и вид (dog, cat и т. д.). "
            "Начните с этого инструмента: номер питомца нужен всем остальным. Ничего не меняет."
        ),
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_pets(ctx: Context) -> CallToolResult:
        return await run_tool(ctx, tools.list_pets, "pets:read")

    @server.tool(
        description="Полная карточка одного питомца: порода, дата рождения, пол, стерилизация, заметки, оформление.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_pet(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.get_pet(api, pet_id=pet_id), "pets:read")

    @server.tool(
        description="Создаёт нового питомца в дневнике.",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def create_pet(
        ctx: Context,
        name: Annotated[str, Field(description="Имя питомца")],
        species: Annotated[str | None, Field(description="Вид животного, например cat или dog")] = None,
        breed: Annotated[str | None, Field(description="Порода")] = None,
        birth_date: Annotated[str | None, Field(description="Дата рождения ГГГГ-ММ-ДД")] = None,
        gender: Annotated[str | None, Field(description="Пол (male, female и т. д.)")] = None,
        is_neutered: Annotated[bool | None, Field(description="Стерилизован или кастрирован")] = None,
        tz: Annotated[str | None, Field(description="IANA-пояс питомца, например Europe/Moscow")] = None,
        health_notes: Annotated[str | None, Field(description="Короткие заметки о здоровье")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.create_pet(
                api,
                name=name,
                species=species,
                breed=breed,
                birth_date=birth_date,
                gender=gender,
                is_neutered=is_neutered,
                tz=tz,
                health_notes=health_notes,
            ),
            "pets:write",
        )

    @server.tool(
        description="Меняет поля питомца (только владелец). Непереданные поля сохраняют прежнее значение.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_pet(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        name: Annotated[str | None, Field(description="Новое имя")] = None,
        species: Annotated[str | None, Field(description="Вид животного")] = None,
        breed: Annotated[str | None, Field(description="Порода")] = None,
        birth_date: Annotated[str | None, Field(description="Дата рождения ГГГГ-ММ-ДД")] = None,
        gender: Annotated[str | None, Field(description="Пол")] = None,
        is_neutered: Annotated[bool | None, Field(description="Стерилизован или кастрирован")] = None,
        tz: Annotated[str | None, Field(description="IANA-пояс питомца")] = None,
        health_notes: Annotated[str | None, Field(description="Заметки о здоровье")] = None,
        tiles_settings: Annotated[dict[str, Any] | None, Field(description="Настройки типов в «+»")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_pet(
                api,
                pet_id=pet_id,
                name=name,
                species=species,
                breed=breed,
                birth_date=birth_date,
                gender=gender,
                is_neutered=is_neutered,
                tz=tz,
                health_notes=health_notes,
                tiles_settings=tiles_settings,
            ),
            "pets:write",
        )

    @server.tool(
        description=(
            "Удаляет питомца (только владелец). С confirm=false ничего не удаляет, а возвращает сколько записей, "
            "лекарств и документов пропадёт. Вызывайте с confirm=true только после подтверждения пользователя."
        ),
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_pet(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        confirm: Annotated[bool, Field(description="false: показать последствия; true: удалить навсегда")] = False,
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.delete_pet(api, pet_id=pet_id, confirm=confirm), "pets:write")

    @server.tool(
        description="Сохраняет значения по умолчанию для форм новых записей питомца.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_pet_form_defaults(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        form_defaults: Annotated[dict[str, Any], Field(description="Словарь «ключ типа: {поле: строка}»")],
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_pet_form_defaults(api, pet_id=pet_id, form_defaults=form_defaults),
            "pets:write",
        )

    @server.tool(
        description="Меняет оформление карточки и ленты питомца: подпись, цвет, шрифт, рамку, фон карточки и экрана.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_pet_look(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        tagline: Annotated[str | None, Field(description="Короткая подпись")] = None,
        accent: Annotated[str | None, Field(description="Цветовой акцент")] = None,
        font: Annotated[str | None, Field(description="Шрифт имени")] = None,
        frame: Annotated[str | None, Field(description="Рамка фото")] = None,
        backdrop: Annotated[str | None, Field(description="Фон карточки")] = None,
        scene: Annotated[str | None, Field(description="Фон экрана")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_pet_look(
                api,
                pet_id=pet_id,
                tagline=tagline,
                accent=accent,
                font=font,
                frame=frame,
                backdrop=backdrop,
                scene=scene,
            ),
            "pets:write",
        )

    @server.tool(
        description="Показывает входящие приглашения к чужим питомцам, которые ещё не приняты.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_pet_invites(ctx: Context) -> CallToolResult:
        return await run_tool(ctx, tools.list_pet_invites, "pets:read")

    @server.tool(
        description=(
            "Управление семейным доступом к питомцу. action: invite (пригласить по логину), remove (убрать доступ "
            "по логину), accept_invite (принять приглашение), decline_invite (отклонить), leave (выйти из доступа)."
        ),
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def manage_pet_access(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца, 24 символа")],
        action: Annotated[str, Field(description="invite, remove, accept_invite, decline_invite или leave")],
        username: Annotated[str | None, Field(description="Логин пользователя (для invite и remove)")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.manage_pet_access(api, pet_id=pet_id, action=action, username=username),
            "pets:write",
        )

    # Event types ------------------------------------------------------------------------------------------------------

    @server.tool(
        description=(
            "Типы записей дневника, которые можно добавить через add_event, и поля каждого типа. Вызовите его перед "
            "add_event: ключ типа (key) и имена полей (fields) берутся отсюда. У поля есть required, type (number, "
            "text, select, textarea), min, max, step и options (value отправляется, text показывается). Единица "
            "измерения написана в подписи поля, например «Вес корма (г)». Ничего не меняет."
        ),
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_event_types(ctx: Context) -> CallToolResult:
        return await run_tool(ctx, tools.list_event_types, "pets:read")

    @server.tool(
        description="Создаёт собственный тип записи с полями и необязательной настройкой графика.",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def create_event_type(
        ctx: Context,
        label: Annotated[str, Field(description="Название типа записи")],
        icon: Annotated[str, Field(description="Имя иконки")],
        color: Annotated[str, Field(description="Цвет типа")],
        fields: Annotated[list[dict[str, Any]] | None, Field(description="Список полей типа")] = None,
        chart: Annotated[dict[str, Any] | None, Field(description="Настройка графика")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.create_event_type(api, label=label, icon=icon, color=color, fields=fields, chart=chart),
            "pets:write",
        )

    @server.tool(
        description="Меняет название, иконку, цвет, поля или график существующего типа записи.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_event_type(
        ctx: Context,
        key: Annotated[str, Field(description="Ключ типа записи из list_event_types")],
        label: Annotated[str | None, Field(description="Новое название")] = None,
        icon: Annotated[str | None, Field(description="Новая иконка")] = None,
        color: Annotated[str | None, Field(description="Новый цвет")] = None,
        fields: Annotated[list[dict[str, Any]] | None, Field(description="Обновлённый список полей")] = None,
        chart: Annotated[dict[str, Any] | None, Field(description="Обновлённая настройка графика")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_event_type(
                api, key=key, label=label, icon=icon, color=color, fields=fields, chart=chart
            ),
            "pets:write",
        )

    @server.tool(
        description="Удаляет свой тип записи. with_events=true удалит также все записи этого типа.",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_event_type(
        ctx: Context,
        key: Annotated[str, Field(description="Ключ своего типа записи")],
        with_events: Annotated[bool, Field(description="Удалить вместе со всеми записями этого типа")] = False,
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.delete_event_type(api, key=key, with_events=with_events), "pets:write"
        )

    # Events, history & stats ------------------------------------------------------------------------------------------

    @server.tool(
        description=(
            "Последние записи дневника питомца, новые сверху: записи и приёмы лекарств. В каждой записи есть id, "
            "record_type (ключ типа записи или medications для приёма), date_time (ГГГГ-ММ-ДД ЧЧ:ММ), fields и "
            "comment. У приёма есть medication_name, dose_taken, dose_unit, а skipped означает пропущенный приём. "
            "В ответе total: всего записей. Можно фильтровать по type и листать page. Ничего не меняет."
        ),
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_history(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        limit: Annotated[int, Field(description="Сколько записей показать, от 1 до 100, по умолчанию 20")] = (
            tools.HISTORY_LIMIT_DEFAULT
        ),
        type: Annotated[str | None, Field(description="Фильтр по ключу типа записи или medications")] = None,
        page: Annotated[int, Field(description="Номер страницы, от 1")] = 1,
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.get_history(api, pet_id=pet_id, limit=limit, type=type, page=page), "history:read"
        )

    @server.tool(
        description="Статистика по типу записи для графиков и трендов (например вес за 30, 90 или 365 дней).",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_health_stats(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        type: Annotated[str, Field(description="Ключ типа записи, например weight")],
        days: Annotated[int, Field(description="За сколько дней вернуть данные, по умолчанию 30")] = 30,
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.get_health_stats(api, pet_id=pet_id, type=type, days=days), "history:read"
        )

    @server.tool(
        description=(
            "Добавляет одну запись в дневник питомца: вес, кормление и другие типы из list_event_types. "
            "Перед вызовом получите ключ типа и поля через list_event_types. Ключ type тот же, что record_type в "
            "истории. Дата ГГГГ-ММ-ДД, время ЧЧ:ММ, tz пояс (IANA-имя, например Asia/Almaty), fields словарь «имя "
            "поля: значение». Если Petzy ответил «Такая запись уже сохранена», запись уже есть: не записывайте снова."
        ),
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def add_event(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        type: Annotated[str, Field(description="Ключ типа записи из list_event_types, например weight")],
        date: Annotated[
            str,
            Field(
                description="Дата в формате ГГГГ-ММ-ДД. «Сегодня» берите из контекста, если там есть текущая дата, "
                "иначе спросите"
            ),
        ],
        time: Annotated[
            str,
            Field(description="Время в формате ЧЧ:ММ. Если пользователь его не назвал, спросите: не выдумывайте"),
        ],
        fields: Annotated[
            dict[str, Any],
            Field(
                description="Значения полей: имя поля и значение, имена берутся из list_event_types. "
                "Число передавайте числом без единиц: 50, а не «50 г»"
            ),
        ],
        tz: Annotated[
            str,
            Field(
                description="IANA-имя пояса, в котором введено время, например Asia/Almaty. Обязательно: без пояса "
                "время не сохраняется. Пояс пользователя, если не знаете, спросите"
            ),
        ],
        comment: Annotated[str, Field(description="Комментарий, до 500 символов, можно пустой")] = "",
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.add_event(
                api, pet_id=pet_id, type=type, date=date, time=time, fields=fields, comment=comment, tz=tz
            ),
            "events:write",
        )

    @server.tool(
        description="Изменяет существующую запись ленты (тип записи не меняется). Указывайте только нужные поля.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_event(
        ctx: Context,
        event_id: Annotated[str, Field(description="Номер записи из get_history, 24 символа")],
        date: Annotated[str | None, Field(description="Дата ГГГГ-ММ-ДД")] = None,
        time: Annotated[str | None, Field(description="Время ЧЧ:ММ")] = None,
        fields: Annotated[dict[str, Any] | None, Field(description="Новые значения полей")] = None,
        comment: Annotated[str | None, Field(description="Комментарий, до 500 символов")] = None,
        tz: Annotated[str | None, Field(description="IANA-пояс при изменении времени")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_event(
                api, event_id=event_id, date=date, time=time, fields=fields, comment=comment, tz=tz
            ),
            "events:write",
        )

    @server.tool(
        description="Удаляет запись из ленты питомца (попросите подтверждение у пользователя).",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_event(
        ctx: Context,
        event_id: Annotated[str, Field(description="Номер записи из get_history, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.delete_event(api, event_id=event_id), "events:write")

    # Medications & intakes --------------------------------------------------------------------------------------------

    @server.tool(
        description="Список курсов лекарств питомца: расписание, доза, остаток, статус и ближайшие приёмы.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_medications(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        client_date: Annotated[str | None, Field(description="Дата клиента ГГГГ-ММ-ДД")] = None,
        tz: Annotated[str | None, Field(description="IANA-пояс")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.list_medications(api, pet_id=pet_id, client_date=client_date, tz=tz),
            "medications:read",
        )

    @server.tool(
        description="Ближайшие приёмы лекарств питомца на сегодня и ближайшие дни.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_upcoming_doses(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        client_datetime: Annotated[str | None, Field(description="Текущее время с поясом ISO 8601")] = None,
        tz: Annotated[str | None, Field(description="IANA-пояс")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.get_upcoming_doses(api, pet_id=pet_id, client_datetime=client_datetime, tz=tz),
            "medications:read",
        )

    @server.tool(
        description="Журнал отмеченных и пропущенных приёмов лекарств питомца.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_medication_intakes(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        page: Annotated[int, Field(description="Номер страницы, от 1")] = 1,
        limit: Annotated[int, Field(description="Записей на странице, от 1 до 100")] = tools.HISTORY_LIMIT_DEFAULT,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.list_medication_intakes(api, pet_id=pet_id, page=page, limit=limit),
            "medications:read",
        )

    @server.tool(
        description="Создаёт новый курс лекарства с расписанием, дозировкой и необязательным учётом остатка.",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def create_medication(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        name: Annotated[str, Field(description="Название лекарства")],
        type: Annotated[str, Field(description="Тип, например tablet, liquid, drops, injection")],
        schedule: Annotated[
            dict[str, Any],
            Field(description="Расписание: {'days': [0..6] (0=пн, 6=вс), 'times': ['08:00', '20:00']}"),
        ],
        default_dose: Annotated[float, Field(description="Доза за один приём")] = 1.0,
        dose_unit: Annotated[str | None, Field(description="Единица дозы, например таблетка или мл")] = None,
        form_factor: Annotated[str | None, Field(description="Форма выпуска")] = None,
        strength: Annotated[str | None, Field(description="Концентрация или дозировка вещества")] = None,
        dosage: Annotated[str | None, Field(description="Описание дозировки")] = None,
        unit: Annotated[str | None, Field(description="Единица учёта упаковки")] = None,
        as_needed: Annotated[bool | None, Field(description="По необходимости (без строгого расписания)")] = None,
        inventory_enabled: Annotated[bool | None, Field(description="Вести учёт остатка")] = None,
        inventory_total: Annotated[float | None, Field(description="Размер упаковки")] = None,
        inventory_current: Annotated[float | None, Field(description="Текущий остаток")] = None,
        inventory_warning_days: Annotated[float | None, Field(description="За сколько дней предупреждать")] = None,
        started_on: Annotated[str | None, Field(description="Дата начала ГГГГ-ММ-ДД")] = None,
        ended_on: Annotated[str | None, Field(description="Дата окончания ГГГГ-ММ-ДД")] = None,
        purpose: Annotated[str | None, Field(description="Повод или назначение")] = None,
        prescribed_by: Annotated[str | None, Field(description="Врач, который назначил")] = None,
        comment: Annotated[str | None, Field(description="Комментарий")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.create_medication(
                api,
                pet_id=pet_id,
                name=name,
                type=type,
                schedule=schedule,
                default_dose=default_dose,
                dose_unit=dose_unit,
                form_factor=form_factor,
                strength=strength,
                dosage=dosage,
                unit=unit,
                as_needed=as_needed,
                inventory_enabled=inventory_enabled,
                inventory_total=inventory_total,
                inventory_current=inventory_current,
                inventory_warning_days=inventory_warning_days,
                started_on=started_on,
                ended_on=ended_on,
                purpose=purpose,
                prescribed_by=prescribed_by,
                comment=comment,
            ),
            "medications:write",
        )

    @server.tool(
        description="Обновляет курс лекарства (расписание, дозу, остаток, статус is_active и др.).",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_medication(
        ctx: Context,
        medication_id: Annotated[str, Field(description="Номер курса лекарства, 24 символа")],
        name: Annotated[str | None, Field(description="Название")] = None,
        type: Annotated[str | None, Field(description="Тип")] = None,
        schedule: Annotated[dict[str, Any] | None, Field(description="Расписание: {'days': [...], 'times': [...]}")] = (
            None
        ),
        default_dose: Annotated[float | None, Field(description="Доза за приём")] = None,
        dose_unit: Annotated[str | None, Field(description="Единица дозы")] = None,
        form_factor: Annotated[str | None, Field(description="Форма выпуска")] = None,
        strength: Annotated[str | None, Field(description="Концентрация")] = None,
        dosage: Annotated[str | None, Field(description="Описание дозировки")] = None,
        unit: Annotated[str | None, Field(description="Единица учёта")] = None,
        as_needed: Annotated[bool | None, Field(description="По необходимости")] = None,
        inventory_enabled: Annotated[bool | None, Field(description="Вести учёт остатка")] = None,
        inventory_total: Annotated[float | None, Field(description="Размер упаковки")] = None,
        inventory_current: Annotated[float | None, Field(description="Текущий остаток")] = None,
        inventory_warning_days: Annotated[float | None, Field(description="За сколько дней предупреждать")] = None,
        is_active: Annotated[bool | None, Field(description="Активен ли курс")] = None,
        started_on: Annotated[str | None, Field(description="Дата начала ГГГГ-ММ-ДД")] = None,
        ended_on: Annotated[str | None, Field(description="Дата окончания ГГГГ-ММ-ДД")] = None,
        purpose: Annotated[str | None, Field(description="Повод")] = None,
        prescribed_by: Annotated[str | None, Field(description="Врач")] = None,
        comment: Annotated[str | None, Field(description="Комментарий")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_medication(
                api,
                medication_id=medication_id,
                name=name,
                type=type,
                schedule=schedule,
                default_dose=default_dose,
                dose_unit=dose_unit,
                form_factor=form_factor,
                strength=strength,
                dosage=dosage,
                unit=unit,
                as_needed=as_needed,
                inventory_enabled=inventory_enabled,
                inventory_total=inventory_total,
                inventory_current=inventory_current,
                inventory_warning_days=inventory_warning_days,
                is_active=is_active,
                started_on=started_on,
                ended_on=ended_on,
                purpose=purpose,
                prescribed_by=prescribed_by,
                comment=comment,
            ),
            "medications:write",
        )

    @server.tool(
        description="Удаляет курс лекарства вместе со всеми его приёмами (попросите подтверждение).",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_medication(
        ctx: Context,
        medication_id: Annotated[str, Field(description="Номер курса лекарства, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.delete_medication(api, medication_id=medication_id), "medications:write"
        )

    @server.tool(
        description="Отмечает выданный или пропущенный приём лекарства (автоматически списывает остаток, если включён).",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def log_medication_intake(
        ctx: Context,
        medication_id: Annotated[str, Field(description="Номер курса лекарства, 24 символа")],
        date: Annotated[str, Field(description="Дата ГГГГ-ММ-ДД")],
        time: Annotated[str, Field(description="Время ЧЧ:ММ")],
        tz: Annotated[str, Field(description="IANA-пояс")],
        dose_taken: Annotated[float | None, Field(description="Выданная доза")] = None,
        skipped: Annotated[bool, Field(description="true, если приём пропущен")] = False,
        slot_date: Annotated[str | None, Field(description="Дата слота расписания ГГГГ-ММ-ДД")] = None,
        slot_time: Annotated[str | None, Field(description="Время слота расписания ЧЧ:ММ")] = None,
        comment: Annotated[str | None, Field(description="Комментарий")] = None,
        force: Annotated[bool, Field(description="Записать даже если слот уже отмечен")] = False,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.log_medication_intake(
                api,
                medication_id=medication_id,
                date=date,
                time=time,
                tz=tz,
                dose_taken=dose_taken,
                skipped=skipped,
                slot_date=slot_date,
                slot_time=slot_time,
                comment=comment,
                force=force,
            ),
            "medications:write",
        )

    @server.tool(
        description="Переносит дату и время уже отмеченного приёма лекарства.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_medication_intake(
        ctx: Context,
        intake_id: Annotated[str, Field(description="Номер приёма из list_medication_intakes, 24 символа")],
        date: Annotated[str, Field(description="Новая дата ГГГГ-ММ-ДД")],
        time: Annotated[str, Field(description="Новое время ЧЧ:ММ")],
        tz: Annotated[str, Field(description="IANA-пояс")],
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_medication_intake(api, intake_id=intake_id, date=date, time=time, tz=tz),
            "medications:write",
        )

    @server.tool(
        description="Удаляет отметку приёма лекарства и возвращает списанный остаток.",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_medication_intake(
        ctx: Context,
        intake_id: Annotated[str, Field(description="Номер приёма, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.delete_medication_intake(api, intake_id=intake_id), "medications:write"
        )

    @server.tool(
        description="Пополняет остаток лекарства на купленное количество.",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def restock_medication(
        ctx: Context,
        medication_id: Annotated[str, Field(description="Номер курса лекарства, 24 символа")],
        amount: Annotated[float, Field(description="Сколько единиц добавить (> 0)")],
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.restock_medication(api, medication_id=medication_id, amount=amount),
            "medications:write",
        )

    # Medical card, records, profile, visit prep & shares --------------------------------------------------------------

    @server.tool(
        description=(
            "Медицинская карта питомца: профиль (аллергии, группа крови, клиники), вес, текущие и прошедшие курсы "
            "лекарств, прививки, записи и последние документы. Только чтение. Если карта не помещается в 30 000 "
            "символов, в ответе будет пометка «ответ обрезан» и список не поместившихся разделов."
        ),
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_medical_card(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        tz: Annotated[str | None, Field(description="IANA-пояс")] = None,
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.get_medical_card(api, pet_id=pet_id, tz=tz), "medical:read")

    @server.tool(
        description="Показывает просроченные прививки, обработки и неотмеченные приёмы лекарств питомца.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_medical_alerts(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        tz: Annotated[str | None, Field(description="IANA-пояс")] = None,
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.get_medical_alerts(api, pet_id=pet_id, tz=tz), "medical:read")

    @server.tool(
        description="Список медицинских записей питомца (прививки, обработки, визиты, операции) со статусами.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_medical_records(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        kind: Annotated[str | None, Field(description="vaccination, parasite, visit или procedure")] = None,
        tz: Annotated[str | None, Field(description="IANA-пояс")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.list_medical_records(api, pet_id=pet_id, kind=kind, tz=tz), "medical:read"
        )

    @server.tool(
        description="Справочник вакцин и того, от чего каждая из них защищает.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_vaccine_catalog(ctx: Context) -> CallToolResult:
        return await run_tool(ctx, tools.list_vaccine_catalog, "pets:read")

    @server.tool(
        description="Добавляет прививку (vaccination), обработку (parasite), визит (visit) или операцию (procedure).",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def add_medical_record(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        kind: Annotated[str, Field(description="vaccination, parasite, visit или procedure")],
        date: Annotated[str, Field(description="Дата ГГГГ-ММ-ДД")],
        title: Annotated[str, Field(description="Название вакцины, препарата, повода или процедуры")],
        next_due: Annotated[str | None, Field(description="Дата повтора ГГГГ-ММ-ДД")] = None,
        clinic: Annotated[str | None, Field(description="Клиника")] = None,
        vet: Annotated[str | None, Field(description="Врач")] = None,
        note: Annotated[str | None, Field(description="Заметка")] = None,
        batch: Annotated[str | None, Field(description="Серия препарата или вакцины")] = None,
        target: Annotated[str | None, Field(description="От каких паразитов (для parasite)")] = None,
        protects: Annotated[str | None, Field(description="От чего защищает (для vaccination)")] = None,
        complaint: Annotated[str | None, Field(description="Жалоба (для visit)")] = None,
        diagnosis: Annotated[str | None, Field(description="Диагноз")] = None,
        recommendations: Annotated[str | None, Field(description="Рекомендации врача")] = None,
        document_ids: Annotated[list[str] | None, Field(description="ID прикреплённых документов")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.add_medical_record(
                api,
                pet_id=pet_id,
                kind=kind,
                date=date,
                title=title,
                next_due=next_due,
                clinic=clinic,
                vet=vet,
                note=note,
                batch=batch,
                target=target,
                protects=protects,
                complaint=complaint,
                diagnosis=diagnosis,
                recommendations=recommendations,
                document_ids=document_ids,
            ),
            "medical:write",
        )

    @server.tool(
        description="Полностью заменяет поля существующей медицинской записи (вид и питомец не меняются).",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_medical_record(
        ctx: Context,
        record_id: Annotated[str, Field(description="Номер медзаписи из list_medical_records, 24 символа")],
        date: Annotated[str, Field(description="Дата ГГГГ-ММ-ДД")],
        title: Annotated[str, Field(description="Название")],
        next_due: Annotated[str | None, Field(description="Дата повтора ГГГГ-ММ-ДД")] = None,
        clinic: Annotated[str | None, Field(description="Клиника")] = None,
        vet: Annotated[str | None, Field(description="Врач")] = None,
        note: Annotated[str | None, Field(description="Заметка")] = None,
        batch: Annotated[str | None, Field(description="Серия")] = None,
        target: Annotated[str | None, Field(description="Цель обработки")] = None,
        protects: Annotated[str | None, Field(description="От чего защищает")] = None,
        complaint: Annotated[str | None, Field(description="Жалоба")] = None,
        diagnosis: Annotated[str | None, Field(description="Диагноз")] = None,
        recommendations: Annotated[str | None, Field(description="Рекомендации")] = None,
        document_ids: Annotated[list[str] | None, Field(description="ID документов")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_medical_record(
                api,
                record_id=record_id,
                date=date,
                title=title,
                next_due=next_due,
                clinic=clinic,
                vet=vet,
                note=note,
                batch=batch,
                target=target,
                protects=protects,
                complaint=complaint,
                diagnosis=diagnosis,
                recommendations=recommendations,
                document_ids=document_ids,
            ),
            "medical:write",
        )

    @server.tool(
        description="Удаляет медицинскую запись (попросите подтверждение у пользователя).",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_medical_record(
        ctx: Context,
        record_id: Annotated[str, Field(description="Номер медзаписи, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.delete_medical_record(api, record_id=record_id), "medical:write")

    @server.tool(
        description=(
            "Полностью заменяет медицинский профиль питомца (PUT): аллергии, хронические состояния, чип, группа крови, "
            "клиники и питание. Сначала вызовите get_medical_card и передайте все поля, которые нужно сохранить."
        ),
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_medical_profile(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        chip_number: Annotated[str | None, Field(description="Номер чипа")] = None,
        blood_type: Annotated[str | None, Field(description="Группа крови")] = None,
        allergies: Annotated[list[dict[str, Any]] | None, Field(description="Список {'substance', 'reaction'}")] = None,
        allergies_none_known: Annotated[bool | None, Field(description="true, если аллергий нет")] = None,
        conditions: Annotated[
            list[dict[str, Any]] | None, Field(description="Список {'name', 'since_year', 'note'}")
        ] = None,
        diet: Annotated[str | None, Field(description="Питание")] = None,
        living: Annotated[str | None, Field(description="Условия жизни")] = None,
        reproduction: Annotated[str | None, Field(description="Репродуктивный статус")] = None,
        clinics: Annotated[list[dict[str, Any]] | None, Field(description="Список клиник и врачей")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_medical_profile(
                api,
                pet_id=pet_id,
                chip_number=chip_number,
                blood_type=blood_type,
                allergies=allergies,
                allergies_none_known=allergies_none_known,
                conditions=conditions,
                diet=diet,
                living=living,
                reproduction=reproduction,
                clinics=clinics,
            ),
            "medical:write",
        )

    @server.tool(
        description="Обновляет заметку «К приёму»: жалоба и отметки по самочувствию перед визитом к врачу.",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_visit_prep(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        complaint: Annotated[str | None, Field(description="Что беспокоит")] = None,
        checks: Annotated[dict[str, str] | None, Field(description="Признаки (аппетит, стул, рвота и т. д.)")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_visit_prep(api, pet_id=pet_id, complaint=complaint, checks=checks),
            "medical:write",
        )

    @server.tool(
        description="Список активных ссылок на медкарту, созданных для врачей.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_medical_shares(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.list_medical_shares(api, pet_id=pet_id), "medical:read")

    @server.tool(
        description="Создаёт временную ссылку на медкарту для врача (только чтение) на 1, 7 или 30 дней.",
        annotations=WRITE_OP,
        structured_output=False,
    )
    async def create_medical_share(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        days: Annotated[int, Field(description="Срок действия: 1, 7 или 30 дней")] = 7,
        include_documents: Annotated[
            bool, Field(description="Открыть врачу файлы анализов и заключений (по умолчанию выключено)")
        ] = False,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.create_medical_share(api, pet_id=pet_id, days=days, include_documents=include_documents),
            "medical:write",
        )

    @server.tool(
        description="Немедленно отзывает ссылку на медкарту, выданную врачу.",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def revoke_medical_share(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        share_id: Annotated[str, Field(description="Номер ссылки из list_medical_shares, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(
            ctx, lambda api: tools.revoke_medical_share(api, pet_id=pet_id, share_id=share_id), "medical:write"
        )

    # Documents --------------------------------------------------------------------------------------------------------

    @server.tool(
        description="Список документов питомца с фильтром по категории и постраничным чтением.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def list_documents(
        ctx: Context,
        pet_id: Annotated[str, Field(description="Номер питомца из list_pets, 24 символа")],
        category: Annotated[str | None, Field(description="Категория, например vaccination или lab_result")] = None,
        page: Annotated[int, Field(description="Номер страницы, от 1")] = 1,
        limit: Annotated[int, Field(description="Документов на странице, от 1 до 100")] = tools.HISTORY_LIMIT_DEFAULT,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.list_documents(api, pet_id=pet_id, category=category, page=page, limit=limit),
            "documents:read",
        )

    @server.tool(
        description="Метаданные одного документа и ссылка на его скачивание.",
        annotations=READ_ONLY,
        structured_output=False,
    )
    async def get_document(
        ctx: Context,
        document_id: Annotated[str, Field(description="Номер документа из list_documents, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.get_document(api, document_id=document_id), "documents:read")

    @server.tool(
        description="Обновляет название, категорию, заметку, дату документа или срок действия (пустая строка сбрасывает дату).",
        annotations=IDEMPOTENT_WRITE,
        structured_output=False,
    )
    async def update_document(
        ctx: Context,
        document_id: Annotated[str, Field(description="Номер документа, 24 символа")],
        title: Annotated[str | None, Field(description="Название")] = None,
        category: Annotated[str | None, Field(description="Категория")] = None,
        note: Annotated[str | None, Field(description="Заметка")] = None,
        document_date: Annotated[
            str | None, Field(description="Дата документа или анализа ГГГГ-ММ-ДД или пустая строка")
        ] = None,
        expires_at: Annotated[str | None, Field(description="Дата окончания ГГГГ-ММ-ДД или пустая строка")] = None,
    ) -> CallToolResult:
        return await run_tool(
            ctx,
            lambda api: tools.update_document(
                api,
                document_id=document_id,
                title=title,
                category=category,
                note=note,
                document_date=document_date,
                expires_at=expires_at,
            ),
            "documents:write",
        )

    @server.tool(
        description="Удаляет документ и его файл из хранилища (попросите подтверждение у пользователя).",
        annotations=DESTRUCTIVE,
        structured_output=False,
    )
    async def delete_document(
        ctx: Context,
        document_id: Annotated[str, Field(description="Номер документа, 24 символа")],
    ) -> CallToolResult:
        return await run_tool(ctx, lambda api: tools.delete_document(api, document_id=document_id), "documents:write")

    return server
