"""Sharing is an invitation the other person accepts, and they can leave."""

from datetime import datetime, timezone

import pytest

from web.security import create_access_token


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def anna(mock_db):
    mock_db["users"].insert_one(
        {"username": "anna", "password_hash": "x", "is_active": True, "created_at": datetime.now(timezone.utc)}
    )
    return create_access_token("anna")


def _invite(client, owner_token, pet_id, username="anna"):
    return client.post(f"/api/pets/{pet_id}/share", json={"username": username}, headers=_auth(owner_token))


def _pet_ids(client, token):
    return [p["_id"] for p in client.get("/api/pets", headers=_auth(token)).get_json()["pets"]]


def test_an_invited_user_sees_nothing_until_they_accept(client, regular_user_token, test_pet, anna):
    pet_id = str(test_pet["_id"])
    assert _invite(client, regular_user_token, pet_id).status_code == 200
    assert pet_id not in _pet_ids(client, anna)
    assert client.get(f"/api/history/timeline?pet_id={pet_id}", headers=_auth(anna)).status_code in (403, 404)

    invites = client.get("/api/pets/invites", headers=_auth(anna)).get_json()["invites"]
    assert [(i["pet_id"], i["owner"]) for i in invites] == [(pet_id, "testuser")]

    assert client.post(f"/api/pets/{pet_id}/invite/accept", headers=_auth(anna)).status_code == 200
    assert pet_id in _pet_ids(client, anna)
    assert client.get("/api/pets/invites", headers=_auth(anna)).get_json()["invites"] == []


def test_invites_include_owner_display_name(client, mock_db, regular_user_token, test_pet, anna):
    pet_id = str(test_pet["_id"])
    mock_db["users"].update_one({"username": "testuser"}, {"$set": {"full_name": "Ольга"}})
    assert _invite(client, regular_user_token, pet_id).status_code == 200

    invites = client.get("/api/pets/invites", headers=_auth(anna)).get_json()["invites"]
    assert invites[0]["owner"] == "testuser"
    assert invites[0]["owner_name"] == "Ольга"

    mock_db["users"].update_one({"username": "testuser"}, {"$set": {"full_name": "   "}})
    invites_blank = client.get("/api/pets/invites", headers=_auth(anna)).get_json()["invites"]
    assert invites_blank[0]["owner_name"] is None


def test_a_declined_invite_gives_no_access(client, mock_db, regular_user_token, test_pet, anna):
    pet_id = str(test_pet["_id"])
    _invite(client, regular_user_token, pet_id)
    assert client.post(f"/api/pets/{pet_id}/invite/decline", headers=_auth(anna)).status_code == 200
    pet = mock_db["pets"].find_one({"_id": test_pet["_id"]})
    assert "anna" not in pet.get("shared_with", []) and "anna" not in pet.get("share_invites", [])


def test_nobody_accepts_an_invite_that_is_not_theirs(client, regular_user_token, test_pet, anna, mock_db):
    pet_id = str(test_pet["_id"])
    # No invite for anna at all.
    assert client.post(f"/api/pets/{pet_id}/invite/accept", headers=_auth(anna)).status_code == 404
    assert "anna" not in mock_db["pets"].find_one({"_id": test_pet["_id"]}).get("shared_with", [])


def test_the_owner_can_take_an_invite_back(client, mock_db, regular_user_token, test_pet, anna):
    pet_id = str(test_pet["_id"])
    _invite(client, regular_user_token, pet_id)
    assert client.delete(f"/api/pets/{pet_id}/share/anna", headers=_auth(regular_user_token)).status_code == 200
    assert client.post(f"/api/pets/{pet_id}/invite/accept", headers=_auth(anna)).status_code == 404


def test_a_link_to_the_card_is_the_owner_s_to_give(client, regular_user_token, test_pet, anna):
    """A co-owner reads the card already; the link hands it to anyone with the address, so it is
    the owner's alone. Revoking stays open to either of them: that is the safety valve."""
    pet_id = str(test_pet["_id"])
    _invite(client, regular_user_token, pet_id)
    client.post(f"/api/pets/{pet_id}/invite/accept", headers=_auth(anna))
    made = client.post(f"/api/pets/{pet_id}/medical-card/shares", json={"days": 7}, headers=_auth(regular_user_token))
    assert made.status_code == 201
    refused = client.post(f"/api/pets/{pet_id}/medical-card/shares", json={"days": 7}, headers=_auth(anna))
    assert refused.status_code == 403, refused.get_json()
    # The one the owner made is in reach of both, and so is taking it down.
    shares = client.get(f"/api/pets/{pet_id}/medical-card/shares", headers=_auth(anna)).get_json()["shares"]
    assert [s["id"] for s in shares] == [made.get_json()["share"]["id"]]
    assert (
        client.delete(
            f"/api/pets/{pet_id}/medical-card/shares/{made.get_json()['share']['id']}", headers=_auth(anna)
        ).status_code
        == 200
    )


