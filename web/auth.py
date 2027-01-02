"""Authentication routes (JSON API only — the UI is the React app)."""

import os
import re
from datetime import datetime, timezone

import bcrypt
from flask import (
    Blueprint,
    jsonify,
    make_response,
    request,
)
from pymongo.errors import DuplicateKeyError


from flask_pydantic_spec import Request, Response

from web.app import api, limiter, logger  # app-level singletons
import web.app as app  # use app.db so test patches (web.app.db) are visible
from web.configs import RATE_LIMIT_CONFIG  # per-route limits overridable via env
from web import login_lockout  # wrong-password count per login, see web/login_lockout.py
from web.db import refresh_token_hash
from web.security import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    REFRESH_TOKEN_EXPIRE_DAYS,
    get_current_user,
    login_required,
    set_auth_cookie,
    rotate_refresh_token,
    create_access_token,
    create_refresh_token,
    verify_user_credentials,
    revoke_push_subscriptions,
    revoke_user_sessions,
    end_session,
    session_family,
    ADMIN_USERNAME,
)
from web.schemas import (
    AuthLoginRequest,
    AuthRefreshRequest,
    AuthTokensResponse,
    AuthRefreshResponse,
    AdminStatusResponse,
    AuthSessionResponse,
    AuthSessionStatusResponse,
    RegisterRequest,
    RegistrationStatusResponse,
    PasswordCommonCheckResponse,
    PasswordCommonCheckRequest,
    SuccessResponse,
    ErrorResponse,
)
from web.errors import error_response
from web.messages import get_message


auth_bp = Blueprint("auth", __name__)


def registration_open() -> bool:
    """Self sign-up, on unless REGISTRATION_ENABLED=false (to close it fast
    if it's abused; accounts made so far keep working)."""
    return os.getenv("REGISTRATION_ENABLED", "true").strip().lower() not in ("false", "0", "no", "off")


# Lowercase ASCII only: no «Anna» next to «anna», no Cyrillic «а» posing
# as a Latin one — a login is what people share pets by.
USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,29}$")
# Names that would read as the service itself. Refused as «занят», the
# same as a real account, so the list isn't a thing to probe.
RESERVED_USERNAMES = {
    "admin",
    "administrator",
    "root",
    "system",
    "support",
    "help",
    "petzy",
    "api",
    "moderator",
    "owner",
    "null",
    "undefined",
}
# The most guessed passwords that pass the length rule.
COMMON_PASSWORDS = {
    "12345678",
    "123456789",
    "1234567890",
    "123123123",
    "11111111",
    "00000000",
    "87654321",
    "password",
    "password1",
    "qwertyui",
    "qwerty123",
    "qwertyuiop",
    "1q2w3e4r",
    "1q2w3e4r5t",
    "iloveyou",
    "sunshine",
    "princess",
    "football",
    "baseball",
    "welcome1",
    "admin123",
    "zaq12wsx",
    "abcd1234",
    "asdfghjk",
    "йцукенгш",
}


def password_problem(password: str, username: str):
    """The error code for a password that won't do, or None. The same rules
    for sign-up, a reset link and a change in Settings."""
    if len(password) < 8:
        return "register_password_short"
    # bcrypt looks at the first 72 bytes only (36 Cyrillic letters).
    if len(password.encode()) > 72:
        return "register_password_long"
    if password.lower() in COMMON_PASSWORDS or password.lower() == username.lower() or len(set(password)) < 3:
        return "register_password_weak"
    return None


def is_native_client() -> bool:
    """A request with no Origin header: not a page in a browser, which sends
    Origin on every POST (same-origin included). A native app gets its
    tokens in the body to keep itself; a page never does — a script
    injected into it can't read the httpOnly cookies, but could read a body."""
    return not request.headers.get("Origin")


def signed_in_response(message_key: str, signed_in_as: str, status: int = 200, **extra):
    """A success answer that starts a session for ``signed_in_as``: httpOnly
    cookies for the web app, plus the tokens in the body for a native one."""
    refresh_token = create_refresh_token(signed_in_as)
    access_token = create_access_token(signed_in_as, family=session_family(refresh_token))
    tokens = {"access_token": access_token, "refresh_token": refresh_token} if is_native_client() else {}
    response, status = get_message(message_key, status=status, **extra, **tokens)
    # A browser keeps its session in these cookies. A native app keeps the tokens above itself: a cookie it
    # received would be a second copy of its refresh token, and the server's own renewals would spend that copy.
    if not is_native_client():
        set_auth_cookie(response, "access_token", access_token, max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60)
        set_auth_cookie(response, "refresh_token", refresh_token, max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60)
    return response, status


