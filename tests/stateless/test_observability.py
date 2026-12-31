"""Sentry stays off without a DSN, and never gets cookies, tokens or passwords."""

from web.observability import FILTERED, init_sentry, scrub_event, scrub_log


def test_off_without_a_dsn(monkeypatch):
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    assert init_sentry("web") is False


def test_secrets_are_taken_out_of_a_request():
    event = {
        "request": {
            "url": "https://petzy.duckdns.org/api/auth/login",
            "cookies": {"refresh_token": "r", "access_token": "a"},
            "headers": {"Authorization": "Bearer x", "Cookie": "a=b", "User-Agent": "Safari"},
            "data": {
                "username": "vera",
                "password": "kotik-2026",
                "nested": {"refresh_token": "r", "keys": {"p256dh": "k", "auth": "s"}},
                "items": [{"new_password": "x"}],
            },
            "query_string": "token=abc&x=1",
        }
    }
    request = scrub_event(event)["request"]
    assert "cookies" not in request
    assert request["headers"]["Authorization"] == FILTERED and request["headers"]["Cookie"] == FILTERED
    assert request["headers"]["User-Agent"] == "Safari"
    assert request["data"]["username"] == "vera"
    assert request["data"]["password"] == FILTERED
    assert request["data"]["nested"]["refresh_token"] == FILTERED
    assert request["data"]["nested"]["keys"] == FILTERED
    assert request["data"]["items"][0]["new_password"] == FILTERED
    assert request["query_string"] == FILTERED


def test_an_event_without_a_request_passes():
    assert scrub_event({"message": "x"}) == {"message": "x"}


def test_frame_variables_extra_and_breadcrumbs_are_scrubbed():
    event = {
        "exception": {"values": [{"stacktrace": {"frames": [{"vars": {"password": "p", "username": "vera"}}]}}]},
        "extra": {"refresh_token": "r"},
        "breadcrumbs": {"values": [{"data": {"authorization": "Bearer x", "url": "/api/pets"}}]},
    }
    scrubbed = scrub_event(event)
    assert scrubbed["exception"]["values"][0]["stacktrace"]["frames"][0]["vars"] == {
        "password": FILTERED,
        "username": "vera",
    }
    assert scrubbed["extra"]["refresh_token"] == FILTERED
    assert scrubbed["breadcrumbs"]["values"][0]["data"] == {"authorization": FILTERED, "url": "/api/pets"}


def test_the_secret_of_a_card_link_is_taken_out_of_every_address():
    secret = "DNHuHdJ7ipxTQsZ_jknR4KQL9bE7Jx0rV8"
    event = {
        "transaction": f"/share/medical/{secret}",
        "request": {"url": f"https://petzy.example/api/shared/medical-card/{secret}/pdf?tz=Asia/Almaty"},
        "breadcrumbs": {
            "values": [
                {
                    "message": f"GET /api/shared/medical-card/{secret}",
                    "data": {"url": f"/api/shared/medical-card/{secret}"},
                },
                {"message": "navigation", "data": {"to": f"/share/medical/{secret}"}},
            ]
        },
    }
    scrubbed = scrub_event(event)
    assert secret not in str(scrubbed)
    assert scrubbed["request"]["url"].endswith(f"/api/shared/medical-card/{FILTERED}/pdf?tz=Asia/Almaty")
    assert scrubbed["transaction"] == f"/share/medical/{FILTERED}"


def test_a_malformed_dsn_turns_sentry_off_instead_of_taking_the_app_down(monkeypatch):
    """A DSN pasted with its first letter lost («ttps://…») must not stop the server from starting."""
    from web.observability import init_sentry

    monkeypatch.setenv("SENTRY_DSN", "ttps://abc@o1.ingest.de.sentry.io/2")
    assert init_sentry("web") is False


def _log(severity_number, body, attributes=None):
    """A log record as the SDK hands it to before_send_log (OpenTelemetry numbers: INFO is 9, WARNING 13)."""
    return {
        "severity_text": "info",
        "severity_number": severity_number,
        "body": body,
        "attributes": attributes or {},
        "time_unix_nano": 0,
        "trace_id": None,
        "span_id": None,
    }


def test_sentry_logs_keep_warnings_and_errors_and_drop_info():
    assert scrub_log(_log(9, "Pet updated: id=1")) is None
    assert scrub_log(_log(5, "debug line")) is None
    assert scrub_log(_log(13, "webpush failed"))["body"] == "webpush failed"
    assert scrub_log(_log(17, "Unhandled exception")) is not None


def test_a_link_secret_is_taken_out_of_a_sentry_log():
    secret = "DNHuHdJ7ipxTQsZ_jknR4KQL9bE7Jx0rV8"
    log = scrub_log(
        _log(
            13,
            f"GET /api/shared/medical-card/{secret}/pdf failed",
            {"url": f"/share/medical/{secret}", "password": "kotik-2026", "pet_id": "65a1"},
        )
    )
    assert secret not in str(log)
    assert log["body"] == f"GET /api/shared/medical-card/{FILTERED}/pdf failed"
    assert log["attributes"] == {"url": f"/share/medical/{FILTERED}", "password": FILTERED, "pet_id": "65a1"}


def test_sentry_is_started_with_the_log_filter_and_without_bodies_or_locals(monkeypatch):
    """init_sentry wires the log filter and the no-bodies, no-locals settings: dropping one of them fails here."""
    import sentry_sdk

    started = {}
    monkeypatch.setenv("SENTRY_DSN", "https://public@o1.ingest.sentry.io/2")
    monkeypatch.setattr(sentry_sdk, "init", lambda **options: started.update(options))
    monkeypatch.setattr(sentry_sdk, "set_tag", lambda *args, **kwargs: None)
    assert init_sentry("web") is True
    assert started["enable_logs"] is True
    assert started["before_send_log"] is scrub_log
    assert started["max_request_body_size"] == "never"
    assert started["include_local_variables"] is False


def test_sentry_sampling_defaults_avoid_continuous_profiling(monkeypatch):
    import sentry_sdk

    started = {}
    monkeypatch.setenv("SENTRY_DSN", "https://public@o1.ingest.sentry.io/2")
    monkeypatch.delenv("SENTRY_TRACES_SAMPLE_RATE", raising=False)
    monkeypatch.delenv("SENTRY_PROFILE_SAMPLE_RATE", raising=False)
    monkeypatch.setattr(sentry_sdk, "init", lambda **options: started.update(options))
    monkeypatch.setattr(sentry_sdk, "set_tag", lambda *args, **kwargs: None)
    assert init_sentry("web") is True
    assert started["traces_sample_rate"] == 0.1
    assert started["profile_session_sample_rate"] == 0.0

    started.clear()
    monkeypatch.setenv("SENTRY_TRACES_SAMPLE_RATE", "0.25")
    monkeypatch.setenv("SENTRY_PROFILE_SAMPLE_RATE", "0.05")
    assert init_sentry("web") is True
    assert started["traces_sample_rate"] == 0.25
    assert started["profile_session_sample_rate"] == 0.05
