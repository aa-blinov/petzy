"""Pytest configuration and fixtures."""

import copy
import os
import bcrypt
from datetime import datetime, timedelta, timezone
from unittest.mock import patch, MagicMock
from uuid import uuid4

import boto3
import jwt
import pytest
from moto import mock_aws
from moto.s3.models import s3_backends
from mongomock import MongoClient

from web.builtin_event_types import seed_builtin_event_types

# Use minimum bcrypt cost factor in tests (~275x faster, still exercises real bcrypt).
_orig_bcrypt_gensalt = bcrypt.gensalt


def _fast_bcrypt_gensalt(rounds: int = 12, prefix: bytes = b"2b") -> bytes:
    return _orig_bcrypt_gensalt(rounds=min(rounds, 4), prefix=prefix)


bcrypt.gensalt = _fast_bcrypt_gensalt

# Set test environment variables before importing app
os.environ["FLASK_SECRET_KEY"] = "test-secret-key"
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-for-the-test-suite-only"
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD_HASH"] = bcrypt.hashpw("admin123".encode(), bcrypt.gensalt()).decode()
os.environ["MONGO_USER"] = "test_user"
os.environ["MONGO_PASS"] = "test_pass"
os.environ["MONGO_HOST"] = "localhost"
os.environ["MONGO_PORT"] = "27017"
os.environ["MONGO_DB"] = "test_db"
# Use memory storage for Flask-Limiter in tests
os.environ["RATELIMIT_STORAGE_URI"] = "memory://"
# Object storage: every test runs against moto's in-memory S3 (the
# s3_storage fixture below). An amazonaws endpoint so moto intercepts it;
# dummy credentials so nothing can reach a real bucket.
os.environ["S3_ENDPOINT"] = "https://s3.us-east-1.amazonaws.com"
os.environ["S3_REGION"] = "us-east-1"
os.environ["S3_BUCKET"] = "petzy-test"
os.environ["S3_KEY_ID"] = "testing"
os.environ["S3_SECRET_KEY"] = "testing"
os.environ["AWS_ACCESS_KEY_ID"] = "testing"
os.environ["AWS_SECRET_ACCESS_KEY"] = "testing"

# Create mock database and patch before importing app
_mock_client = MongoClient()
_mock_db = _mock_client["test_db"]
_TEST_MONGO_CLIENT = MongoClient()

# Pre-compute builtin event-type seed docs once per worker session.
_seed_scratch = _TEST_MONGO_CLIENT["_seed_event_types"]
seed_builtin_event_types(_seed_scratch)
_BUILTIN_EVENT_TYPE_DOCS = [
    {k: copy.deepcopy(v) for k, v in doc.items() if k != "_id"} for doc in _seed_scratch["event_types"].find({})
]
_TEST_MONGO_CLIENT.drop_database("_seed_event_types")

# Keep one moto S3 mock active for the whole worker session instead of recreating it per test.
_S3_MOCK = mock_aws()
_S3_MOCK.start()
_S3_BUCKET = os.environ["S3_BUCKET"]
_S3_CLIENT = boto3.client("s3", region_name="us-east-1")
_S3_CLIENT.create_bucket(Bucket=_S3_BUCKET)


def pytest_sessionfinish(session, exitstatus):
    _S3_MOCK.stop()


# The import itself reaches for S3: web.app sets the bucket's CORS rules at startup, and it runs before any fixture.
# With the session mock already started above, that call stays strictly in memory.
with patch("web.db.db", _mock_db), patch("web.db.client", _mock_client), patch("gridfs.GridFS", MagicMock):
    from web.app import app
    from web.security import create_access_token


@pytest.fixture(autouse=True)
def clean_rate_limits():
    """Start every test with the request counters at zero.

    The limiter counts per process and its memory store is shared by every test in it, so a test
    that makes several deletion requests used to push the next one over a limit that has nothing
    to do with it, and the failure landed on whichever test ran after. Deletion itself is not
    rate-limited in production for a reason; the count here is an artefact of running many tests
    in one process.
    """
    from web.app import limiter

    limiter.reset()
    yield
    limiter.reset()


def _reset_s3_bucket() -> None:
    backend = s3_backends["123456789012"]["global"]
    bucket = backend.buckets.get(_S3_BUCKET)
    if (
        len(backend.buckets) == 1
        and bucket is not None
        and not bucket.is_versioned
        and not bucket.versioning_status
        and not bucket.cors
        and not bucket.policy
    ):
        bucket.keys.clear()
        bucket.multiparts.clear()
    else:
        backend.reset()
        _S3_CLIENT.create_bucket(Bucket=_S3_BUCKET)


@pytest.fixture(autouse=True)
def s3_storage():
    """A fresh, empty in-memory bucket for every test."""
    from web import storage

    storage.reset_client()
    _reset_s3_bucket()
    try:
        yield _S3_CLIENT
    finally:
        storage.reset_client()
        _reset_s3_bucket()


@pytest.fixture(scope="function")
def mock_db():
    """Create a mock MongoDB database for testing."""
    _TEST_MONGO_CLIENT.drop_database("test_db")
    mock_db = _TEST_MONGO_CLIENT["test_db"]

    # Patch the db module and GridFS
    with (
        patch("web.db.db", mock_db),
        patch("web.app.db", mock_db),
        patch("web.security.db", mock_db),
        patch("web.app.fs", MagicMock()),
    ):
        # Populate the event-type registry the same way production does at
        # startup, so every test sees the eight builtin types available.
        if _BUILTIN_EVENT_TYPE_DOCS:
            mock_db["event_types"].insert_many([copy.deepcopy(doc) for doc in _BUILTIN_EVENT_TYPE_DOCS])

        # Create default admin user
        admin_password_hash = os.environ["ADMIN_PASSWORD_HASH"]
        mock_db["users"].insert_one(
            {
                "username": "admin",
                "password_hash": admin_password_hash,
                "full_name": "Administrator",
                "email": "",
                "created_at": datetime.now(timezone.utc),
                "created_by": "system",
                "is_active": True,
            }
        )

        yield mock_db

        # Cleanup
        _TEST_MONGO_CLIENT.drop_database("test_db")