@auth_bp.route("/api/auth/registration", methods=["GET"])
@api.validate(resp=Response(HTTP_200=RegistrationStatusResponse), tags=["auth"])
def registration_status():
    """Whether the sign-up form should be offered.

    Says nothing about which addresses exist: open registration answers true here and the 422 with the reason comes later, on the form itself.
    """
    from web import mail

    return jsonify({"open": registration_open(), "mail_enabled": mail.mail_configured()})


@auth_bp.route("/api/auth/register", methods=["POST"])
# Accounts made from one address: only a sign-up that went through counts,
# so someone fumbling the password rules isn't locked out for an hour.
@limiter.limit(
    lambda: RATE_LIMIT_CONFIG["register_limit"],
    deduct_when=lambda response: response.status_code == 201,
    error_message="Too many sign-ups from this address. Please try again later.",
)
# Every attempt, looser: «этот логин занят» mustn't become a way to check
# thousands of logins.
@limiter.limit(
    lambda: RATE_LIMIT_CONFIG["register_attempt_limit"],
    error_message="Too many sign-up attempts. Please try again later.",
)
@api.validate(
    body=Request(RegisterRequest),
    resp=Response(HTTP_201=AuthTokensResponse, HTTP_422=ErrorResponse, HTTP_403=ErrorResponse),
    tags=["auth"],
)
def api_register():
    """Create an account and sign it in.

    Registration may be closed (403 `registration_closed`), and GET /api/auth/registration says so before anything is sent. Consent to the policy is required and its version is stored with the account. Логин приводится к нижнему регистру: 3-30 знаков из латиницы, цифр, точки, дефиса и подчёркивания, первый знак буква или цифра (иначе 422 `register_username_invalid`, занятый: `register_username_taken`). Пароль: от 8 символов и не длиннее 72 байт (36 русских букв), не из частых, не совпадает с логином и в нём хотя бы три разных символа; иначе 422 `register_password_short`, `register_password_long` или `register_password_weak`. Нужны `full_name` (422 `register_name_required`), почта, когда почта настроена (`register_email_required`), и согласие (`privacy_consent_required`). Неверный адрес: `account_email_invalid`, подтверждённый у другого аккаунта: `account_email_taken`. Почта записывается в `pending_email`, и, если почта настроена, на неё уходит письмо; адресом для восстановления она станет после ссылки из письма. Если письмо не ушло, аккаунт всё равно создан (201), письмо можно отправить снова через POST /api/me/email/resend. С одного адреса: 5 созданных аккаунтов и 30 попыток в час. На одну почту: 3 письма подтверждения за сутки, сверх этого 429 `register_letter_limit`, и аккаунт не создаётся.
    """
    if not registration_open():
        return error_response("registration_closed")
    data = request.context.body  # type: ignore[attr-defined]
    if not data.privacy_consent:
        return error_response("privacy_consent_required")
    username = data.username.strip().lower()
    password = data.password

    if not USERNAME_RE.match(username):
        return error_response("register_username_invalid")
    taken = app.db["users"].find_one({"username": {"$regex": f"^{re.escape(username)}$", "$options": "i"}}, {"_id": 1})
    if username in RESERVED_USERNAMES or username == ADMIN_USERNAME.lower() or taken:
        return error_response("register_username_taken")
    problem = password_problem(password, username)
    if problem:
        return error_response(problem)

    from web import mail
    from web.account import (
        EMAIL_RE,
        _email_taken,
        letter_limit_response,
        release_verification_letter,
        reserve_verification_letter,
        send_verification,
    )
    from web.legal import consent_record

    if not (data.full_name or "").strip():
        return error_response("register_name_required")
    email = (data.email or "").strip()
    # Without mail there's nothing to recover the password with, and the
    # form doesn't ask for an address.
    if not email and mail.mail_configured():
        return error_response("register_email_required")
    if email:
        if not EMAIL_RE.match(email):
            return error_response("account_email_invalid")
        if _email_taken(email, username):
            return error_response("account_email_taken")
    # The letter is counted before the account is made, so a refused sign-up leaves no account behind.
    letter = None
    if email and mail.mail_configured():
        letter = reserve_verification_letter(email)
        if letter is None:
            logger.warning(f"Sign-up refused, letters to the address used up for the day: ip={request.remote_addr}")
            return letter_limit_response()

    try:
        app.db["users"].insert_one(
            {
                "username": username,
                "password_hash": bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode(),
                "full_name": (data.full_name or "").strip(),
                "email": "",
                "email_verified": False,
                # Becomes the recovery email once the letter's link is opened.
                **({"pending_email": email} if email else {}),
                "created_at": datetime.now(timezone.utc),
                "created_by": "self",
                "is_active": True,
                "privacy_consent": consent_record(),
            }
        )
    except DuplicateKeyError:
        # Someone took it between the check and the insert.
        if letter is not None:
            release_verification_letter(letter)
        return error_response("register_username_taken")

    if letter is not None:
        try:
            send_verification(username, email)
        except Exception as e:
            # The account is made; the letter can be sent again from Settings, and the failed one stays counted.
            logger.error(f"Verification letter not sent at sign-up: user={username}, error={e}")
    logger.info(f"Account registered: user={username}, ip={request.remote_addr}")
    return signed_in_response("auth_registered", username, status=201)


