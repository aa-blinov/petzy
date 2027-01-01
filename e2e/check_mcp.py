"""The MCP server on the live stand: OAuth 2.1 + personal token auth, and ALL 44 MCP tools end-to-end.

Exercises:
1. Assistants settings page UI (MCP URL, copy button, 44px guide link, two-step revoke/remove).
2. Full OAuth 2.1 Authorization Code + PKCE S256 flow via the real ``mcp.client.auth.OAuthClientProvider``:
   discovery (RFC 9728 / RFC 8414) -> DCR (RFC 7591) -> Playwright /oauth/authorize consent -> token exchange
   -> ``tools/list`` (44 tools) -> token revoke -> automatic refresh_token rotation -> grant revoke/remove on UI.
3. All 44 MCP tools/methods on real data (pets, family access all 5 actions with a second temp user, custom event types,
   events, history, health stats, medications, intakes, restock, medical records, medical profile, visit prep, vet
   shares, medical card, alerts, vaccine catalog, documents with real PNG upload, delete_pet confirm=false/true).
4. Personal access token (``ptz_...``) checks: 401 token_missing with WWW-Authenticate resource_metadata, unknown PAT,
   narrow scope refusal naming checkbox label, revoked PAT.

All throwaway pets, records, tokens, OAuth grants, and the second user are cleaned up at the end.
No secret token is ever printed.
"""

import asyncio
import base64
import json
import secrets
import time
from contextlib import asynccontextmanager
from urllib.parse import parse_qs, urlparse

import httpx2
from common import BASE, api, async_playwright, check, login, new_page, summary
from mcp import ClientSession
from mcp.client.auth import OAuthClientProvider
from mcp.client.streamable_http import streamable_http_client
from mcp.shared.auth import AuthorizationCodeResult, OAuthClientInformationFull, OAuthClientMetadata, OAuthToken
from pydantic import AnyUrl

MCP_URL = BASE + "/mcp"
GUIDE = "https://github.com/aa-blinov/petzy/blob/master/mcp/README.md"
ALL_SCOPES = [
    "pets:read",
    "pets:write",
    "history:read",
    "events:write",
    "medications:read",
    "medications:write",
    "medical:read",
    "medical:write",
    "documents:read",
    "documents:write",
]
EXPECTED_TOOLS = {
    "list_pets",
    "get_pet",
    "create_pet",
    "update_pet",
    "delete_pet",
    "update_pet_form_defaults",
    "update_pet_look",
    "list_pet_invites",
    "manage_pet_access",
    "list_event_types",
    "create_event_type",
    "update_event_type",
    "delete_event_type",
    "get_history",
    "get_health_stats",
    "add_event",
    "update_event",
    "delete_event",
    "list_medications",
    "get_upcoming_doses",
    "list_medication_intakes",
    "create_medication",
    "update_medication",
    "delete_medication",
    "log_medication_intake",
    "update_medication_intake",
    "delete_medication_intake",
    "restock_medication",
    "get_medical_card",
    "get_medical_alerts",
    "list_medical_records",
    "list_vaccine_catalog",
    "add_medical_record",
    "update_medical_record",
    "delete_medical_record",
    "update_medical_profile",
    "update_visit_prep",
    "list_medical_shares",
    "create_medical_share",
    "revoke_medical_share",
    "list_documents",
    "get_document",
    "update_document",
    "delete_document",
}
NOT_FOUND = "Доступ не найден"
JSON_HEADERS = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
LIST_TOOLS = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


class _MemoryTokenStorage:
    def __init__(self):
        self.tokens: OAuthToken | None = None
        self.client_info: OAuthClientInformationFull | None = None

    async def get_tokens(self) -> OAuthToken | None:
        return self.tokens

    async def set_tokens(self, tokens: OAuthToken) -> None:
        self.tokens = tokens

    async def get_client_info(self) -> OAuthClientInformationFull | None:
        return self.client_info

    async def set_client_info(self, client_info: OAuthClientInformationFull) -> None:
        self.client_info = client_info


@asynccontextmanager
async def mcp_session(token):
    async with httpx2.AsyncClient(
        headers={"Authorization": f"Bearer {token}"}, timeout=httpx2.Timeout(30.0, read=120.0)
    ) as http:
        async with streamable_http_client(MCP_URL, http_client=http) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                yield session


