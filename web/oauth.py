"""OAuth 2.1 authorization server for MCP clients.

Implements:
- RFC 9728 Protected Resource Metadata (/.well-known/oauth-protected-resource[/mcp])
- RFC 8414 Authorization Server Metadata (/.well-known/oauth-authorization-server, /.well-known/openid-configuration)
- RFC 7591 Dynamic Client Registration (POST /api/oauth/register)
- Interactive consent API for the SPA (GET/POST /api/oauth/authorize)
- OAuth 2.1 Token Endpoint with mandatory PKCE S256 and rotating refresh tokens (POST /api/oauth/token)
- RFC 7009 Token Revocation (POST /api/oauth/revoke)
- Internal access token verification for the stateless MCP server (GET /api/oauth/verify)
- Connected assistant grant management for the user (GET/DELETE /api/me/oauth/grants)

All secrets (client_secret, authorization codes, access tokens, refresh tokens) are stored only as SHA-256 hashes.
"""

import base64
import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qsl, unquote_plus, urlencode, urlparse, urlunparse

from bson import ObjectId
from bson.errors import InvalidId
from flask import Blueprint, Response, jsonify, make_response, request
from flask_pydantic_spec import Response as SpecResponse

import web.app as app  # db, limiter, logger so test patches are visible
from web.app import api, limiter, logger
from web.configs import RATE_LIMIT_CONFIG
from web.db import open_refresh_successor, seal_refresh_successor
from web.errors import error_response
from web.helpers import utc_iso
from web.schemas import ErrorResponse, OAuthGrantList, PersonalTokenRevoked
from web.security import (
    OAUTH_ACCESS_TOKEN_PREFIX,
    OAUTH_CLIENT_ID_PREFIX,
    OAUTH_CLIENT_SECRET_PREFIX,
    OAUTH_CODE_PREFIX,
    OAUTH_REFRESH_TOKEN_PREFIX,
    OAUTH_SCOPES,
    PERSONAL_TOKEN_SCOPES,
    REFRESH_REUSE_GRACE_SECONDS,
    get_current_user,
    hash_personal_token,
    is_active_user,
    login_required,
)

oauth_bp = Blueprint("oauth", __name__)

MCP_GUIDE_URL = "https://github.com/aa-blinov/petzy/blob/master/mcp/README.md"
ACCESS_TOKEN_TTL_SECONDS = 3600
REFRESH_TOKEN_TTL_DAYS = 90
AUTH_CODE_TTL_SECONDS = 300
AUTH_CODE_PURGE_SECONDS = 900
REVOKED_RETENTION_DAYS = 7
MAX_ACTIVE_GRANTS = 20
MAX_REDIRECT_URIS = 10
MAX_CLIENT_NAME_LENGTH = 100

_HOST_PATTERN = re.compile(r"^[A-Za-z0-9.\-\[\]]+(?::\d{1,5})?$")
_CHALLENGE_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43,128}$")
_VERIFIER_PATTERN = re.compile(r"^[A-Za-z0-9\-._~]{43,128}$")
_CUSTOM_SCHEME_PATTERN = re.compile(r"^[a-z][a-z0-9+.-]*$")
_LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
_BLOCKED_SCHEMES = {"http", "javascript", "data", "vbscript", "file", "blob", "about"}
_ALLOWED_AUTH_METHODS = {"none", "client_secret_post", "client_secret_basic"}
_ALLOWED_GRANT_TYPES = {"authorization_code", "refresh_token"}


