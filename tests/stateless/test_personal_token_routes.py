"""Which routes a personal access token or OAuth 2.1 token reaches, and with which scope.

The list lives in the decorators (``pat_allowed``). This file reads the marks back from the app, so a route that gains
or loses one changes what tokens can do, and that change has to be made here on purpose.
"""

import pytest

from web.app import app
from web.decorators import pat_allowed
from web.security import PAT_SCOPE_ATTR, PERSONAL_TOKEN_SCOPES

OPEN_TO_TOKENS = {
    # pets
    "pets.get_pets": "pets:read",
    "pets.get_pet": "pets:read",
    "pets.list_pet_invites": "pets:read",
    "pets.create_pet": "pets:write",
    "pets.update_pet": "pets:write",
    "pets.delete_pet": "pets:write",
    "pets.pet_deletion_impact": "pets:write",
    "pets.put_pet_form_defaults": "pets:write",
    "pets.put_pet_look": "pets:write",
    "pets.share_pet": "pets:write",
    "pets.unshare_pet": "pets:write",
    "pets.accept_pet_invite": "pets:write",
    "pets.decline_pet_invite": "pets:write",
    "pets.leave_pet": "pets:write",
    # event types
    "events.list_event_types": "pets:read",
    "events.create_event_type": "pets:write",
    "events.update_event_type": "pets:write",
    "events.delete_event_type": "pets:write",
    # events & history
    "events.create_event": "events:write",
    "events.update_event": "events:write",
    "events.delete_event": "events:write",
    "events.list_events": "history:read",
    "events.get_event": "history:read",
    "events.used_event_types": "history:read",
    "events.get_health_stats": "history:read",
    "events.get_history_timeline": "history:read",
    # medications
    "medications.get_medications": "medications:read",
    "medications.get_medication": "medications:read",
    "medications.get_upcoming_doses": "medications:read",
    "medications.get_medication_intakes": "medications:read",
    "medications.add_medication": "medications:write",
    "medications.update_medication": "medications:write",
    "medications.delete_medication": "medications:write",
    "medications.log_intake": "medications:write",
    "medications.restock_medication": "medications:write",
    "medications.update_intake": "medications:write",
    "medications.delete_intake": "medications:write",
    # medical card & profile
    "medical_card.get_medical_card": "medical:read",
    "medical_card.get_medical_alerts": "medical:read",
    "medical_card.put_medical_profile": "medical:write",
    "medical_card.put_visit_prep": "medical:write",
    # medical records & vaccine catalog
    "medical_records.list_medical_records": "medical:read",
    "medical_records.get_medical_record": "medical:read",
    "medical_records.known_places": "medical:read",
    "medical_records.create_medical_record": "medical:write",
    "medical_records.update_medical_record": "medical:write",
    "medical_records.delete_medical_record": "medical:write",
    "vaccines.get_catalog": "pets:read",
    # medical shares
    "medical_share.list_shares": "medical:read",
    "medical_share.create_share": "medical:write",
    "medical_share.revoke_share": "medical:write",
    # documents
    "documents.get_documents": "documents:read",
    "documents.get_document": "documents:read",
    "documents.get_document_download": "documents:read",
    "documents.update_document": "documents:write",
    "documents.delete_document": "documents:write",
}

# Management and OAuth consent endpoints: signed in with the login only, so none of them is marked.
MANAGEMENT = {
    "personal_tokens.create_personal_token": ("post", "/api/me/tokens"),
    "personal_tokens.list_personal_tokens": ("get", "/api/me/tokens"),
    "personal_tokens.revoke_personal_token": ("delete", "/api/me/tokens/{token_id}"),
    "oauth.list_oauth_grants": ("get", "/api/me/oauth/grants"),
    "oauth.revoke_oauth_grant": ("delete", "/api/me/oauth/grants/{grant_id}"),
    "oauth.authorize_info": ("get", "/api/oauth/authorize"),
    "oauth.authorize_decision": ("post", "/api/oauth/authorize"),
}


def _marked():
    return {
        endpoint: getattr(view, PAT_SCOPE_ATTR)
        for endpoint, view in app.view_functions.items()
        if getattr(view, PAT_SCOPE_ATTR, None)
    }


def test_exactly_the_marked_routes_are_open_to_a_token():
    assert _marked() == OPEN_TO_TOKENS


def test_each_scope_is_asked_for_by_some_route():
    assert set(OPEN_TO_TOKENS.values()) == set(PERSONAL_TOKEN_SCOPES)


@pytest.mark.parametrize("endpoint", sorted(MANAGEMENT))
def test_the_token_and_oauth_management_is_not_open_to_a_token(endpoint):
    assert endpoint in app.view_functions
    assert endpoint not in _marked()


def test_a_scope_that_does_not_exist_cannot_be_marked():
    with pytest.raises(ValueError):
        pat_allowed("admin:all")


def test_the_spec_names_the_scope_of_each_open_route(client):
    spec = client.get("/api/openapi.json").get_json()
    for (method, path), scope in [
        (("get", "/api/pets"), "pets:read"),
        (("post", "/api/pets"), "pets:write"),
        (("get", "/api/event-types"), "pets:read"),
        (("post", "/api/events"), "events:write"),
        (("get", "/api/history/timeline"), "history:read"),
        (("get", "/api/medications"), "medications:read"),
        (("post", "/api/medications"), "medications:write"),
        (("get", "/api/pets/{pet_id}/medical-card"), "medical:read"),
        (("put", "/api/pets/{pet_id}/medical-profile"), "medical:write"),
        (("get", "/api/documents"), "documents:read"),
        (("put", "/api/documents/{id}"), "documents:write"),
    ]:
        operation = spec["paths"][path][method]
        assert f"`{scope}`" in operation["description"], path
        assert operation["responses"]["429"]["description"].startswith("Ограничение: "), path


def test_the_spec_describes_the_token_management_and_the_bearer_form(client):
    spec = client.get("/api/openapi.json").get_json()
    for endpoint, (method, path) in {
        k: v for k, v in MANAGEMENT.items() if k.startswith(("personal_tokens.", "oauth.list_", "oauth.revoke_"))
    }.items():
        operation = spec["paths"][path][method]
        assert operation["tags"] == ["tokens"], endpoint
        assert operation["responses"]["401"]["description"], endpoint
    desc = spec["components"]["securitySchemes"]["bearerAuth"]["description"]
    assert "ptz_" in desc and "ptz_oa_" in desc