def test_a_member_can_leave(client, regular_user_token, test_pet, anna):
    pet_id = str(test_pet["_id"])
    _invite(client, regular_user_token, pet_id)
    client.post(f"/api/pets/{pet_id}/invite/accept", headers=_auth(anna))
    assert client.post(f"/api/pets/{pet_id}/leave", headers=_auth(anna)).status_code == 200
    assert pet_id not in _pet_ids(client, anna)
    # The owner can't "leave" their own pet this way.
    assert client.post(f"/api/pets/{pet_id}/leave", headers=_auth(regular_user_token)).status_code == 404


def test_only_the_owner_sees_who_is_invited(client, mock_db, regular_user_token, test_pet, anna):
    pet_id = str(test_pet["_id"])
    mock_db["users"].insert_one({"username": "boris", "password_hash": "x", "is_active": True})
    _invite(client, regular_user_token, pet_id)
    client.post(f"/api/pets/{pet_id}/invite/accept", headers=_auth(anna))
    _invite(client, regular_user_token, pet_id, "boris")
    owner_view = next(p for p in client.get("/api/pets", headers=_auth(regular_user_token)).get_json()["pets"])
    assert owner_view["share_invites"] == ["boris"]
    anna_view = next(p for p in client.get("/api/pets", headers=_auth(anna)).get_json()["pets"])
    assert "share_invites" not in anna_view or not anna_view["share_invites"]


def test_an_invite_does_not_put_you_in_the_senders_circle(client, regular_user_token, test_pet, anna, mock_db):
    """Before accepting, the invited user's custom types stay invisible to the sender."""
    mock_db["event_types"].insert_one(
        {
            "key": "anna_walk",
            "label": "Прогулка Анны",
            "icon": "paw",
            "color": "blue",
            "fields": [],
            "is_builtin": False,
            "created_by": "anna",
        }
    )
    _invite(client, regular_user_token, str(test_pet["_id"]))
    keys = [
        t["key"] for t in client.get("/api/event-types", headers=_auth(regular_user_token)).get_json()["event_types"]
    ]
    assert "anna_walk" not in keys


def test_a_refused_invitation_keeps_the_others(client, mock_db, regular_user_token, test_pet, anna):
    """One refusal out of three must not take the other two with it, and must say whose it was.

    What the client keys on is the refusal's code, not only its words: «уже есть
    доступ» is not something to retry, while «пользователь отключён» is a
    different thing to tell the person.
    """
    pet_id = str(test_pet["_id"])
    mock_db["users"].insert_one({"username": "boris", "password_hash": "x", "is_active": True})
    mock_db["users"].insert_one({"username": "family", "password_hash": "x", "is_active": True})
    # anna is already a member: inviting her again is refused.
    mock_db["pets"].update_one({"_id": test_pet["_id"]}, {"$set": {"shared_with": ["anna"]}})

    refused = _invite(client, regular_user_token, pet_id, "anna")
    assert refused.status_code == 422
    assert refused.get_json()["code"] == "validation_error_already_shared"

    # The two that follow still go out.
    assert _invite(client, regular_user_token, pet_id, "family").status_code == 200
    assert _invite(client, regular_user_token, pet_id, "boris").status_code == 200

    pet = mock_db["pets"].find_one({"_id": test_pet["_id"]})
    assert sorted(pet["share_invites"]) == ["boris", "family"]


def test_a_standing_invitation_is_refused_with_a_code_the_client_can_tell(
    client, mock_db, regular_user_token, test_pet, anna
):
    pet_id = str(test_pet["_id"])
    mock_db["pets"].update_one({"_id": test_pet["_id"]}, {"$set": {"share_invites": ["anna"]}})

    refused = _invite(client, regular_user_token, pet_id, "anna")
    assert refused.status_code == 422
    assert refused.get_json()["code"] == "share_already_invited"
