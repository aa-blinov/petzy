"""OAuth 2.1 authorization server (web/oauth.py): discovery, DCR, PKCE S256, rotation, revocation, and dual auth."""

import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, quote, urlparse

import pytest
from bson import ObjectId
from mcp.shared.auth import OAuthMetadata, ProtectedResourceMetadata

from web.security import (
    OAUTH_ACCESS_TOKEN_PREFIX,
    OAUTH_CLIENT_ID_PREFIX,
    OAUTH_CLIENT_SECRET_PREFIX,
    OAUTH_CODE_PREFIX,
    OAUTH_REFRESH_TOKEN_PREFIX,
    PERSONAL_TOKEN_SCOPES,
    hash_personal_token,
)

ORIGIN = "https://petzy.example"
PROXY_HEADERS = {"X-Forwarded-Proto": "https", "X-Forwarded-Host": "petzy.example"}
REDIRECT_URI = "http://127.0.0.1:43210/callback"


def _pkce_pair():
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).decode("ascii").rstrip("=")
    return verifier, challenge


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


def _register(client, *, auth_method="none", redirect_uris=None, client_name="Claude Code", **extra):
    resp = client.post(
        "/api/oauth/register",
        json={
            "client_name": client_name,
            "redirect_uris": redirect_uris or [REDIRECT_URI],
            "token_endpoint_auth_method": auth_method,
            **extra,
        },
        headers=PROXY_HEADERS,
    )
    assert resp.status_code == 201, resp.get_json()
    return resp.get_json()


def _authorize_and_exchange(client, jwt, *, auth_method="none", scopes=None, resource=f"{ORIGIN}/mcp"):
    reg = _register(client, auth_method=auth_method)
    verifier, challenge = _pkce_pair()
    requested = " ".join(scopes or list(PERSONAL_TOKEN_SCOPES) + ["offline_access"])
    info = client.get(
        "/api/oauth/authorize",
        query_string={
            "client_id": reg["client_id"],
            "redirect_uri": REDIRECT_URI,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": "st-123",
            "scope": requested,
            "resource": resource,
        },
        headers={**_bearer(jwt), **PROXY_HEADERS},
    )
    assert info.status_code == 200, info.get_json()
    approved_scopes = [s for s in (scopes or list(PERSONAL_TOKEN_SCOPES)) if s != "offline_access"]
    decision = client.post(
        "/api/oauth/authorize",
        json={
            "client_id": reg["client_id"],
            "redirect_uri": REDIRECT_URI,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": "st-123",
            "scope": requested,
            "resource": resource,
            "decision": "approve",
            "scopes": approved_scopes,
        },
        headers={**_bearer(jwt), **PROXY_HEADERS},
    )
    assert decision.status_code == 200, decision.get_json()
    redirect_to = decision.get_json()["redirect_to"]
    parsed = urlparse(redirect_to)
    qs = parse_qs(parsed.query)
    assert qs["state"] == ["st-123"]
    assert qs["iss"] == [ORIGIN]
    code = qs["code"][0]

    data = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": REDIRECT_URI,
        "code_verifier": verifier,
        "resource": resource,
    }
    headers = dict(PROXY_HEADERS)
    if auth_method == "none":
        data["client_id"] = reg["client_id"]
    elif auth_method == "client_secret_post":
        data["client_id"] = reg["client_id"]
        data["client_secret"] = reg["client_secret"]
    else:
        raw = f"{quote(reg['client_id'], safe='')}:{quote(reg['client_secret'], safe='')}".encode("ascii")
        headers["Authorization"] = "Basic " + base64.b64encode(raw).decode("ascii")

    exchanged = client.post("/api/oauth/token", data=data, headers=headers)
    assert exchanged.status_code == 200, exchanged.get_json()
    return reg, code, verifier, exchanged.get_json()


# Discovery metadata ---------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("path", ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"])
def test_protected_resource_metadata_matches_rfc9728(client, path):
    resp = client.get(path, headers=PROXY_HEADERS)
    assert resp.status_code == 200
    assert resp.headers["Access-Control-Allow-Origin"] == "*"
    model = ProtectedResourceMetadata.model_validate(resp.get_json())
    assert str(model.resource) == f"{ORIGIN}/mcp"
    assert [str(u) for u in model.authorization_servers] == [ORIGIN]
    assert set(PERSONAL_TOKEN_SCOPES) <= set(model.scopes_supported or [])
    assert "offline_access" in (model.scopes_supported or [])


