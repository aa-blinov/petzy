# MCP-сервер Petzy

Подключает ассистента (Claude Code, Claude Desktop, ChatGPT, Cursor и другие клиенты MCP) к дневнику Petzy для полного управления питомцами, записями, лекарствами, медкартой и документами.

## Способы авторизации

1. **OAuth 2.1 (рекомендуется для агентов и десктопных/веб-клиентов)**:
   - Адрес сервера: `https://petzy.blinov.monster/mcp`
   - Поддерживаются RFC 9728 (Protected Resource Metadata), RFC 8414 (Authorization Server Metadata), RFC 7591 (Dynamic Client Registration), PKCE S256 (обязательно), RFC 8707 (`resource`), RFC 9207 (`iss`), RFC 7009 (отзыв) и ротация `refresh_token`.
   - При подключении откроется экран согласия `/oauth/authorize` в Petzy, где можно выбрать нужные области доступа.
   - Управлять активными подключениями можно в Настройках → «Доступ для ассистентов» → «Подключённые ассистенты».

2. **Личный токен (`ptz_...`)**:
   - Откройте Настройки → «Доступ для ассистентов» → «Создать доступ».
   - Токен показывается один раз. Срок действия: 30, 90 или 365 дней. Не больше 10 действующих токенов на аккаунт. Лимит: 120 запросов в минуту на один токен.
   - Смена пароля и отключение аккаунта отзывают все личные токены и подключения OAuth.

## Области доступа (10 областей)

- `pets:read`: читать питомцев, приглашения, типы записей и справочник вакцин.
- `pets:write`: создавать, менять и удалять питомцев, оформление, умолчания форм, семейный доступ и свои типы записей.
- `history:read`: читать ленту, историю и статистику.
- `events:write`: добавлять, менять и удалять записи в ленте.
- `medications:read`: читать курсы лекарств, ближайшие приёмы и журнал приёмов.
- `medications:write`: создавать, менять и удалять курсы, отмечать/менять/удалять приёмы и пополнять остаток.
- `medical:read`: читать медкарту, оповещения, медзаписи и ссылки для врачей.
- `medical:write`: добавлять, менять и удалять медзаписи, обновлять медпрофиль, «К приёму» и ссылки для врачей.
- `documents:read`: читать список и метаданные документов, получать ссылку на скачивание.
- `documents:write`: редактировать и удалять документы.

## Подключение

### OAuth 2.1 (Claude Code, Claude Desktop, Cursor)

Просто укажите URL удалённого сервера `https://petzy.blinov.monster/mcp` и пройдите авторизацию в браузере:

```bash
claude mcp add --transport http petzy https://petzy.blinov.monster/mcp
```

### По личному токену (`Bearer ptz_...`)

```bash
claude mcp add --transport http petzy https://petzy.blinov.monster/mcp --header "Authorization: Bearer ВАШ_ТОКЕН"
```

### Локально через stdio (для разработки)

```bash
PETZY_TOKEN=ВАШ_ТОКЕН PETZY_API_URL=http://localhost:3001 python -m petzy_mcp --stdio
```

## Инструменты (44 инструмента)

- **Питомцы и доступ**: `list_pets`, `get_pet`, `create_pet`, `update_pet`, `delete_pet`, `update_pet_form_defaults`, `update_pet_look`, `list_pet_invites`, `manage_pet_access`.
- **Типы записей**: `list_event_types`, `create_event_type`, `update_event_type`, `delete_event_type`.
- **Лента, история и статистика**: `get_history`, `get_health_stats`, `add_event`, `update_event`, `delete_event`.
- **Лекарства и приёмы**: `list_medications`, `get_upcoming_doses`, `list_medication_intakes`, `create_medication`, `update_medication`, `delete_medication`, `log_medication_intake`, `update_medication_intake`, `delete_medication_intake`, `restock_medication`.
- **Медкарта, профиль, визит и ссылки**: `get_medical_card`, `get_medical_alerts`, `list_medical_records`, `list_vaccine_catalog`, `add_medical_record`, `update_medical_record`, `delete_medical_record`, `update_medical_profile`, `update_visit_prep`, `list_medical_shares`, `create_medical_share`, `revoke_medical_share`.
- **Документы**: `list_documents`, `get_document`, `update_document`, `delete_document`.

## Что уходит в модель

Всё, что инструмент прочитал, попадает в контекст ассистента и дальше к провайдеру модели. Для медкарты, документов и истории это медицинские данные. Давайте доступ только к тем областям, которые действительно нужны.

## Для разработчиков

- `mcp/petzy_mcp`: клиент к API, инструменты, HTTP-приложение и stdio-режим (контейнер не хранит секретов и не ходит в базу напрямую).
- `web/oauth.py`: сервер авторизации OAuth 2.1, метаданные discovery, регистрация клиентов, выпуск и ротация токенов, `/api/oauth/verify`, `/api/me/oauth/grants`.
- Сервис `mcp` в `docker-compose.yml`, маршруты `/mcp`, `/.well-known/oauth-*` и `/.well-known/openid-configuration` в `nginx/nginx.conf` и `nginx/local-storage.conf`.
- Тесты: `tests/mcp`, `tests/stateful/test_oauth.py`, проверка на стенде: `e2e/check_mcp.py`.