@asynccontextmanager
async def mcp_oauth_session(auth_provider):
    async with httpx2.AsyncClient(auth=auth_provider, timeout=httpx2.Timeout(30.0, read=120.0)) as http:
        async with streamable_http_client(MCP_URL, http_client=http) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                yield session


async def call(session, name, arguments=None):
    result = await session.call_tool(name, arguments or {})
    return result.is_error, result.content[0].text


async def call_json(session, name, arguments=None):
    is_error, text = await call(session, name, arguments)
    if is_error:
        raise AssertionError(f"{name} failed: {text[:240]}")
    return json.loads(text)


def _code(response):
    try:
        body = response.json()
    except Exception:
        return None
    return body.get("code") if isinstance(body, dict) else None


async def attempt(name, step, token=None):
    try:
        return await step
    except Exception as exc:
        cause = exc
        while getattr(cause, "exceptions", None):
            cause = cause.exceptions[0]
        message = f"{type(cause).__name__}: {cause}"
        if token:
            message = message.replace(token, "[скрыто]")
        check(name, False, message[:260])
        return None


async def discard_token(pg, token_id):
    answer = await api(pg, "DELETE", f"/me/tokens/{token_id}")
    if (answer["json"] or {}).get("deleted") is False:
        answer = await api(pg, "DELETE", f"/me/tokens/{token_id}")
    check(
        "the throwaway token is deleted for good", (answer["json"] or {}).get("deleted") is True, str(answer["status"])
    )


async def address_on_the_page(pg):
    await pg.goto(BASE + "/settings/assistants")
    shown = (await pg.locator(".assist__address-url").inner_text()).strip()
    check("the assistants page shows the address of the MCP server", shown == MCP_URL, shown)
    await pg.get_by_role("button", name="Скопировать адрес").click()
    copied = await pg.evaluate("() => navigator.clipboard.readText()")
    check("the copy button puts the address on the clipboard", copied == MCP_URL, copied[:80])
    guide = pg.get_by_role("link", name="Как подключить")
    href, target = await guide.get_attribute("href"), await guide.get_attribute("target")
    check("the guide link opens the README in a new tab", href == GUIDE and target == "_blank", f"{href}")
    box = await guide.bounding_box()
    check(
        "the guide link is at least 44px tall to press", bool(box) and box["height"] >= 44, str(box and box["height"])
    )


async def without_a_token():
    async with httpx2.AsyncClient(timeout=30) as http:
        response = await http.post(MCP_URL, json=LIST_TOOLS, headers=JSON_HEADERS)
    www = response.headers.get("www-authenticate", "")
    check(
        "without an Authorization header: 401 token_missing with RFC 9728 WWW-Authenticate",
        response.status_code == 401 and _code(response) == "token_missing" and "resource_metadata=" in www,
        f"status={response.status_code} code={_code(response)} www={www[:80]}",
    )


async def unknown_token():
    token = "ptz_" + secrets.token_urlsafe(32)
    async with mcp_session(token) as session:
        is_error, text = await call(session, "list_pets")
    check("an unknown PAT: the tool answers «Доступ не найден»", is_error and NOT_FOUND in text)


async def revoked_token(token):
    async with mcp_session(token) as session:
        is_error, text = await call(session, "list_pets")
    check("after revoking, the same PAT gets «Доступ не найден»", is_error and NOT_FOUND in text)


async def narrow_token_refused(pg, pet_id):
    minted = await api(
        pg, "POST", "/me/tokens", {"name": "Проверка галочек", "scopes": ["pets:read"], "expires_in_days": 1}
    )
    issued = minted["json"] or {}
    token, token_id = issued.get("token"), issued.get("id")
    try:
        async with mcp_session(token) as session:
            is_error, text = await call(
                session,
                "add_event",
                {
                    "pet_id": pet_id,
                    "type": "weight",
                    "date": "2026-10-01",
                    "time": "09:30",
                    "fields": {"weight": 4.2},
                    "tz": "Asia/Almaty",
                },
            )
        check(
            "a narrow PAT without events:write is refused with the exact checkbox label",
            is_error and "«Управлять записями в ленте»" in text,
            text[:120],
        )
    finally:
        if token_id:
            await discard_token(pg, token_id)