@pytest.mark.parametrize("path", ["/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"])
def test_authorization_server_metadata_matches_rfc8414(client, path):
    resp = client.get(path, headers=PROXY_HEADERS)
    assert resp.status_code == 200
    assert resp.headers["Access-Control-Allow-Origin"] == "*"
    model = OAuthMetadata.model_validate(resp.get_json())
    assert str(model.issuer) == ORIGIN
    assert str(model.authorization_endpoint) == f"{ORIGIN}/oauth/authorize"
    assert str(model.token_endpoint) == f"{ORIGIN}/api/oauth/token"
    assert str(model.registration_endpoint) == f"{ORIGIN}/api/oauth/register"
    assert str(model.revocation_endpoint) == f"{ORIGIN}/api/oauth/revoke"
    assert model.code_challenge_methods_supported == ["S256"]
    assert model.authorization_response_iss_parameter_supported is True


def test_discovery_and_public_oauth_endpoints_answer_options_preflight(client):
    for path in (
        "/.well-known/oauth-protected-resource/mcp",
        "/.well-known/oauth-authorization-server",
        "/api/oauth/register",
        "/api/oauth/token",
        "/api/oauth/revoke",
    ):
        resp = client.options(path, headers=PROXY_HEADERS)
        assert resp.status_code == 204
        assert resp.headers["Access-Control-Allow-Origin"] == "*"


# Dynamic Client Registration ------------------------------------------------------------------------------------------


def test_dcr_public_and_confidential_clients_store_only_hashed_secret(client, mock_db):
    pub = _register(client, auth_method="none", redirect_uris=["cursor://anysphere.cursor-retrieval/oauth/callback"])
    assert pub["client_id"].startswith(OAUTH_CLIENT_ID_PREFIX)
    assert "client_secret" not in pub

    conf = _register(client, auth_method="client_secret_basic", redirect_uris=["https://claude.ai/api/mcp/auth"])
    assert conf["client_secret"].startswith(OAUTH_CLIENT_SECRET_PREFIX)
    row = mock_db["oauth_clients"].find_one({"client_id": conf["client_id"]})
    assert row["client_secret_hash"] == hash_personal_token(conf["client_secret"])
    assert all(conf["client_secret"] not in str(v) for v in row.values())


@pytest.mark.parametrize(
    "bad_uri",
    [
        "http://evil.example/callback",
        "javascript:alert(1)",
        "data:text/html,<script>",
        "https://example.com/callback#frag",
        "file:///tmp/cb",
        "",
    ],
)
def test_dcr_rejects_unsafe_redirect_uris(client, bad_uri):
    resp = client.post(
        "/api/oauth/register",
        json={"redirect_uris": [bad_uri], "token_endpoint_auth_method": "none"},
        headers=PROXY_HEADERS,
    )
    assert resp.status_code == 400
    assert resp.get_json()["error"] == "invalid_redirect_uri"


# Authorization & PKCE -------------------------------------------------------------------------------------------------


def test_authorize_requires_session_and_rejects_invalid_client_without_redirect(client, regular_user_token):
    assert client.get("/api/oauth/authorize", query_string={"client_id": "unknown"}).status_code == 401
    resp = client.get(
        "/api/oauth/authorize",
        query_string={"client_id": "ptz_cid_missing", "redirect_uri": "https://evil.example/cb"},
        headers={**_bearer(regular_user_token), **PROXY_HEADERS},
    )
    assert resp.status_code == 400
    assert "redirect_to" not in resp.get_json()


def test_authorize_requires_pkce_s256_and_supports_deny(client, regular_user_token):
    reg = _register(client, auth_method="none")
    _, challenge = _pkce_pair()
    bad = client.get(
        "/api/oauth/authorize",
        query_string={
            "client_id": reg["client_id"],
            "redirect_uri": REDIRECT_URI,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "plain",
            "state": "xyz",
        },
        headers={**_bearer(regular_user_token), **PROXY_HEADERS},
    )
    assert bad.status_code == 400
    assert "error=invalid_request" in bad.get_json()["redirect_to"]

    denied = client.post(
        "/api/oauth/authorize",
        json={
            "client_id": reg["client_id"],
            "redirect_uri": REDIRECT_URI,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": "xyz",
            "decision": "deny",
        },
        headers={**_bearer(regular_user_token), **PROXY_HEADERS},
    )
    assert denied.status_code == 200
    qs = parse_qs(urlparse(denied.get_json()["redirect_to"]).query)
    assert qs["error"] == ["access_denied"]
    assert qs["state"] == ["xyz"]
    assert qs["iss"] == [ORIGIN]


def test_authorize_allows_loopback_ephemeral_port_variance(client, regular_user_token):
    reg = _register(client, auth_method="none", redirect_uris=["http://127.0.0.1/callback"])
    _, challenge = _pkce_pair()
    resp = client.get(
        "/api/oauth/authorize",
        query_string={
            "client_id": reg["client_id"],
            "redirect_uri": "http://127.0.0.1:54321/callback",
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        },
        headers={**_bearer(regular_user_token), **PROXY_HEADERS},
    )
    assert resp.status_code == 200
    assert resp.get_json()["redirect_uri"] == "http://127.0.0.1:54321/callback"


