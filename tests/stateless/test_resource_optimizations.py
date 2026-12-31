"""Regression tests for CPU and RAM optimizations across backend services."""

import os
import subprocess
import sys
import textwrap


def _base_env(**extra: str) -> dict[str, str]:
    env = dict(os.environ)
    env.update(
        {
            "MONGO_USER": "test",
            "MONGO_PASS": "test",
            "MONGO_HOST": "localhost",
            "MONGO_PORT": "27017",
            "MONGO_DB": "petzy_opt_test",
            "FLASK_SECRET_KEY": "test-secret",
            "JWT_SECRET_KEY": "test-jwt-secret-key-for-resource-tests",
            "ADMIN_USERNAME": "admin",
            "ADMIN_PASSWORD_HASH": "$2b$12$dummyhashforCIplaceholdervalueXXXXXXXXXXXXXXXXXXXXX",
            "RATELIMIT_STORAGE_URI": "memory://",
        }
    )
    env.update(extra)
    return env


def test_reminders_import_stays_lean():
    """Importing the reminders entrypoint must not pull in Flask, web.app, or heavy media/storage libs."""
    code = textwrap.dedent(
        """
        import sys
        import scripts.send_medication_reminders  # noqa: F401
        forbidden = ('flask', 'web.app', 'PIL', 'pillow_heif', 'boto3', 'botocore', 'fpdf', 'pywebpush', 'sentry_sdk')
        loaded = [m for m in forbidden if any(k == m or k.startswith(m + '.') for k in sys.modules)]
        assert not loaded, f'Heavy modules loaded by reminders: {loaded}'
        """
    )
    result = subprocess.run([sys.executable, "-c", code], env=_base_env(), capture_output=True, text=True)
    assert result.returncode == 0, result.stderr or result.stdout


def test_web_app_import_defers_heavy_libs_and_openapi_spec():
    """With bootstrap already done, importing web.app must defer boto3, Pillow, pywebpush, fpdf, and OpenAPI generation."""
    code = textwrap.dedent(
        """
        import sys
        import web.app as m
        forbidden = ('boto3', 'botocore', 'PIL', 'pillow_heif', 'pywebpush', 'fpdf', 'fontTools')
        loaded = [mod for mod in forbidden if any(k == mod or k.startswith(mod + '.') for k in sys.modules)]
        assert not loaded, f'Heavy modules loaded eagerly by web.app: {loaded}'
        assert not hasattr(m.api, '_spec'), 'OpenAPI spec was built eagerly at import time'
        assert 'apidoc' not in m.app.view_functions
        with m.app.test_client() as c:
            resp = c.get('/api/openapi.json')
            assert resp.status_code == 200
            data = resp.get_json()
            assert data['openapi'] == '3.0.3'
            assert '/api/pets' in data['paths']
            assert hasattr(m.api, '_spec'), 'OpenAPI spec was not cached after first request'
        """
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        env=_base_env(PETZY_BOOTSTRAP_DONE="1"),
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr or result.stdout


def test_mongo_pool_config_is_bounded_and_lazy():
    from web.db import MONGO_POOL_CONFIG

    assert MONGO_POOL_CONFIG["minPoolSize"] == 0
    assert MONGO_POOL_CONFIG["maxPoolSize"] <= 15
    assert MONGO_POOL_CONFIG["heartbeatFrequencyMS"] >= 30000
    assert MONGO_POOL_CONFIG["connect"] is False