async def revoked_token_leaves_the_list(pg):
    minted = await api(
        pg, "POST", "/me/tokens", {"name": "Проверка уборки", "scopes": ["pets:read"], "expires_in_days": 1}
    )
    token_id = (minted["json"] or {}).get("id")
    try:
        await api(pg, "DELETE", f"/me/tokens/{token_id}")
        await pg.goto(BASE + "/settings/assistants")
        item = pg.locator(".assist__item", has_text="Проверка уборки")
        await item.get_by_role("button", name="Убрать").click()
        await pg.locator("md-dialog[open]").get_by_role("button", name="Убрать").click()
        await item.wait_for(state="detached", timeout=10000)
        listed = await api(pg, "GET", "/me/tokens")
        gone = all(t.get("id") != token_id for t in (listed["json"] or {}).get("tokens", []))
        check("a revoked token leaves the list, and the server forgets its record", gone)
    finally:
        if token_id:
            await api(pg, "DELETE", f"/me/tokens/{token_id}")


async def _purge_e2e_oauth_grants(pg, client_name):
    grants_resp = await api(pg, "GET", "/me/oauth/grants")
    for grant in (grants_resp["json"] or {}).get("grants", []):
        if grant.get("client_name") == client_name:
            gid = grant["id"]
            if grant.get("revoked_at") is None:
                await api(pg, "DELETE", f"/me/oauth/grants/{gid}")
            await api(pg, "DELETE", f"/me/oauth/grants/{gid}")


async def run_oauth_flow(pg, browser):
    """Real mcp.client.auth.OAuthClientProvider flow through Playwright /oauth/authorize."""
    storage = _MemoryTokenStorage()
    redirect_uri = "http://127.0.0.1:43219/oauth/callback"
    callback_box: list[AuthorizationCodeResult] = []
    client_name = "E2E OAuth Assistant"
    await _purge_e2e_oauth_grants(pg, client_name)

    try:

        async def redirect_handler(url: str) -> None:
            # Intercept the redirect back to the loopback callback URI (no local listener needed).
            captured: list[str] = []

            async def intercept(route):
                captured.append(route.request.url)
                await route.fulfill(status=200, content_type="text/html", body="<html><body>OK</body></html>")

            await pg.route(f"{redirect_uri}*", intercept)
            try:
                await pg.goto(url, wait_until="domcontentloaded")
                await pg.get_by_text(client_name).wait_for(timeout=15_000)
                await pg.get_by_role("button", name="Выбрать все").click()
                await pg.get_by_role("button", name="Разрешить доступ").click()
                for _ in range(100):
                    if captured:
                        break
                    await pg.wait_for_timeout(100)
                if not captured:
                    raise RuntimeError("OAuth consent did not redirect back to callback URI")
                qs = parse_qs(urlparse(captured[0]).query)
                callback_box.append(
                    AuthorizationCodeResult(
                        code=qs["code"][0],
                        state=qs["state"][0] if "state" in qs else None,
                        iss=qs["iss"][0] if "iss" in qs else None,
                    )
                )
            finally:
                await pg.unroute(f"{redirect_uri}*")

        async def callback_handler() -> AuthorizationCodeResult:
            if not callback_box:
                raise RuntimeError("No OAuth callback result captured")
            return callback_box.pop(0)

        provider = OAuthClientProvider(
            server_url=MCP_URL,
            client_metadata=OAuthClientMetadata(
                client_name=client_name,
                redirect_uris=[AnyUrl(redirect_uri)],
                grant_types=["authorization_code", "refresh_token"],
                response_types=["code"],
                token_endpoint_auth_method="none",
                scope=" ".join(ALL_SCOPES + ["offline_access"]),
            ),
            storage=storage,
            redirect_handler=redirect_handler,
            callback_handler=callback_handler,
        )

        async with mcp_oauth_session(provider) as session:
            listed = await session.list_tools()
            names = {t.name for t in listed.tools}
            check(
                "OAuth 2.1 flow discovers, registers, consents, exchanges PKCE, and lists all 44 tools",
                names == EXPECTED_TOOLS
                and storage.tokens is not None
                and storage.tokens.access_token.startswith("ptz_oa_"),
                f"tools={len(names)}",
            )
            pets = await call_json(session, "list_pets")
            check("OAuth 2.1 access token calls list_pets successfully", isinstance(pets.get("pets"), list))

        # Trigger automatic OAuthClientProvider refresh_token rotation via client-side expiry
        old_access = storage.tokens.access_token if storage.tokens else ""
        old_refresh = storage.tokens.refresh_token if storage.tokens else ""
        provider.context.token_expiry_time = time.time() - 10
        async with mcp_oauth_session(provider) as session:
            pets_refreshed = await call_json(session, "list_pets")
            check(
                "OAuthClientProvider automatically refreshes and rotates tokens on expiry",
                isinstance(pets_refreshed.get("pets"), list)
                and storage.tokens is not None
                and storage.tokens.access_token != old_access
                and storage.tokens.refresh_token != old_refresh,
            )

        # Revoke the rotated access token via RFC 7009 and verify direct HTTP 401 with RFC 9728 header
        revoked_access = storage.tokens.access_token if storage.tokens else ""
        async with httpx2.AsyncClient(timeout=20) as http:
            rev = await http.post(
                BASE + "/api/oauth/revoke",
                data={"token": revoked_access, "client_id": storage.client_info.client_id},
            )
            check("RFC 7009 revokes the OAuth access token", rev.status_code == 200, str(rev.status_code))
            probe = await http.post(
                MCP_URL,
                json=LIST_TOOLS,
                headers={**JSON_HEADERS, "Authorization": f"Bearer {revoked_access}"},
            )
            www = probe.headers.get("www-authenticate", "")
            check(
                "revoked OAuth access token answers HTTP 401 token_invalid with RFC 9728 header",
                probe.status_code == 401 and _code(probe) == "token_invalid" and "resource_metadata=" in www,
                f"status={probe.status_code} code={_code(probe)}",
            )

        # Verify the single grant appears in /settings/assistants UI, then revoke & remove it
        await pg.goto(BASE + "/settings/assistants")
        grant_item = pg.locator(".assist__item", has_text=client_name)
        await grant_item.wait_for(timeout=10_000)
        await grant_item.get_by_role("button", name="Отозвать").click()
        await pg.locator("md-dialog[open]").get_by_role("button", name="Отозвать").click()
        await grant_item.get_by_role("button", name="Убрать").wait_for(timeout=10_000)
        await grant_item.get_by_role("button", name="Убрать").click()
        await pg.locator("md-dialog[open]").get_by_role("button", name="Убрать").click()
        await grant_item.wait_for(state="detached", timeout=10_000)
        grants_resp = await api(pg, "GET", "/me/oauth/grants")
        gone = all(g.get("client_name") != client_name for g in (grants_resp["json"] or {}).get("grants", []))
        check("OAuth grant appears in settings, revokes, and deletes cleanly", gone)
    finally:
        await _purge_e2e_oauth_grants(pg, client_name)