# Token exchange, replay protection, refresh rotation ------------------------------------------------------------------


@pytest.mark.parametrize("auth_method", ["none", "client_secret_post", "client_secret_basic"])
def test_full_code_exchange_works_for_all_client_auth_methods(client, mock_db, regular_user_token, auth_method):
    reg, code, _, tokens = _authorize_and_exchange(client, regular_user_token, auth_method=auth_method)
    assert code.startswith(OAUTH_CODE_PREFIX)
    assert tokens["access_token"].startswith(OAUTH_ACCESS_TOKEN_PREFIX)
    assert tokens["refresh_token"].startswith(OAUTH_REFRESH_TOKEN_PREFIX)
    assert tokens["token_type"] == "Bearer"
    assert tokens["expires_in"] == 3600

    assert mock_db["oauth_codes"].find_one({"code_hash": hash_personal_token(code)})["used_at"] is not None
    assert mock_db["oauth_tokens"].find_one({"token_hash": hash_personal_token(tokens["access_token"])}) is not None
    assert (
        mock_db["oauth_refresh_tokens"].find_one({"token_hash": hash_personal_token(tokens["refresh_token"])})
        is not None
    )


def test_replaying_authorization_code_revokes_the_entire_grant_family(client, regular_user_token):
    reg, code, verifier, tokens = _authorize_and_exchange(client, regular_user_token, auth_method="none")
    access = tokens["access_token"]
    assert client.get("/api/pets", headers=_bearer(access)).status_code == 200

    replay = client.post(
        "/api/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": REDIRECT_URI,
            "code_verifier": verifier,
            "client_id": reg["client_id"],
        },
        headers=PROXY_HEADERS,
    )
    assert replay.status_code == 400
    assert replay.get_json()["error"] == "invalid_grant"
    assert client.get("/api/pets", headers=_bearer(access)).status_code == 401


def test_wrong_pkce_verifier_is_rejected(client, regular_user_token):
    reg = _register(client, auth_method="none")
    _, challenge = _pkce_pair()
    decision = client.post(
        "/api/oauth/authorize",
        json={
            "client_id": reg["client_id"],
            "redirect_uri": REDIRECT_URI,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "decision": "approve",
            "scopes": ["pets:read"],
        },
        headers={**_bearer(regular_user_token), **PROXY_HEADERS},
    )
    code = parse_qs(urlparse(decision.get_json()["redirect_to"]).query)["code"][0]
    bad = client.post(
        "/api/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": REDIRECT_URI,
            "code_verifier": secrets.token_urlsafe(48),
            "client_id": reg["client_id"],
        },
        headers=PROXY_HEADERS,
    )
    assert bad.status_code == 400
    assert bad.get_json()["error"] == "invalid_grant"


def test_refresh_rotation_grace_window_and_reuse_revocation(client, mock_db, regular_user_token):
    reg, _, _, tokens = _authorize_and_exchange(client, regular_user_token, auth_method="none")
    old_refresh = tokens["refresh_token"]

    rotated = client.post(
        "/api/oauth/token",
        data={"grant_type": "refresh_token", "refresh_token": old_refresh, "client_id": reg["client_id"]},
        headers=PROXY_HEADERS,
    )
    assert rotated.status_code == 200
    new_tokens = rotated.get_json()
    assert new_tokens["refresh_token"] != old_refresh
    assert new_tokens["access_token"] != tokens["access_token"]

    # Inside grace window: returns the same successor refresh token
    grace = client.post(
        "/api/oauth/token",
        data={"grant_type": "refresh_token", "refresh_token": old_refresh, "client_id": reg["client_id"]},
        headers=PROXY_HEADERS,
    )
    assert grace.status_code == 200
    assert grace.get_json()["refresh_token"] == new_tokens["refresh_token"]

    # Scope escalation is refused
    escalate = client.post(
        "/api/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": new_tokens["refresh_token"],
            "client_id": reg["client_id"],
            "scope": "pets:read unknown:scope",
        },
        headers=PROXY_HEADERS,
    )
    assert escalate.status_code == 400
    assert escalate.get_json()["error"] == "invalid_scope"

    # Past grace window: reusing old refresh token revokes the whole family
    mock_db["oauth_refresh_tokens"].update_one(
        {"token_hash": hash_personal_token(old_refresh)},
        {"$set": {"rotated_at": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=2)}},
    )
    reused = client.post(
        "/api/oauth/token",
        data={"grant_type": "refresh_token", "refresh_token": old_refresh, "client_id": reg["client_id"]},
        headers=PROXY_HEADERS,
    )
    assert reused.status_code == 400
    assert client.get("/api/pets", headers=_bearer(new_tokens["access_token"])).status_code == 401


# Verify, revoke, dual auth, and grant management ----------------------------------------------------------------------