@pytest.fixture(scope="function")
def client(mock_db):
    """Create a Flask test client."""
    app.config["TESTING"] = True
    app.config["WTF_CSRF_ENABLED"] = False

    with app.test_client() as client:
        yield client


class _AnyDatetimeIsInstance(type):
    """``isinstance(value, FrozenDatetime)`` answers for every real datetime, as ``isinstance(value, datetime)`` does.

    The patched name stands in for ``datetime`` inside a module, and that module still checks values read from the
    database with ``isinstance(..., datetime)``. Those values are plain datetimes, not instances of the subclass.
    """

    def __instancecheck__(cls, value):
        return isinstance(value, datetime)


@pytest.fixture
def frozen_clock(monkeypatch):
    """Stop the server's clock at one instant, in the modules that judge «now» for a request.

    Call the returned function with an aware UTC instant. ``now()`` without a zone then reads that instant as the
    server's own clock (UTC, as in production), and ``now(zone)`` reads it on that zone's clock. Everything else about
    ``datetime`` is left alone.
    """
    import web.helpers as helpers
    import web.medications as medications
    import web.schemas as schemas

    def freeze(instant_utc: datetime):
        class FrozenDatetime(datetime, metaclass=_AnyDatetimeIsInstance):
            @classmethod
            def now(cls, tz=None):
                return instant_utc.astimezone(tz) if tz else instant_utc.replace(tzinfo=None)

        for module in (helpers, medications, schemas):
            monkeypatch.setattr(module, "datetime", FrozenDatetime)

    return freeze


@pytest.fixture
def admin_token():
    """Create a valid access token for admin user."""
    return create_access_token("admin")


@pytest.fixture
def admin_refresh_token(mock_db):
    """Create a valid refresh token for admin user."""
    # Need to use mock_db context, so create token manually
    from web.security import JWT_SECRET_KEY, REFRESH_TOKEN_EXPIRE_DAYS

    expire = datetime.now(timezone.utc) + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    jti = uuid4().hex
    payload = {"username": "admin", "exp": expire, "type": "refresh", "jti": jti}
    token = jwt.encode(payload, JWT_SECRET_KEY, algorithm="HS256")

    # Store in database, as its hash: the token itself is never stored
    from web.app import db
    from web.db import refresh_token_hash

    db["refresh_tokens"].insert_one(
        {
            "jti": jti,
            "token_hash": refresh_token_hash(token),
            "username": "admin",
            "created_at": datetime.now(timezone.utc),
            "expires_at": expire,
        }
    )

    return token


_PASSWORD_HASHES: dict[bytes, str] = {}


def password_hash_for(password: bytes) -> str:
    """A bcrypt hash for a user document a test puts into the database.

    One hash per password, not one per test: bcrypt costs 0.18s, and nothing here
    checks that two users with the same password got different salts. A test that
    needs a fresh hash for a real security reason should say so and compute it.
    """
    if password not in _PASSWORD_HASHES:
        _PASSWORD_HASHES[password] = bcrypt.hashpw(password, bcrypt.gensalt()).decode()
    return _PASSWORD_HASHES[password]


_TEST_PASSWORD_HASH = bcrypt.hashpw("user123".encode(), bcrypt.gensalt()).decode()


@pytest.fixture
def regular_user(mock_db):
    """Create a regular test user."""
    password_hash = _TEST_PASSWORD_HASH
    user_data = {
        "username": "testuser",
        "password_hash": password_hash,
        "full_name": "Test User",
        "email": "test@example.com",
        "created_at": datetime.now(timezone.utc),
        "created_by": "admin",
        "is_active": True,
    }
    mock_db["users"].insert_one(user_data)
    return user_data


@pytest.fixture
def regular_user_token(regular_user):
    """Create a valid access token for regular user."""
    return create_access_token(regular_user["username"])


@pytest.fixture
def test_pet(mock_db, regular_user):
    """Create a test pet owned by regular user."""
    pet_data = {
        "name": "Test Cat",
        "breed": "Persian",
        "birth_date": datetime(2020, 1, 1),
        "gender": "Male",
        "owner": regular_user["username"],
        "shared_with": [],
        "created_at": datetime.now(timezone.utc),
        "created_by": regular_user["username"],
    }
    result = mock_db["pets"].insert_one(pet_data)
    pet_data["_id"] = result.inserted_id
    return pet_data


@pytest.fixture
def admin_pet(mock_db):
    """Create a test pet owned by admin."""
    pet_data = {
        "name": "Admin Cat",
        "breed": "Siamese",
        "birth_date": datetime(2019, 5, 15),
        "gender": "Female",
        "owner": "admin",
        "shared_with": [],
        "created_at": datetime.now(timezone.utc),
        "created_by": "admin",
    }
    result = mock_db["pets"].insert_one(pet_data)
    pet_data["_id"] = result.inserted_id
    return pet_data


@pytest.fixture
def auth_headers(admin_token):
    """Create authorization headers with access token."""
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture
def auth_cookies(admin_token, admin_refresh_token):
    """Create cookies with access and refresh tokens."""
    return {"access_token": admin_token, "refresh_token": admin_refresh_token}
