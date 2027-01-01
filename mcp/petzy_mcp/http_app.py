"""HTTP-приложение: /mcp (streamable HTTP) за проверкой OAuth 2.1 или личного доступа, и /healthz.

Сессий нет: каждый запрос к /mcp несёт свой заголовок Authorization, и сервер не помнит клиента между запросами.
Для OAuth 2.1 токенов (ptz_oa_...) сервер проверяет их через /api/oauth/verify и отвечает HTTP 401 с заголовком
WWW-Authenticate (RFC 9728), чтобы клиенты могли автоматически обновить токен по refresh_token.
"""

import re

import httpx
from mcp.server.transport_security import TransportSecuritySettings
from starlette.applications import Starlette
from starlette.datastructures import Headers
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .auth import TokenError, is_oauth_token, personal_token
from .client import AUTH_FAILED, REQUEST_TIMEOUT_SECONDS, UNREACHABLE
from .server import build_server

HEALTH_PATH = "/healthz"
_HOST_PATTERN = re.compile(r"^[A-Za-z0-9.\-\[\]]+(?::\d{1,5})?$")


async def healthz(_request: Request) -> JSONResponse:
    return JSONResponse({"status": "ok"})


def _request_origin(scope: Scope) -> str:
    headers = Headers(scope=scope)
    forwarded_proto = (headers.get("x-forwarded-proto") or "").split(",", 1)[0].strip().lower()
    scheme = forwarded_proto if forwarded_proto in ("http", "https") else str(scope.get("scheme") or "http")
    raw_host = (headers.get("x-forwarded-host") or "").split(",", 1)[0].strip() or (headers.get("host") or "").strip()
    if not raw_host or not _HOST_PATTERN.fullmatch(raw_host):
        return ""
    if scheme == "http" and raw_host.endswith(":80"):
        raw_host = raw_host[:-3]
    elif scheme == "https" and raw_host.endswith(":443"):
        raw_host = raw_host[:-4]
    return f"{scheme}://{raw_host}"


def _www_authenticate(origin: str, error: str = "invalid_token") -> str:
    if origin:
        return f'Bearer resource_metadata="{origin}/.well-known/oauth-protected-resource/mcp", error="{error}"'
    return f'Bearer error="{error}"'


class RequirePersonalToken:
    """Пускает к приложению только запросы с валидным OAuth 2.1 или личным токеном Petzy.

    /healthz и CORS preflight OPTIONS открыты.
    """

    def __init__(
        self,
        app: ASGIApp,
        api_url: str,
        api_transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.app = app
        self.api_url = api_url.rstrip("/")
        self.api_transport = api_transport

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"] != HEALTH_PATH and scope.get("method") != "OPTIONS":
            origin = _request_origin(scope)
            headers = Headers(scope=scope)
            try:
                token = personal_token(headers.get("authorization"))
            except TokenError as refused:
                response = JSONResponse(
                    {"success": False, "error": refused.message, "code": refused.code},
                    status_code=401,
                    headers={"WWW-Authenticate": _www_authenticate(origin), "Cache-Control": "no-store"},
                )
                await response(scope, receive, send)
                return

            if is_oauth_token(token):
                status, body = await self._verify_oauth(token, origin)
                if status != 200:
                    resp_headers = {"Cache-Control": "no-store"}
                    if status == 401:
                        resp_headers["WWW-Authenticate"] = _www_authenticate(origin)
                    response = JSONResponse(body, status_code=status, headers=resp_headers)
                    await response(scope, receive, send)
                    return

        await self.app(scope, receive, send)

    async def _verify_oauth(self, token: str, origin: str) -> tuple[int, dict[str, object]]:
        params = {"resource": f"{origin}/mcp"} if origin else None
        try:
            async with httpx.AsyncClient(
                base_url=self.api_url,
                headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
                timeout=REQUEST_TIMEOUT_SECONDS,
                follow_redirects=False,
                transport=self.api_transport,
            ) as client:
                response = await client.get("/api/oauth/verify", params=params)
        except httpx.RequestError:
            return 503, {"success": False, "error": UNREACHABLE, "code": "service_unavailable"}
        if response.status_code == 200:
            return 200, {}
        if response.status_code == 401:
            return 401, {"success": False, "error": AUTH_FAILED, "code": "token_invalid"}
        return 503, {"success": False, "error": UNREACHABLE, "code": "service_unavailable"}


def create_app(api_url: str, *, api_transport: httpx.AsyncBaseTransport | None = None) -> Starlette:
    server = build_server(api_url, api_transport=api_transport)
    app = server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        # SDK сам включает проверку заголовка Host, если сервер слушает localhost, и пускает только localhost:
        # за обратным прокси с публичным именем каждый запрос получил бы 421. Проверка выключена осознанно.
        # Страница, подменившая Host, токена не знает, а без токена сервер ничего не отдаёт.
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )
    app.add_route(HEALTH_PATH, healthz, methods=["GET"])
    app.add_middleware(RequirePersonalToken, api_url=api_url, api_transport=api_transport)
    # Outermost: CORS preflight OPTIONS answers before token verification, and browsers can read WWW-Authenticate.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept", "MCP-Protocol-Version", "Mcp-Session-Id"],
        expose_headers=["WWW-Authenticate", "Mcp-Session-Id"],
    )
    return app