def _now() -> datetime:
    """UTC naive datetime matching what MongoDB returns."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _no_store(response: Response) -> Response:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


def _add_public_cors(response: Response) -> Response:
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = (
        "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id"
    )
    return response


def _preflight_response() -> Response:
    response = make_response("", 204)
    return _add_public_cors(response)


def _oauth_error(error: str, description: str, status: int = 400, *, cors: bool = True) -> Response:
    response = jsonify({"error": error, "error_description": description})
    response.status_code = status
    _no_store(response)
    if cors:
        _add_public_cors(response)
    if status == 401 and error == "invalid_client":
        response.headers["WWW-Authenticate"] = 'Basic realm="Petzy OAuth"'
    return response


def _public_origin() -> str:
    configured = os.getenv("OAUTH_ISSUER_URL", "").strip()
    if configured:
        return configured.rstrip("/")
    forwarded_proto = request.headers.get("X-Forwarded-Proto", "").split(",", 1)[0].strip().lower()
    proto = forwarded_proto if forwarded_proto in ("http", "https") else request.scheme
    raw_host = request.headers.get("X-Forwarded-Host", "").split(",", 1)[0].strip() or request.host.strip()
    host = raw_host if _HOST_PATTERN.fullmatch(raw_host) else request.host.strip()
    if proto == "http" and host.endswith(":80"):
        host = host[:-3]
    elif proto == "https" and host.endswith(":443"):
        host = host[:-4]
    return f"{proto}://{host}"


def _normalize_resource_url(url: str) -> str | None:
    parsed = urlparse(url.strip())
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc or parsed.fragment:
        return None
    scheme = parsed.scheme.lower()
    hostname = (parsed.hostname or "").lower()
    if not hostname:
        return None
    if ":" in hostname and not hostname.startswith("["):
        hostname = f"[{hostname}]"
    port = parsed.port
    default_port = 80 if scheme == "http" else 443
    netloc = hostname if port is None or port == default_port else f"{hostname}:{port}"
    path = parsed.path.rstrip("/")
    return urlunparse((scheme, netloc, path, "", parsed.query, ""))


def _validate_resource(resource: str | None, origin: str) -> tuple[str | None, str | None]:
    canonical = f"{origin}/mcp"
    if resource is None or not resource.strip():
        return canonical, None
    expected = _normalize_resource_url(canonical)
    actual = _normalize_resource_url(resource)
    if not actual or actual != expected:
        return None, "invalid_target"
    return canonical, None


def _is_valid_redirect_uri(uri: Any) -> bool:
    if not isinstance(uri, str) or not uri or len(uri) > 512 or "#" in uri:
        return False
    if any(ch.isspace() for ch in uri):
        return False
    try:
        parsed = urlparse(uri)
    except ValueError:
        return False
    scheme = parsed.scheme.lower()
    if not scheme:
        return False
    if scheme == "https":
        return bool(parsed.hostname)
    if scheme == "http":
        return (parsed.hostname or "").lower() in _LOOPBACK_HOSTS
    if scheme in _BLOCKED_SCHEMES:
        return False
    return _CUSTOM_SCHEME_PATTERN.fullmatch(scheme) is not None and "://" in uri


def _redirect_uri_matches(requested: str, registered_uris: list[str]) -> bool:
    if not _is_valid_redirect_uri(requested):
        return False
    if requested in registered_uris:
        return True
    req_parsed = urlparse(requested)
    if req_parsed.scheme.lower() != "http" or (req_parsed.hostname or "").lower() not in _LOOPBACK_HOSTS:
        return False
    req_host = (req_parsed.hostname or "").lower()
    for reg in registered_uris:
        reg_parsed = urlparse(reg)
        if (
            reg_parsed.scheme.lower() == "http"
            and (reg_parsed.hostname or "").lower() == req_host
            and reg_parsed.path == req_parsed.path
            and reg_parsed.query == req_parsed.query
        ):
            return True
    return False


def _redirect_with_params(redirect_uri: str, params: dict[str, str]) -> str:
    parsed = urlparse(redirect_uri)
    existing = parse_qsl(parsed.query, keep_blank_values=True)
    merged = existing + list(params.items())
    return urlunparse(parsed._replace(query=urlencode(merged)))


def _normalize_client_name(raw: Any) -> str:
    if not isinstance(raw, str):
        return "MCP-клиент"
    cleaned = " ".join(raw.split()).strip()
    if not cleaned:
        return "MCP-клиент"
    return cleaned[:MAX_CLIENT_NAME_LENGTH]


def _parse_scopes(raw: str | None, *, allow_empty_as_all: bool = True) -> tuple[list[str] | None, bool, str | None]:
    if raw is None or not raw.strip():
        if allow_empty_as_all:
            return list(PERSONAL_TOKEN_SCOPES), False, None
        return [], False, None
    tokens = [part for part in raw.split() if part]
    unknown = [token for token in tokens if token not in OAUTH_SCOPES]
    if unknown:
        return None, False, f"Неизвестная область доступа: {unknown[0]}"
    offline_access = "offline_access" in tokens
    seen = set(tokens)
    scopes = [scope for scope in PERSONAL_TOKEN_SCOPES if scope in seen]
    return scopes, offline_access, None


def _request_params() -> dict[str, Any]:
    if request.is_json:
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}
    return {key: value for key, value in request.form.items()}


def _verify_pkce(verifier: str, challenge: str) -> bool:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    computed = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return hmac.compare_digest(computed, challenge)


def _revoke_family(family: str, now: datetime) -> None:
    try:
        app.db["oauth_grants"].update_one({"_id": ObjectId(family), "revoked_at": None}, {"$set": {"revoked_at": now}})
    except (InvalidId, TypeError):
        pass
    app.db["oauth_tokens"].update_many({"family": family, "revoked_at": None}, {"$set": {"revoked_at": now}})
    app.db["oauth_refresh_tokens"].update_many({"family": family, "revoked_at": None}, {"$set": {"revoked_at": now}})


def _issue_access_token(
    *,
    client_id: str,
    username: str,
    family: str,
    scopes: list[str],
    resource: str,
    now: datetime,
) -> str:
    token = OAUTH_ACCESS_TOKEN_PREFIX + secrets.token_urlsafe(32)
    expires_at = now + timedelta(seconds=ACCESS_TOKEN_TTL_SECONDS)
    app.db["oauth_tokens"].insert_one(
        {
            "token_hash": hash_personal_token(token),
            "family": family,
            "client_id": client_id,
            "username": username,
            "scopes": list(scopes),
            "resource": resource,
            "created_at": now,
            "expires_at": expires_at,
            "purge_at": expires_at + timedelta(days=REVOKED_RETENTION_DAYS),
            "last_used_at": None,
            "revoked_at": None,
        }
    )
    return token


def _issue_refresh_token(
    *,
    client_id: str,
    username: str,
    family: str,
    scopes: list[str],
    resource: str,
    now: datetime,
) -> str:
    token = OAUTH_REFRESH_TOKEN_PREFIX + secrets.token_urlsafe(32)
    expires_at = now + timedelta(days=REFRESH_TOKEN_TTL_DAYS)
    app.db["oauth_refresh_tokens"].insert_one(
        {
            "token_hash": hash_personal_token(token),
            "family": family,
            "client_id": client_id,
            "username": username,
            "scopes": list(scopes),
            "resource": resource,
            "created_at": now,
            "expires_at": expires_at,
            "purge_at": expires_at + timedelta(days=REVOKED_RETENTION_DAYS),
            "rotated_at": None,
            "replaced_by": None,
            "revoked_at": None,
        }
    )
    return token


def _parse_basic_auth() -> tuple[str, str] | None:
    header = request.headers.get("Authorization", "")
    if header[:6].lower() != "basic ":
        return None
    raw = header[6:].strip()
    try:
        decoded = base64.b64decode(raw.encode("ascii"), validate=True).decode("utf-8")
    except Exception:
        return None
    if ":" not in decoded:
        return None
    client_id, client_secret = decoded.split(":", 1)
    return unquote_plus(client_id), unquote_plus(client_secret)


def _authenticate_oauth_client(params: dict[str, Any], *, required: bool = True):
    basic_header_present = request.headers.get("Authorization", "")[:6].lower() == "basic "
    basic_creds = _parse_basic_auth() if basic_header_present else None
    if basic_header_present and basic_creds is None:
        return None, _oauth_error("invalid_client", "Некорректный заголовок Authorization", 401)

    body_client_id = params.get("client_id")
    body_client_secret = params.get("client_secret")
    if body_client_id is not None and not isinstance(body_client_id, str):
        return None, _oauth_error("invalid_request", "Некорректный client_id", 400)
    if body_client_secret is not None and not isinstance(body_client_secret, str):
        return None, _oauth_error("invalid_request", "Некорректный client_secret", 400)

    if basic_creds is not None and body_client_secret:
        return None, _oauth_error("invalid_request", "Используйте один способ авторизации клиента", 400)

    if basic_creds is not None:
        client_id, client_secret = basic_creds
        if body_client_id and body_client_id != client_id:
            return None, _oauth_error("invalid_request", "client_id не совпадает с заголовком Authorization", 400)
        method_used = "client_secret_basic"
    elif body_client_secret is not None:
        client_id = body_client_id or ""
        client_secret = body_client_secret
        method_used = "client_secret_post"
    elif body_client_id:
        client_id = body_client_id
        client_secret = None
        method_used = "none"
    else:
        if not required:
            return None, None
        return None, _oauth_error("invalid_client", "Не указан client_id", 401)

    client = app.db["oauth_clients"].find_one({"client_id": client_id})
    if client is None:
        if not required and method_used == "none":
            return None, None
        return None, _oauth_error("invalid_client", "Клиент не найден", 401)

    registered_method = client.get("token_endpoint_auth_method") or "none"
    if registered_method == "none":
        if client_secret is not None:
            return None, _oauth_error("invalid_client", "Публичный клиент не должен передавать секрет", 401)
        return client, None

    if method_used != registered_method or not client_secret:
        return None, _oauth_error("invalid_client", "Неверный способ авторизации клиента", 401)
    expected_hash = client.get("client_secret_hash") or ""
    if not expected_hash or not hmac.compare_digest(hash_personal_token(client_secret), expected_hash):
        return None, _oauth_error("invalid_client", "Неверный секрет клиента", 401)
    return client, None


# Discovery metadata (RFC 9728 & RFC 8414) ---------------------------------------------------------------------------


@oauth_bp.route("/.well-known/oauth-protected-resource", methods=["GET", "OPTIONS"])
@oauth_bp.route("/.well-known/oauth-protected-resource/mcp", methods=["GET", "OPTIONS"])
def protected_resource_metadata():
    if request.method == "OPTIONS":
        return _preflight_response()
    origin = _public_origin()
    response = jsonify(
        {
            "resource": f"{origin}/mcp",
            "authorization_servers": [origin],
            "scopes_supported": list(OAUTH_SCOPES),
            "bearer_methods_supported": ["header"],
            "resource_name": "Petzy MCP",
            "resource_documentation": MCP_GUIDE_URL,
        }
    )
    response.headers["Cache-Control"] = "public, max-age=300"
    return _add_public_cors(response)


@oauth_bp.route("/.well-known/oauth-authorization-server", methods=["GET", "OPTIONS"])
@oauth_bp.route("/.well-known/openid-configuration", methods=["GET", "OPTIONS"])
def authorization_server_metadata():
    if request.method == "OPTIONS":
        return _preflight_response()
    origin = _public_origin()
    response = jsonify(
        {
            "issuer": origin,
            "authorization_endpoint": f"{origin}/oauth/authorize",
            "token_endpoint": f"{origin}/api/oauth/token",
            "registration_endpoint": f"{origin}/api/oauth/register",
            "revocation_endpoint": f"{origin}/api/oauth/revoke",
            "scopes_supported": list(OAUTH_SCOPES),
            "response_types_supported": ["code"],
            "response_modes_supported": ["query"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "token_endpoint_auth_methods_supported": ["none", "client_secret_post", "client_secret_basic"],
            "revocation_endpoint_auth_methods_supported": ["none", "client_secret_post", "client_secret_basic"],
            "code_challenge_methods_supported": ["S256"],
            "authorization_response_iss_parameter_supported": True,
            "service_documentation": MCP_GUIDE_URL,
        }
    )
    response.headers["Cache-Control"] = "public, max-age=300"
    return _add_public_cors(response)


# RFC 7591 Dynamic Client Registration ---------------------------------------------------------------------------------


@oauth_bp.route("/api/oauth/register", methods=["OPTIONS"])
def register_client_options():
    return _preflight_response()


@oauth_bp.route("/api/oauth/register", methods=["POST"])
@limiter.limit(lambda: RATE_LIMIT_CONFIG["oauth_register_limit"])
def register_client():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return _oauth_error("invalid_client_metadata", "Ожидается JSON-объект", 400)

    redirect_uris = body.get("redirect_uris")
    if (
        not isinstance(redirect_uris, list)
        or not (1 <= len(redirect_uris) <= MAX_REDIRECT_URIS)
        or not all(_is_valid_redirect_uri(uri) for uri in redirect_uris)
    ):
        return _oauth_error("invalid_redirect_uri", "Укажите от 1 до 10 допустимых адресов возврата", 400)
    redirect_uris = list(dict.fromkeys(redirect_uris))

    grant_types = body.get("grant_types", ["authorization_code", "refresh_token"])
    if (
        not isinstance(grant_types, list)
        or not grant_types
        or "authorization_code" not in grant_types
        or not all(isinstance(g, str) and g in _ALLOWED_GRANT_TYPES for g in grant_types)
    ):
        return _oauth_error("invalid_client_metadata", "Неподдерживаемый grant_types", 400)
    grant_types = list(dict.fromkeys(grant_types))

    response_types = body.get("response_types", ["code"])
    if response_types != ["code"]:
        return _oauth_error("invalid_client_metadata", "Поддерживается только response_types=['code']", 400)

    auth_method = body.get("token_endpoint_auth_method", "client_secret_basic")
    if not isinstance(auth_method, str) or auth_method not in _ALLOWED_AUTH_METHODS:
        return _oauth_error("invalid_client_metadata", "Неподдерживаемый token_endpoint_auth_method", 400)

    scope_raw = body.get("scope")
    if scope_raw is not None:
        if not isinstance(scope_raw, str):
            return _oauth_error("invalid_client_metadata", "Некорректный параметр scope", 400)
        parsed_scopes, _, scope_err = _parse_scopes(scope_raw, allow_empty_as_all=False)
        if scope_err or parsed_scopes is None:
            return _oauth_error("invalid_client_metadata", scope_err or "Некорректная область доступа", 400)

    client_name = _normalize_client_name(body.get("client_name"))
    client_id = OAUTH_CLIENT_ID_PREFIX + secrets.token_urlsafe(16)
    now = _now()
    issued_at = int(now.replace(tzinfo=timezone.utc).timestamp())

    doc: dict[str, Any] = {
        "client_id": client_id,
        "client_name": client_name,
        "redirect_uris": redirect_uris,
        "grant_types": grant_types,
        "response_types": ["code"],
        "token_endpoint_auth_method": auth_method,
        "client_secret_hash": None,
        "client_id_issued_at": issued_at,
        "created_at": now,
    }
    payload: dict[str, Any] = {
        "client_id": client_id,
        "client_id_issued_at": issued_at,
        "client_name": client_name,
        "redirect_uris": redirect_uris,
        "grant_types": grant_types,
        "response_types": ["code"],
        "token_endpoint_auth_method": auth_method,
    }
    if isinstance(scope_raw, str) and scope_raw.strip():
        doc["scope"] = scope_raw.strip()
        payload["scope"] = scope_raw.strip()

    if auth_method != "none":
        client_secret = OAUTH_CLIENT_SECRET_PREFIX + secrets.token_urlsafe(32)
        doc["client_secret_hash"] = hash_personal_token(client_secret)
        payload["client_secret"] = client_secret
        payload["client_secret_expires_at"] = 0

    app.db["oauth_clients"].insert_one(doc)
    logger.info(f"OAuth client registered: client_id={client_id}, method={auth_method}")
    response = jsonify(payload)
    response.status_code = 201
    return _add_public_cors(_no_store(response))


# Interactive Authorization API (called by the SPA /oauth/authorize) ---------------------------------------------------


def _validate_authorize_params(params: dict[str, Any]):
    """Validate OAuth authorization parameters.

    Returns ``(data, None)`` when valid, or ``(None, (body_dict, status))`` when invalid. Never includes
    ``redirect_to`` when ``client_id`` or ``redirect_uri`` cannot be trusted.
    """
    client_id = params.get("client_id") or ""
    redirect_uri = params.get("redirect_uri") or ""
    if not isinstance(client_id, str) or not client_id:
        return None, ({"success": False, "error": "Не указан клиент", "code": "invalid_request"}, 400)
    client = app.db["oauth_clients"].find_one({"client_id": client_id})
    if client is None:
        return None, ({"success": False, "error": "Неизвестный клиент", "code": "invalid_request"}, 400)
    if not isinstance(redirect_uri, str) or not _redirect_uri_matches(redirect_uri, client.get("redirect_uris") or []):
        return None, ({"success": False, "error": "Недопустимый адрес возврата", "code": "invalid_request"}, 400)

    origin = _public_origin()
    state = params.get("state")
    state = state if isinstance(state, str) and state else None

    def redirect_err(oauth_code: str, message: str):
        err_params: dict[str, str] = {"error": oauth_code, "error_description": message, "iss": origin}
        if state:
            err_params["state"] = state
        return (
            {
                "success": False,
                "error": message,
                "code": oauth_code,
                "redirect_to": _redirect_with_params(redirect_uri, err_params),
            },
            400,
        )

    if params.get("response_type") != "code":
        return None, redirect_err("unsupported_response_type", "Поддерживается только response_type=code")
    challenge = params.get("code_challenge")
    if not isinstance(challenge, str) or not _CHALLENGE_PATTERN.fullmatch(challenge):
        return None, redirect_err("invalid_request", "Требуется корректный code_challenge")
    if params.get("code_challenge_method") != "S256":
        return None, redirect_err("invalid_request", "Требуется code_challenge_method=S256")
    resource, res_err = _validate_resource(params.get("resource"), origin)
    if res_err or resource is None:
        return None, redirect_err("invalid_target", "Недопустимый адрес ресурса MCP")

    raw_scope = params.get("scope")
    if raw_scope is not None and not isinstance(raw_scope, str):
        return None, redirect_err("invalid_scope", "Некорректный параметр scope")
    requested_scopes, offline_access, scope_err = _parse_scopes(raw_scope, allow_empty_as_all=True)
    if scope_err or requested_scopes is None:
        return None, redirect_err("invalid_scope", scope_err or "Неизвестная область доступа")

    return (
        {
            "client": client,
            "redirect_uri": redirect_uri,
            "state": state,
            "code_challenge": challenge,
            "resource": resource,
            "requested_scopes": requested_scopes,
            "offline_access": offline_access,
            "origin": origin,
        },
        None,
    )


@oauth_bp.route("/api/oauth/authorize", methods=["GET"])
@login_required
def authorize_info():
    username, _ = get_current_user()
    data, error = _validate_authorize_params(dict(request.args))
    if error is not None:
        body, status = error
        response = jsonify(body)
        response.status_code = status
        return _no_store(response)

    assert data is not None
    parsed_redirect = urlparse(data["redirect_uri"])
    redirect_host = parsed_redirect.netloc or f"{parsed_redirect.scheme}://"
    response = jsonify(
        {
            "client_id": data["client"]["client_id"],
            "client_name": data["client"].get("client_name") or "MCP-клиент",
            "redirect_uri": data["redirect_uri"],
            "redirect_host": redirect_host,
            "requested_scopes": data["requested_scopes"],
            "offline_access": data["offline_access"],
            "resource": data["resource"],
            "username": username,
        }
    )
    return _no_store(response)


@oauth_bp.route("/api/oauth/authorize", methods=["POST"])
@login_required
def authorize_decision():
    username, _ = get_current_user()
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return _no_store(jsonify({"success": False, "error": "Ожидается JSON-объект", "code": "invalid_request"})), 400

    params = {
        "client_id": body.get("client_id"),
        "redirect_uri": body.get("redirect_uri"),
        "response_type": body.get("response_type", "code"),
        "code_challenge": body.get("code_challenge"),
        "code_challenge_method": body.get("code_challenge_method"),
        "resource": body.get("resource"),
        "scope": body.get("scope"),
        "state": body.get("state"),
    }
    data, error = _validate_authorize_params(params)
    if error is not None:
        err_body, status = error
        response = jsonify(err_body)
        response.status_code = status
        return _no_store(response)

    assert data is not None
    origin = data["origin"]
    redirect_uri = data["redirect_uri"]
    state = data["state"]
    decision = body.get("decision")

    if decision == "deny":
        out_params: dict[str, str] = {
            "error": "access_denied",
            "error_description": "Пользователь отклонил запрос доступа",
            "iss": origin,
        }
        if state:
            out_params["state"] = state
        return _no_store(jsonify({"redirect_to": _redirect_with_params(redirect_uri, out_params)}))

    if decision != "approve":
        return _no_store(
            jsonify({"success": False, "error": "Укажите решение approve или deny", "code": "invalid_request"})
        ), 400

    approved_raw = body.get("scopes")
    if not isinstance(approved_raw, list) or not approved_raw:
        return _no_store(
            jsonify({"success": False, "error": "Выберите хотя бы одну область доступа", "code": "invalid_scope"})
        ), 422
    if any(not isinstance(s, str) or s not in PERSONAL_TOKEN_SCOPES for s in approved_raw):
        return _no_store(
            jsonify({"success": False, "error": "Неизвестная область доступа", "code": "invalid_scope"})
        ), 422
    seen = set(approved_raw)
    scopes = [scope for scope in PERSONAL_TOKEN_SCOPES if scope in seen]
    if data["offline_access"]:
        scopes.append("offline_access")

    if app.db["oauth_grants"].count_documents({"username": username, "revoked_at": None}) >= MAX_ACTIVE_GRANTS:
        resp, status = error_response("oauth_grant_limit")
        return _no_store(resp), status

    now = _now()
    code = OAUTH_CODE_PREFIX + secrets.token_urlsafe(32)
    app.db["oauth_codes"].insert_one(
        {
            "code_hash": hash_personal_token(code),
            "client_id": data["client"]["client_id"],
            "username": username,
            "redirect_uri": redirect_uri,
            "scopes": scopes,
            "code_challenge": data["code_challenge"],
            "code_challenge_method": "S256",
            "resource": data["resource"],
            "created_at": now,
            "expires_at": now + timedelta(seconds=AUTH_CODE_TTL_SECONDS),
            "purge_at": now + timedelta(seconds=AUTH_CODE_PURGE_SECONDS),
            "used_at": None,
            "family": None,
        }
    )
    out_params = {"code": code, "iss": origin}
    if state:
        out_params["state"] = state
    return _no_store(jsonify({"redirect_to": _redirect_with_params(redirect_uri, out_params)}))


# OAuth 2.1 Token Endpoint ---------------------------------------------------------------------------------------------


@oauth_bp.route("/api/oauth/token", methods=["OPTIONS"])
def token_endpoint_options():
    return _preflight_response()


@oauth_bp.route("/api/oauth/token", methods=["POST"])
@limiter.limit(lambda: RATE_LIMIT_CONFIG["oauth_token_limit"])
def token_endpoint():
    params = _request_params()
    client, auth_error = _authenticate_oauth_client(params, required=True)
    if auth_error is not None:
        return auth_error

    grant_type = params.get("grant_type")
    if grant_type == "authorization_code":
        return _handle_authorization_code(client, params)
    if grant_type == "refresh_token":
        return _handle_refresh_token(client, params)
    return _oauth_error("unsupported_grant_type", "Неподдерживаемый grant_type", 400)


def _handle_authorization_code(client: dict[str, Any], params: dict[str, Any]) -> Response:
    code = params.get("code")
    redirect_uri = params.get("redirect_uri")
    verifier = params.get("code_verifier")
    if not isinstance(code, str) or not code.startswith(OAUTH_CODE_PREFIX):
        return _oauth_error("invalid_grant", "Неверный код авторизации", 400)
    if not isinstance(redirect_uri, str) or not redirect_uri:
        return _oauth_error("invalid_request", "Требуется redirect_uri", 400)
    if not isinstance(verifier, str) or not _VERIFIER_PATTERN.fullmatch(verifier):
        return _oauth_error("invalid_grant", "Некорректный code_verifier", 400)

    now = _now()
    code_hash = hash_personal_token(code)
    code_doc = app.db["oauth_codes"].find_one_and_update(
        {"code_hash": code_hash, "used_at": None},
        {"$set": {"used_at": now}},
    )
    if code_doc is None:
        replayed = app.db["oauth_codes"].find_one({"code_hash": code_hash})
        if replayed is not None and replayed.get("family"):
            logger.warning(f"OAuth authorization code replayed, revoking family={replayed['family']}")
            _revoke_family(replayed["family"], now)
        return _oauth_error("invalid_grant", "Код авторизации недействителен или уже использован", 400)

    if _aware(code_doc["expires_at"]) <= now.replace(tzinfo=timezone.utc):
        return _oauth_error("invalid_grant", "Код авторизации истёк", 400)
    if code_doc.get("client_id") != client["client_id"]:
        return _oauth_error("invalid_grant", "Код выдан другому клиенту", 400)
    if code_doc.get("redirect_uri") != redirect_uri:
        return _oauth_error("invalid_grant", "redirect_uri не совпадает", 400)

    origin = _public_origin()
    raw_resource = params.get("resource")
    if raw_resource is not None and str(raw_resource).strip():
        requested_resource, res_err = _validate_resource(str(raw_resource), origin)
        if res_err or requested_resource != code_doc.get("resource"):
            return _oauth_error("invalid_target", "Несовпадающий ресурс MCP", 400)

    if not _verify_pkce(verifier, code_doc["code_challenge"]):
        return _oauth_error("invalid_grant", "Проверка PKCE не пройдена", 400)

    username = code_doc["username"]
    if not is_active_user(username):
        return _oauth_error("invalid_grant", "Аккаунт недоступен", 400)

    scopes = list(code_doc.get("scopes") or [])
    resource = code_doc.get("resource") or f"{origin}/mcp"
    grant_doc = {
        "username": username,
        "client_id": client["client_id"],
        "client_name": client.get("client_name") or "MCP-клиент",
        "scopes": [scope for scope in scopes if scope != "offline_access"],
        "resource": resource,
        "created_at": now,
        "last_used_at": now,
        "revoked_at": None,
    }
    grant_id = app.db["oauth_grants"].insert_one(grant_doc).inserted_id
    family = str(grant_id)
    app.db["oauth_codes"].update_one({"_id": code_doc["_id"]}, {"$set": {"family": family}})

    access_token = _issue_access_token(
        client_id=client["client_id"], username=username, family=family, scopes=scopes, resource=resource, now=now
    )
    payload: dict[str, Any] = {
        "access_token": access_token,
        "token_type": "Bearer",
        "expires_in": ACCESS_TOKEN_TTL_SECONDS,
        "scope": " ".join(scopes),
    }
    if "refresh_token" in (client.get("grant_types") or []) or "offline_access" in scopes:
        payload["refresh_token"] = _issue_refresh_token(
            client_id=client["client_id"], username=username, family=family, scopes=scopes, resource=resource, now=now
        )

    logger.info(f"OAuth grant created: family={family}, client_id={client['client_id']}, user={username}")
    response = jsonify(payload)
    return _add_public_cors(_no_store(response))


def _handle_refresh_token(client: dict[str, Any], params: dict[str, Any]) -> Response:
    refresh_token = params.get("refresh_token")
    if not isinstance(refresh_token, str) or not refresh_token.startswith(OAUTH_REFRESH_TOKEN_PREFIX):
        return _oauth_error("invalid_grant", "Неверный refresh_token", 400)

    now = _now()
    now_aware = now.replace(tzinfo=timezone.utc)
    token_hash = hash_personal_token(refresh_token)
    record = app.db["oauth_refresh_tokens"].find_one({"token_hash": token_hash})
    if record is None:
        return _oauth_error("invalid_grant", "refresh_token не найден", 400)
    if record.get("client_id") != client["client_id"]:
        return _oauth_error("invalid_grant", "refresh_token выдан другому клиенту", 400)
    if record.get("revoked_at") is not None or _aware(record["expires_at"]) <= now_aware:
        return _oauth_error("invalid_grant", "refresh_token отозван или истёк", 400)

    family = record["family"]
    username = record["username"]
    if not is_active_user(username):
        return _oauth_error("invalid_grant", "Аккаунт недоступен", 400)

    try:
        grant = app.db["oauth_grants"].find_one({"_id": ObjectId(family), "revoked_at": None})
    except (InvalidId, TypeError):
        grant = None
    if grant is None:
        return _oauth_error("invalid_grant", "Подключение отозвано", 400)

    origin = _public_origin()
    raw_resource = params.get("resource")
    if raw_resource is not None and str(raw_resource).strip():
        requested_resource, res_err = _validate_resource(str(raw_resource), origin)
        if res_err or requested_resource != record.get("resource"):
            return _oauth_error("invalid_target", "Несовпадающий ресурс MCP", 400)

    granted_scopes = list(record.get("scopes") or [])
    raw_scope = params.get("scope")
    if isinstance(raw_scope, str) and raw_scope.strip():
        asked = [item for item in raw_scope.split() if item]
        if any(item not in granted_scopes for item in asked):
            return _oauth_error("invalid_scope", "Нельзя расширить области доступа при обновлении", 400)
        scopes = list(dict.fromkeys(asked))
    else:
        scopes = granted_scopes

    resource = record.get("resource") or f"{origin}/mcp"
    if not record.get("rotated_at"):
        next_refresh = OAUTH_REFRESH_TOKEN_PREFIX + secrets.token_urlsafe(32)
        next_expires = now + timedelta(days=REFRESH_TOKEN_TTL_DAYS)
        claimed = app.db["oauth_refresh_tokens"].update_one(
            {"_id": record["_id"], "rotated_at": None},
            {"$set": {"rotated_at": now, "replaced_by": seal_refresh_successor(next_refresh)}},
        )
        if claimed.modified_count == 1:
            app.db["oauth_refresh_tokens"].insert_one(
                {
                    "token_hash": hash_personal_token(next_refresh),
                    "family": family,
                    "client_id": client["client_id"],
                    "username": username,
                    "scopes": scopes,
                    "resource": resource,
                    "created_at": now,
                    "expires_at": next_expires,
                    "purge_at": next_expires + timedelta(days=REVOKED_RETENTION_DAYS),
                    "rotated_at": None,
                    "replaced_by": None,
                    "revoked_at": None,
                }
            )
            access_token = _issue_access_token(
                client_id=client["client_id"],
                username=username,
                family=family,
                scopes=scopes,
                resource=resource,
                now=now,
            )
            app.db["oauth_grants"].update_one({"_id": grant["_id"]}, {"$set": {"last_used_at": now}})
            return _add_public_cors(
                _no_store(
                    jsonify(
                        {
                            "access_token": access_token,
                            "token_type": "Bearer",
                            "expires_in": ACCESS_TOKEN_TTL_SECONDS,
                            "refresh_token": next_refresh,
                            "scope": " ".join(scopes),
                        }
                    )
                )
            )
        record = app.db["oauth_refresh_tokens"].find_one({"_id": record["_id"]})
        if not record or not record.get("rotated_at"):
            return _oauth_error("invalid_grant", "Не удалось обновить токен", 400)

    successor = open_refresh_successor(record.get("replaced_by"))
    in_grace = now_aware - _aware(record["rotated_at"]) <= timedelta(seconds=REFRESH_REUSE_GRACE_SECONDS)
    if (
        in_grace
        and successor
        and app.db["oauth_refresh_tokens"].find_one(
            {"token_hash": hash_personal_token(successor), "revoked_at": None}, {"_id": 1}
        )
    ):
        access_token = _issue_access_token(
            client_id=client["client_id"],
            username=username,
            family=family,
            scopes=scopes,
            resource=resource,
            now=now,
        )
        return _add_public_cors(
            _no_store(
                jsonify(
                    {
                        "access_token": access_token,
                        "token_type": "Bearer",
                        "expires_in": ACCESS_TOKEN_TTL_SECONDS,
                        "refresh_token": successor,
                        "scope": " ".join(scopes),
                    }
                )
            )
        )

    logger.warning(f"OAuth refresh token reused, revoking family={family}, user={username}")
    _revoke_family(family, now)
    return _oauth_error("invalid_grant", "Токен обновления использован повторно, подключение отозвано", 400)


# RFC 7009 Revocation & internal verification --------------------------------------------------------------------------


@oauth_bp.route("/api/oauth/revoke", methods=["OPTIONS"])
def revoke_token_options():
    return _preflight_response()


@oauth_bp.route("/api/oauth/revoke", methods=["POST"])
def revoke_token():
    params = _request_params()
    client, auth_error = _authenticate_oauth_client(params, required=False)
    if auth_error is not None:
        return auth_error

    token = params.get("token")
    if isinstance(token, str) and token:
        now = _now()
        token_hash = hash_personal_token(token)
        client_filter = {"client_id": client["client_id"]} if client is not None else {}
        if token.startswith(OAUTH_ACCESS_TOKEN_PREFIX):
            app.db["oauth_tokens"].update_one(
                {"token_hash": token_hash, "revoked_at": None, **client_filter},
                {"$set": {"revoked_at": now}},
            )
        elif token.startswith(OAUTH_REFRESH_TOKEN_PREFIX):
            found = app.db["oauth_refresh_tokens"].find_one({"token_hash": token_hash, **client_filter})
            if found is not None:
                _revoke_family(found["family"], now)
    return _add_public_cors(_no_store(jsonify({})))


@oauth_bp.route("/api/oauth/verify", methods=["GET"])
def verify_oauth_token():
    """Verify an OAuth 2.1 access token (``ptz_oa_...``) for the stateless MCP server."""
    header = request.headers.get("Authorization", "")
    if header[:7].lower() != "bearer ":
        resp, status = error_response("token_invalid")
        return _no_store(resp), status
    token = header[7:].strip()
    if not token.startswith(OAUTH_ACCESS_TOKEN_PREFIX):
        resp, status = error_response("token_invalid")
        return _no_store(resp), status

    record = app.db["oauth_tokens"].find_one({"token_hash": hash_personal_token(token)})
    now = datetime.now(timezone.utc)
    if (
        record is None
        or record.get("revoked_at") is not None
        or _aware(record["expires_at"]) <= now
        or not is_active_user(record.get("username"))
    ):
        resp, status = error_response("token_invalid")
        return _no_store(resp), status

    family = record.get("family")
    if family:
        try:
            grant = app.db["oauth_grants"].find_one({"_id": ObjectId(family), "revoked_at": None}, {"_id": 1})
        except (InvalidId, TypeError):
            grant = None
        if grant is None:
            resp, status = error_response("token_invalid")
            return _no_store(resp), status

    requested_resource = request.args.get("resource")
    if requested_resource and record.get("resource"):
        req_norm = _normalize_resource_url(requested_resource)
        rec_norm = _normalize_resource_url(record["resource"])
        if not req_norm or req_norm != rec_norm:
            resp, status = error_response("token_invalid")
            return _no_store(resp), status

    return _no_store(
        jsonify(
            {
                "active": True,
                "scopes": list(record.get("scopes") or []),
                "client_id": record.get("client_id") or "",
                "expires_at": utc_iso(record["expires_at"]),
            }
        )
    )


# Connected OAuth grants management (session auth only) ----------------------------------------------------------------


def _grant_item(record: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(record["_id"]),
        "client_id": record.get("client_id") or "",
        "client_name": record.get("client_name") or "MCP-клиент",
        "scopes": [scope for scope in (record.get("scopes") or []) if scope != "offline_access"],
        "created_at": utc_iso(record["created_at"]),
        "last_used_at": utc_iso(record["last_used_at"]) if record.get("last_used_at") else None,
        "revoked_at": utc_iso(record["revoked_at"]) if record.get("revoked_at") else None,
    }


@oauth_bp.route("/api/me/oauth/grants", methods=["GET"])
@login_required
@api.validate(resp=SpecResponse(HTTP_200=OAuthGrantList), tags=["tokens"])
def list_oauth_grants():
    """List OAuth 2.1 assistant connections for the signed-in user, newest first.

    Returns both active and revoked connections with their granted scopes, client name, creation time, and last use,
    so the user can review and revoke any connected assistant. Session auth only: personal and OAuth tokens are
    refused here with 403 ``token_not_allowed``.
    """
    username, _ = get_current_user()
    found = app.db["oauth_grants"].find({"username": username}).sort("created_at", -1)
    response = jsonify({"grants": [_grant_item(record) for record in found]})
    response.headers["Cache-Control"] = "private, no-store"
    return response


@oauth_bp.route("/api/me/oauth/grants/<grant_id>", methods=["DELETE"])
@login_required
@api.validate(resp=SpecResponse(HTTP_200=PersonalTokenRevoked, HTTP_404=ErrorResponse), tags=["tokens"])
def revoke_oauth_grant(grant_id):
    """Revoke an OAuth 2.1 assistant connection, or delete one that is already revoked.

    The first call revokes the active connection and all of its access and refresh tokens at once, keeping the row
    marked as revoked. A second call deletes the revoked row and its tokens from the database and answers with
    ``deleted``: true. Unknown ids or another user's grant answer 404 ``oauth_grant_not_found``.
    """
    username, _ = get_current_user()
    try:
        oid = ObjectId(grant_id)
    except (InvalidId, TypeError):
        return error_response("oauth_grant_not_found")
    grants = app.db["oauth_grants"]
    now = _now()
    if grants.update_one(
        {"_id": oid, "username": username, "revoked_at": None}, {"$set": {"revoked_at": now}}
    ).matched_count:
        family = str(oid)
        _revoke_family(family, now)
        logger.info(f"OAuth grant revoked: id={grant_id}, user={username}")
        return _no_store(jsonify({"revoked": True, "deleted": False}))
    if grants.delete_one({"_id": oid, "username": username, "revoked_at": {"$ne": None}}).deleted_count:
        family = str(oid)
        app.db["oauth_tokens"].delete_many({"family": family})
        app.db["oauth_refresh_tokens"].delete_many({"family": family})
        logger.info(f"OAuth grant deleted: id={grant_id}, user={username}")
        return _no_store(jsonify({"revoked": True, "deleted": True}))
    return error_response("oauth_grant_not_found")