@auth_bp.route("/api/auth/password/common", methods=["POST"])
@limiter.limit("60 per hour")
@api.validate(
    body=Request(PasswordCommonCheckRequest),
    resp=Response(HTTP_200=PasswordCommonCheckResponse),
    tags=["auth"],
)
def password_is_common():
    """Whether this password is one of the most guessed ones.

    So the form can say so under the field, before the person presses
    anything. The list never leaves the server: only yes or no goes to the
    screen, about a password that hasn't been sent anywhere yet. Any length is answered, up to 200 characters.
    """
    data = request.context.body  # type: ignore[attr-defined]
    return jsonify({"common": data.password.lower() in COMMON_PASSWORDS})


@auth_bp.route("/api/auth/login", methods=["POST"])
@limiter.limit(
    lambda: RATE_LIMIT_CONFIG["login_limit"],
    error_message="Too many login attempts. Please try again later.",
    deduct_when=lambda response: response.status_code == 401,
)
@api.validate(
    body=Request(AuthLoginRequest),
    resp=Response(HTTP_200=AuthTokensResponse, HTTP_422=ErrorResponse, HTTP_401=ErrorResponse),
    tags=["auth"],
)
def api_login():
    """API endpoint for login - returns JWT tokens.

    A request without an ``Origin`` header, which is what a native app sends, gets ``access_token`` and ``refresh_token``
    in the body. A browser always sends ``Origin`` and is signed in with httpOnly cookies instead.

    Ten wrong passwords a minute from one address; a right password is not counted, so an address shared by many
    people (a mobile carrier's) does not lock them out.

    Ten wrong passwords for one login within fifteen minutes lock that login for fifteen minutes, the right password
    included; the answer then is the same 401 as for a wrong one.
    """
    # `context` is injected by flask-pydantic-spec at runtime; static type checker doesn't know this attribute.
    data = request.context.body  # type: ignore[attr-defined]
    username = data.username.strip()
    password = data.password
    client_ip = request.remote_addr
    # Self-made logins are lowercase; a phone capitalising «Vera» shouldn't
    # lock her out. Accounts an admin made keep their exact spelling.
    if username != username.lower() and not app.db["users"].find_one({"username": username}, {"_id": 1}):
        username = username.lower()

    # A locked login is refused before its password is checked, with the answer a wrong password gets.
    if login_lockout.is_locked(username):
        logger.warning(f"Login refused, too many wrong passwords: user={username}, ip={client_ip}")
        return error_response("unauthorized_invalid_credentials")

    # Verify username and password
    if verify_user_credentials(username, password):
        login_lockout.clear_failures(username)
        logger.info(f"Successful login: user={username}, ip={client_ip}")
        return signed_in_response("auth_login_success", username)

    # Failed login, counted for this login whether or not the account exists
    login_lockout.record_failure(username)
    logger.warning(f"Failed login attempt: user={username}, ip={client_ip}")
    return error_response("unauthorized_invalid_credentials")