async def exercise_all_44_tools(pg, browser, token):
    """Calls every single one of the 44 MCP tools on the live stand and verifies each response."""
    exercised: set[str] = set()
    pet_id = None
    custom_type_key = None
    fam_username = f"mcpfam{secrets.token_hex(4)}"
    fam_password = f"FamPass!{secrets.token_hex(4)}"
    fam_ctx = None
    fam_token_id = None
    fam_token = None

    async def mark(session, name, args=None):
        result = await call_json(session, name, args)
        exercised.add(name)
        check(f"tool {name}", True)
        return result

    try:
        # Register a temporary second user for full manage_pet_access coverage
        fam_ctx = await browser.new_context()
        fam_pg = await fam_ctx.new_page()
        reg_resp = await fam_ctx.request.post(
            BASE + "/api/auth/register",
            headers={"Origin": BASE},
            data={
                "username": fam_username,
                "full_name": "Семья MCP",
                "email": f"{fam_username}@example.test",
                "password": fam_password,
                "privacy_consent": True,
            },
        )
        check("temp second user registered for access tools", reg_resp.ok, str(reg_resp.status))
        fam_mint = await fam_ctx.request.post(
            BASE + "/api/me/tokens",
            data={"name": "Family MCP Check", "scopes": ["pets:read", "pets:write"], "expires_in_days": 1},
        )
        fam_issued = await fam_mint.json()
        fam_token, fam_token_id = fam_issued["token"], fam_issued["id"]

        async with mcp_session(token) as session:
            # 1-7: Pets CRUD & look/defaults
            created = await mark(
                session,
                "create_pet",
                {
                    "name": "Тест-М",
                    "species": "dog",
                    "breed": "Корги",
                    "birth_date": "2023-05-10",
                    "gender": "male",
                    "is_neutered": True,
                    "tz": "Asia/Almaty",
                    "health_notes": "Проверка MCP",
                },
            )
            pet_id = created["pet"]["_id"]

            pets = await mark(session, "list_pets")
            assert any(p["id"] == pet_id for p in pets["pets"])

            got_pet = await mark(session, "get_pet", {"pet_id": pet_id})
            assert got_pet["pet"]["name"] == "Тест-М"

            await mark(session, "update_pet", {"pet_id": pet_id, "breed": "Вельш-корги"})
            await mark(
                session,
                "update_pet_form_defaults",
                {"pet_id": pet_id, "form_defaults": {"weight": {"weight": "10.5"}}},
            )
            await mark(
                session,
                "update_pet_look",
                {"pet_id": pet_id, "tagline": "Друг агента"},
            )

            # 8-9: Family access (all 5 actions)
            await mark(session, "manage_pet_access", {"pet_id": pet_id, "action": "invite", "username": fam_username})
            async with mcp_session(fam_token) as fam_session:
                invites = await mark(fam_session, "list_pet_invites")
                assert any(i.get("pet_id") == pet_id for i in invites["invites"]), invites
                await call_json(fam_session, "manage_pet_access", {"pet_id": pet_id, "action": "decline_invite"})
            await call_json(
                session, "manage_pet_access", {"pet_id": pet_id, "action": "invite", "username": fam_username}
            )
            async with mcp_session(fam_token) as fam_session:
                await call_json(fam_session, "manage_pet_access", {"pet_id": pet_id, "action": "accept_invite"})
                await call_json(fam_session, "manage_pet_access", {"pet_id": pet_id, "action": "leave"})
            await call_json(
                session, "manage_pet_access", {"pet_id": pet_id, "action": "invite", "username": fam_username}
            )
            await call_json(
                session, "manage_pet_access", {"pet_id": pet_id, "action": "remove", "username": fam_username}
            )
            check("manage_pet_access all 5 actions passed", True)

            # 10-13: Event types CRUD
            types = await mark(session, "list_event_types")
            assert any(t["key"] == "weight" for t in types["event_types"])

            made_type = await mark(
                session,
                "create_event_type",
                {
                    "label": f"Тест MCP {secrets.token_hex(2)}",
                    "icon": "paw",
                    "color": "purple",
                    "fields": [{"name": "score", "label": "Балл", "type": "number", "required": True}],
                },
            )
            custom_type_key = (made_type.get("event_type") or made_type).get("key")
            await mark(
                session,
                "update_event_type",
                {"key": custom_type_key, "label": f"Тест MCP upd {secrets.token_hex(2)}"},
            )

            # 14-18: Events, history, stats
            ev = await mark(
                session,
                "add_event",
                {
                    "pet_id": pet_id,
                    "type": "weight",
                    "date": "2026-10-01",
                    "time": "09:30",
                    "fields": {"weight": 11.2},
                    "tz": "Asia/Almaty",
                    "comment": "утром",
                },
            )
            event_id = ev["id"]
            await mark(
                session,
                "update_event",
                {"event_id": event_id, "fields": {"weight": 11.4}, "comment": "обновлено"},
            )
            hist = await mark(session, "get_history", {"pet_id": pet_id, "limit": 20, "type": "weight", "page": 1})
            assert any(i["id"] == event_id for i in hist["items"])
            await mark(session, "get_health_stats", {"pet_id": pet_id, "type": "weight", "days": 90})
            await mark(session, "delete_event", {"event_id": event_id})
            await mark(session, "delete_event_type", {"key": custom_type_key, "with_events": False})
            custom_type_key = None

            # 19-28: Medications & intakes & restock
            med = await mark(
                session,
                "create_medication",
                {
                    "pet_id": pet_id,
                    "name": "Апоквел тест",
                    "type": "tablet",
                    "schedule": {"days": [0, 1, 2, 3, 4, 5, 6], "times": ["08:00"]},
                    "default_dose": 1,
                    "dose_unit": "таблетка",
                    "inventory_enabled": True,
                    "inventory_total": 10,
                    "inventory_current": 10,
                    "inventory_warning_days": 3,
                    "started_on": "2026-10-01",
                },
            )
            med_id = (med.get("medication") or med).get("_id") or med.get("id")
            meds = await mark(
                session, "list_medications", {"pet_id": pet_id, "client_date": "2026-10-02", "tz": "Asia/Almaty"}
            )
            assert any(m.get("_id") == med_id for m in meds.get("medications", []))
            await mark(
                session,
                "get_upcoming_doses",
                {"pet_id": pet_id, "client_datetime": "2026-10-02T07:30:00+05:00", "tz": "Asia/Almaty"},
            )
            await mark(session, "update_medication", {"medication_id": med_id, "comment": "после еды"})
            intake = await mark(
                session,
                "log_medication_intake",
                {
                    "medication_id": med_id,
                    "date": "2026-10-02",
                    "time": "08:05",
                    "tz": "Asia/Almaty",
                    "dose_taken": 1,
                    "comment": "выдано",
                },
            )
            intake_id = intake.get("id") or (intake.get("intake") or {}).get("_id")
            intakes = await mark(session, "list_medication_intakes", {"pet_id": pet_id, "page": 1, "limit": 20})
            assert any(i.get("_id") == intake_id for i in intakes.get("intakes", []))
            await mark(
                session,
                "update_medication_intake",
                {"intake_id": intake_id, "date": "2026-10-02", "time": "08:15", "tz": "Asia/Almaty"},
            )
            await mark(session, "restock_medication", {"medication_id": med_id, "amount": 5})
            await mark(session, "delete_medication_intake", {"intake_id": intake_id})
            await mark(session, "delete_medication", {"medication_id": med_id})

            # 29-40: Medical card, alerts, records, vaccine catalog, profile, visit prep, vet shares
            await mark(session, "list_vaccine_catalog")
            mrec = await mark(
                session,
                "add_medical_record",
                {
                    "pet_id": pet_id,
                    "kind": "vaccination",
                    "date": "2026-09-01",
                    "title": "Nobivac Rabies",
                    "next_due": "2027-09-01",
                    "clinic": "ВетТест",
                },
            )
            mrec_id = (mrec.get("record") or mrec).get("_id") or mrec.get("id")
            mrecs = await mark(
                session, "list_medical_records", {"pet_id": pet_id, "kind": "vaccination", "tz": "Asia/Almaty"}
            )
            assert any(r.get("_id") == mrec_id for r in mrecs.get("records", []))
            await mark(
                session,
                "update_medical_record",
                {
                    "record_id": mrec_id,
                    "date": "2026-09-01",
                    "title": "Nobivac Rabies",
                    "next_due": "2027-09-01",
                    "note": "обновлено через MCP",
                },
            )
            await mark(
                session,
                "update_medical_profile",
                {
                    "pet_id": pet_id,
                    "allergies_none_known": True,
                    "blood_type": "DEA 1.1+",
                    "diet": "Сухой корм",
                },
            )
            await mark(session, "update_visit_prep", {"pet_id": pet_id, "complaint": "Плановый осмотр"})
            card = await mark(session, "get_medical_card", {"pet_id": pet_id, "tz": "Asia/Almaty"})
            assert isinstance(card.get("card"), dict)
            await mark(session, "get_medical_alerts", {"pet_id": pet_id, "tz": "Asia/Almaty"})
            share = await mark(session, "create_medical_share", {"pet_id": pet_id, "days": 1})
            share_id = share.get("id") or (share.get("share") or {}).get("id")
            shares = await mark(session, "list_medical_shares", {"pet_id": pet_id})
            assert any(s.get("id") == share_id for s in shares.get("shares", []))
            await mark(session, "revoke_medical_share", {"pet_id": pet_id, "share_id": share_id})
            await mark(session, "delete_medical_record", {"record_id": mrec_id})

            # 41-44: Documents (upload real 1x1 PNG first via API)
            upload_resp = await pg.context.request.post(
                BASE + "/api/documents",
                multipart={
                    "pet_id": pet_id,
                    "category": "lab_result",
                    "title": "Анализ MCP",
                    "tz": "Asia/Almaty",
                    "file": {"name": "check.png", "mimeType": "image/png", "buffer": PNG_1X1},
                },
            )
            upload_json = await upload_resp.json()
            doc_id = upload_json.get("id") or (upload_json.get("document") or {}).get("_id")
            check("temp PNG document uploaded for document tools", bool(doc_id), str(upload_resp.status))
            docs = await mark(
                session, "list_documents", {"pet_id": pet_id, "category": "lab_result", "page": 1, "limit": 20}
            )
            assert any(d.get("_id") == doc_id for d in docs.get("documents", []))
            got_doc = await mark(session, "get_document", {"document_id": doc_id})
            assert got_doc["document"]["title"] == "Анализ MCP"
            await mark(
                session, "update_document", {"document_id": doc_id, "title": "Анализ MCP обновлён", "note": "ок"}
            )
            await mark(session, "delete_document", {"document_id": doc_id})

            # Safe delete_pet preview + confirm
            preview = await mark(session, "delete_pet", {"pet_id": pet_id, "confirm": False})
            assert preview["confirmed"] is False
            done = await call_json(session, "delete_pet", {"pet_id": pet_id, "confirm": True})
            assert done["confirmed"] is True
            pet_id = None

            check(
                f"ALL 44 MCP tools exercised on live stand ({len(exercised)}/44)",
                exercised == EXPECTED_TOOLS,
                f"missing={sorted(EXPECTED_TOOLS - exercised)}",
            )
    finally:
        if custom_type_key:
            await api(pg, "DELETE", f"/event-types/{custom_type_key}?with_events=true")
        if pet_id:
            await api(pg, "DELETE", f"/pets/{pet_id}")
        if fam_ctx:
            try:
                if fam_token_id:
                    await fam_ctx.request.delete(BASE + f"/api/me/tokens/{fam_token_id}")
                    await fam_ctx.request.delete(BASE + f"/api/me/tokens/{fam_token_id}")
                await fam_ctx.request.delete(BASE + "/api/me/account", data={"password": fam_password})
            finally:
                await fam_pg.close()
                await fam_ctx.close()


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        ctx, pg = await new_page(browser, sw=False)
        await ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
        await pg.context.request.post(BASE + "/api/dev/reset-limits")
        await login(pg)
        await attempt("the assistants page shows the address and the guide link", address_on_the_page(pg))
        await attempt("a revoked token leaves the assistants page list", revoked_token_leaves_the_list(pg))
        await attempt("without a token the request is refused with RFC 9728 header", without_a_token())
        await attempt("an unknown PAT is refused by the tool", unknown_token())
        await attempt("OAuth 2.1 full end-to-end flow", run_oauth_flow(pg, browser))

        token_id = token = temp_pet_id = None
        try:
            made = await api(pg, "POST", "/pets", {"name": "Тест-П", "species": "dog", "gender": "male"})
            temp_pet_id = ((made["json"] or {}).get("pet") or {}).get("_id")

            minted = await api(
                pg, "POST", "/me/tokens", {"name": "Проверка всех 44", "scopes": ALL_SCOPES, "expires_in_days": 1}
            )
            issued = minted["json"] or {}
            token, token_id = issued.get("token"), issued.get("id")
            check(
                "the owner makes a personal token with all 10 scopes",
                minted["status"] == 201 and str(token).startswith("ptz_") and issued.get("scopes") == ALL_SCOPES,
                str(minted["status"]),
            )
            if token:
                await attempt("all 44 MCP tools work end-to-end", exercise_all_44_tools(pg, browser, token), token)
            if temp_pet_id:
                await attempt("a narrow PAT is refused with exact label", narrow_token_refused(pg, temp_pet_id))
            if token_id:
                revoked = await api(pg, "DELETE", f"/me/tokens/{token_id}")
                check("the owner revokes the PAT", revoked["status"] == 200, str(revoked["status"]))
                if token:
                    await attempt("a revoked PAT is refused by the tool", revoked_token(token), token)
        finally:
            if token_id:
                await discard_token(pg, token_id)
            if temp_pet_id:
                await api(pg, "DELETE", f"/pets/{temp_pet_id}")

        # Verify demo pets stayed intact
        pets_left = ((await api(pg, "GET", "/pets"))["json"] or {}).get("pets", [])
        names_left = [pet["name"] for pet in pets_left]
        check(
            "demo pets remain untouched",
            set(names_left) == {"Рекс", "Мурзик"} and len(names_left) == 2,
            str(names_left),
        )
        await browser.close()
    summary("MCP OAuth 2.1 + PAT + 44 tools on live stand")


asyncio.run(main())