def test_verify_endpoint_checks_token_and_resource(client, regular_user_token):
    _, _, _, tokens = _authorize_and_exchange(client, regular_user_token, scopes=["pets:read", "medical:read"])
    access = tokens["access_token"]

    ok = client.get("/api/oauth/verify", query_string={"resource": f"{ORIGIN}/mcp"}, headers=_bearer(access))
    assert ok.status_code == 200
    assert ok.get_json()["active"] is True
    assert ok.get_json()["scopes"] == ["pets:read", "medical:read"]

    wrong_res = client.get(
        "/api/oauth/verify", query_string={"resource": "https://other.example/mcp"}, headers=_bearer(access)
    )
    assert wrong_res.status_code == 401

    assert client.get("/api/oauth/verify", headers=_bearer("ptz_" + "a" * 43)).status_code == 401


def test_oauth_token_enforces_scopes_and_blocks_management_routes(client, regular_user_token, test_pet):
    _, _, _, tokens = _authorize_and_exchange(client, regular_user_token, scopes=["pets:read"])
    access = tokens["access_token"]

    assert client.get("/api/pets", headers=_bearer(access)).status_code == 200
    assert client.get(f"/api/pets/{test_pet['_id']}/medical-card", headers=_bearer(access)).status_code == 403
    assert client.get("/api/me/oauth/grants", headers=_bearer(access)).status_code == 403
    assert client.get("/api/me/tokens", headers=_bearer(access)).status_code == 403
    assert client.get("/api/oauth/authorize", headers=_bearer(access)).status_code == 403


def test_rfc7009_revoke_and_user_grant_two_step_delete(client, mock_db, regular_user_token, admin_token):
    reg, _, _, tokens = _authorize_and_exchange(client, regular_user_token)
    access = tokens["access_token"]
    refresh = tokens["refresh_token"]

    # RFC 7009 revoking refresh token ends the grant family
    rev = client.post(
        "/api/oauth/revoke",
        data={"token": refresh, "client_id": reg["client_id"]},
        headers=PROXY_HEADERS,
    )
    assert rev.status_code == 200
    assert client.get("/api/pets", headers=_bearer(access)).status_code == 401
    # Unknown token still returns 200 per RFC 7009
    assert client.post("/api/oauth/revoke", data={"token": "ptz_oa_nope"}, headers=PROXY_HEADERS).status_code == 200

    # New grant managed via /api/me/oauth/grants
    _, _, _, second = _authorize_and_exchange(client, regular_user_token)
    listed = client.get("/api/me/oauth/grants", headers=_bearer(regular_user_token))
    assert listed.status_code == 200
    grants = listed.get_json()["grants"]
    active_grant = next(g for g in grants if g["revoked_at"] is None)

    # Another user cannot revoke it
    assert client.delete(f"/api/me/oauth/grants/{active_grant['id']}", headers=_bearer(admin_token)).status_code == 404

    # First delete revokes
    r1 = client.delete(f"/api/me/oauth/grants/{active_grant['id']}", headers=_bearer(regular_user_token))
    assert r1.status_code == 200 and r1.get_json() == {"revoked": True, "deleted": False}
    assert client.get("/api/pets", headers=_bearer(second["access_token"])).status_code == 401

    # Second delete removes the record
    r2 = client.delete(f"/api/me/oauth/grants/{active_grant['id']}", headers=_bearer(regular_user_token))
    assert r2.status_code == 200 and r2.get_json() == {"revoked": True, "deleted": True}
    assert mock_db["oauth_grants"].find_one({"_id": ObjectId(active_grant["id"])}) is None


def test_password_change_and_account_deletion_revoke_and_clean_oauth(client, mock_db, regular_user_token):
    _, _, _, tokens = _authorize_and_exchange(client, regular_user_token)
    access = tokens["access_token"]
    assert client.get("/api/pets", headers=_bearer(access)).status_code == 200

    changed = client.put(
        "/api/me/password",
        json={"current_password": "user123", "new_password": "a-new-password-1"},
        headers=_bearer(regular_user_token),
    )
    assert changed.status_code == 200
    assert client.get("/api/pets", headers=_bearer(access)).status_code == 401

    fresh_jwt = changed.get_json()["access_token"]
    _authorize_and_exchange(client, fresh_jwt)
    deleted = client.delete("/api/me/account", json={"password": "a-new-password-1"}, headers=_bearer(fresh_jwt))
    assert deleted.status_code == 200
    assert mock_db["oauth_grants"].count_documents({"username": "testuser"}) == 0
    assert mock_db["oauth_tokens"].count_documents({"username": "testuser"}) == 0
    assert mock_db["oauth_refresh_tokens"].count_documents({"username": "testuser"}) == 0
    assert mock_db["oauth_codes"].count_documents({"username": "testuser"}) == 0