@auth_bp.route("/api/auth/refresh", methods=["POST"])
@api.validate(
    body=Request(AuthRefreshRequest),
    resp=Response(HTTP_200=AuthRefreshResponse, HTTP_401=ErrorResponse),
    tags=["auth"],
)
def api_refresh():
    """Refresh access token using refresh token.

    Returns a new pair, and the refresh token in the answer replaces the old one. The old refresh token, presented again within 30 seconds (parallel requests, a lost answer), gets the same new refresh token and a fresh access token. Presented later, it is treated as stolen: this sign-in ends and the device has to log in again; other devices are not affected. The old access token is not touched and lives until its own 15 minutes run out.
    """
    # Try to get refresh_token from body (validated by @api.validate) or cookies
    refresh_token = None
    if hasattr(request, "context") and hasattr(request.context, "body") and request.context.body:  # type: ignore[attr-defined]
        refresh_token = request.context.body.refresh_token  # type: ignore[attr-defined]
    if not refresh_token:
        refresh_token = request.cookies.get("refresh_token")

    if not refresh_token:
        return error_response("unauthorized_refresh_token_required")

    # The token is spent and a successor handed out (see
    # rotate_refresh_token: a spent token presented again ends the sign-in).
    rotated = rotate_refresh_token(refresh_token)
    if rotated is None:
        return error_response("unauthorized_refresh_token_invalid")
    username, next_refresh_token = rotated

    access_token = create_access_token(username, family=session_family(next_refresh_token))
    # A native app keeps the new refresh token itself; the web app gets it
    # as a cookie only.
    tokens = {"refresh_token": next_refresh_token} if is_native_client() else {}
    response, status = get_message("auth_refresh_success", access_token=access_token, **tokens)

    if not is_native_client():
        set_auth_cookie(response, "access_token", access_token, max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60)
        set_auth_cookie(response, "refresh_token", next_refresh_token, max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60)
    return response, status


@auth_bp.route("/api/auth/logout", methods=["POST"])
@api.validate(
    resp=Response(HTTP_200=SuccessResponse),
    tags=["auth"],
)
def api_logout():
    """Logout: ends this device's sign-in, and only that one.

    The sign-in the presented refresh token belongs to ends: its refresh tokens are deleted and its access tokens stop
    at once. The other devices stay signed in. ``{"everywhere": true}`` in the body ends every sign-in of the user on
    every device, as after a password change. A native app sends its refresh token in the body; the web app sends
    nothing and is identified by its cookies (when both come, the cookie wins). The answer is always 200, with no token
    or an unknown or expired one too, and both cookies are cleared.
    """
    # A native app has no cookies: it sends its refresh token in the body. Only a non-empty string is a token: a JSON
    # object there would reach the database as a query operator ({"$ne": null} deleted someone else's row).
    body = request.get_json(silent=True)
    body_token = body.get("refresh_token") if isinstance(body, dict) else None
    refresh_token = request.cookies.get("refresh_token") or body_token
    if not (isinstance(refresh_token, str) and refresh_token):
        refresh_token = None
    everywhere = isinstance(body, dict) and body.get("everywhere") is True

    # Must see patched app.db in tests
    from web.security import get_token_from_request, verify_token

    record = None
    if refresh_token:
        record = app.db["refresh_tokens"].find_one({"token_hash": refresh_token_hash(refresh_token)})
    access = verify_token(get_token_from_request(), "access")
    if everywhere:
        owner = (record or verify_token(refresh_token, "refresh") or access or {}).get("username")
        if owner:
            revoke_user_sessions(owner)
            revoke_push_subscriptions(owner)
    else:
        if record:
            end_session(record.get("family") or record.get("jti"))
            app.db["refresh_tokens"].delete_one({"_id": record["_id"]})
        if access and access.get("sid"):
            end_session(access["sid"])
        # This browser's push subscription goes with its sign-in, when the app names it (it knows its own endpoint, the
        # server does not link a subscription to a session). Only the signed-out person's own row is touched.
        owner = (record or access or {}).get("username")
        endpoint = body.get("push_endpoint") if isinstance(body, dict) else None
        if owner and isinstance(endpoint, str) and endpoint:
            app.db["push_subscriptions"].delete_one({"endpoint": endpoint, "username": owner})

    response, status = get_message("auth_logout_success")
    response.set_cookie("access_token", "", max_age=0)
    response.set_cookie("refresh_token", "", max_age=0)
    # The browser drops its HTTP cache for this site, where the pet photos are kept for a year (private, immutable).
    # "storage" is deliberately not sent: it would also wipe the app's own local data, including doses still waiting
    # to be sent, and that queue has to survive a sign-out.
    response.headers["Clear-Site-Data"] = '"cache"'

    return response, status


