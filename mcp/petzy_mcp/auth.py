"""Доступ к MCP Petzy: личный токен (ptz_...) или OAuth 2.1 токен (ptz_oa_...) в заголовке Authorization.

Токен только проходит через сервер: его не хранят, не пишут в журнал и не возвращают в ответе.
"""

import re

OAUTH_TOKEN_PREFIX = "ptz_oa_"
TOKEN_PATTERN = re.compile(r"ptz_[A-Za-z0-9_-]+")

MISSING_TOKEN_TEXT = (
    "Нужен доступ Petzy: подключите ассистента через OAuth 2.1 или передайте личный токен ptz_ "
    "из раздела «Доступ для ассистентов» в заголовке Authorization"
)
MALFORMED_TOKEN_TEXT = (
    "Токен доступа Petzy начинается с ptz_ (или ptz_oa_ для OAuth 2.1). "
    "Переподключите ассистента или скопируйте токен из раздела «Доступ для ассистентов» целиком"
)


class TokenError(ValueError):
    """Заголовок Authorization не годится: код для ответа и текст для человека. Сам токен в текст не попадает."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def is_token(value: str) -> bool:
    """Похоже ли значение на токен Petzy (личный или OAuth 2.1)."""
    return TOKEN_PATTERN.fullmatch(value) is not None


def is_oauth_token(value: str) -> bool:
    """Похоже ли значение на OAuth 2.1 access token Petzy (ptz_oa_...)."""
    return value.startswith(OAUTH_TOKEN_PREFIX) and len(value) > len(OAUTH_TOKEN_PREFIX) and is_token(value)


def bearer_value(authorization: str | None) -> str | None:
    """Всё после схемы Bearer в заголовке Authorization, или None, если заголовка нет или схема другая.

    Схема читается без учёта регистра, как того требует RFC 7235. Само значение здесь не проверяется.
    """
    if not authorization:
        return None
    scheme, _, value = authorization.partition(" ")
    if scheme.lower() != "bearer":
        return None
    return value


def personal_token(authorization: str | None) -> str:
    """Токен доступа (личный или OAuth 2.1) из заголовка Authorization. Иначе бросает TokenError."""
    value = bearer_value(authorization)
    if value is None:
        raise TokenError("token_missing", MISSING_TOKEN_TEXT)
    if not is_token(value):
        raise TokenError("token_malformed", MALFORMED_TOKEN_TEXT)
    return value