@auth_bp.route("/api/auth/session", methods=["GET"])
@login_required
@api.validate(
    resp=Response(HTTP_200=AuthSessionResponse, HTTP_401=ErrorResponse),
    tags=["auth"],
)
def api_session():
    """Return the identity behind the current access token (cookie or Bearer).

    With an expired access cookie and a live refresh cookie the session is renewed on the way and new cookies come with the answer, so for the web app a 401 here means the refresh token is gone too. A native app (Bearer) gets 401 as soon as its access token expires: call /api/auth/refresh.

    This is the SPA's only auth probe. It used to infer "am I signed
    in?" from GET /api/pets, which conflated a cold cache, a failed
    data fetch and a dead session — so a 500 on the pet roster looked
    exactly like a logout. A dedicated endpoint means a 401 here is the
    single, unambiguous signal that the session is gone.
    """
    # @login_required already guarantees request.current_user is set.
    username, _ = get_current_user()

    from web.security import is_admin as is_admin_check

    return jsonify({"username": username, "is_admin": is_admin_check(username)}), 200


@auth_bp.route("/api/auth/session-status", methods=["GET"])
@api.validate(
    resp=Response(HTTP_200=AuthSessionStatusResponse),
    tags=["auth"],
)
def api_session_status():
    """Return current session status without emitting 401 on cold unauthenticated boot.

    Checks the current access cookie or Bearer token and, for browser cookies with a valid
    refresh cookie, silently rotates the cookies in place and returns the signed-in identity.
    When no active session exists, responds with HTTP 200 and ``authenticated: false`` so the
    browser does not log a red 401 network error on the sign-in screen.
    """
    from web.security import (
        _bearer_sent,
        get_token_from_request,
        is_active_user,
        is_admin as is_admin_check,
        session_is_open,
        try_refresh_access_token,
        verify_token,
    )

    token = get_token_from_request()
    payload = None
    new_token = new_refresh_token = None

    if token:
        payload = verify_token(token, "access")
        if payload and not session_is_open(payload.get("sid")):
            payload = None

    if not payload and not _bearer_sent():
        renewed = try_refresh_access_token()
        new_token, new_refresh_token = renewed if renewed else (None, None)
        if new_token:
            payload = verify_token(new_token, "access")
            if not payload:
                new_token = None

    if not payload or not is_active_user(payload.get("username"), payload.get("iat")):
        return jsonify({"authenticated": False, "username": None, "is_admin": False}), 200

    username = payload.get("username")
    response = make_response(
        jsonify({"authenticated": True, "username": username, "is_admin": is_admin_check(username)}),
        200,
    )
    if new_token:
        set_auth_cookie(
            response,
            "access_token",
            new_token,
            max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )
        set_auth_cookie(
            response,
            "refresh_token",
            new_refresh_token,
            max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        )
    return response


@auth_bp.route("/api/auth/check-admin", methods=["GET"])
@login_required
@api.validate(
    resp=Response(HTTP_200=AdminStatusResponse),
    tags=["auth"],
)
def check_admin():
    """Check if current user is admin (returns 200 with is_admin, no 403).

    Always answers, admin or not, so the app can hide the admin screens without guessing and without the sign-in screen treating a 403 as a broken session.
    """
    try:
        # @login_required already guarantees request.current_user is set.
        username, _ = get_current_user()

        # Use shared is_admin helper for consistency
        from web.security import is_admin as is_admin_check

        is_admin_flag = is_admin_check(username)

        return jsonify({"is_admin": is_admin_flag}), 200
    except Exception as e:
        logger.error(
            f"Error checking admin status: user={getattr(request, 'current_user', None)}, error={e}",
            exc_info=True,
        )
        return jsonify({"is_admin": False}), 200  # Return false instead of error
