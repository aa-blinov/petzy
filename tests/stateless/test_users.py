"""Tests for user management endpoints (admin only)."""

import pytest
from datetime import datetime, timezone
import bcrypt
from tests.conftest import password_hash_for


@pytest.mark.admin
class TestUserManagement:
    """Test user management endpoints."""

    def test_get_users_requires_admin(self, client, regular_user_token):
        """Test that getting users requires admin privileges."""
        response = client.get("/api/users", headers={"Authorization": f"Bearer {regular_user_token}"})

        assert response.status_code == 403
        data = response.get_json()
        assert "error" in data

    def test_get_users_success(self, client, mock_db, auth_headers):
        """Test getting list of users as admin."""
        # Create a test user
        password_hash = password_hash_for(b"test123")
        from web.app import db

        db["users"].insert_one(
            {
                "username": "testuser2",
                "password_hash": password_hash,
                "full_name": "Test User 2",
                "email": "test2@example.com",
                "created_at": datetime.now(timezone.utc),
                "created_by": "admin",
                "is_active": True,
            }
        )

        response = client.get("/api/users", headers=auth_headers)

        assert response.status_code == 200
        data = response.get_json()
        assert "users" in data
        assert len(data["users"]) >= 2  # admin + testuser2
        assert all("password_hash" not in user for user in data["users"])

    def test_create_user_success(self, client, mock_db, auth_headers):
        """Test creating a new user."""
        response = client.post(
            "/api/users",
            json={
                "username": "newuser",
                "password": "newpass123",
                "full_name": "New User",
                "email": "newuser@example.com",
            },
            headers=auth_headers,
        )

        assert response.status_code == 201
        data = response.get_json()
        assert data["success"] is True
        assert data["user"]["username"] == "newuser"
        assert "password_hash" not in data["user"]

        # Verify user was created in database
        from web.app import db

        user = db["users"].find_one({"username": "newuser"})
        assert user is not None
        assert user["is_active"] is True
        # An address nobody confirmed on this account: the admin list marks
        # it «Не подтверждена», so the field is written, not left out.
        assert user["email_verified"] is False

    def test_create_user_with_a_guessed_or_short_password_is_refused(self, client, mock_db, auth_headers):
        """An admin-made account is not weaker than a self-made one: the
        server's password rules (web/auth.py password_problem) apply here too."""
        guessed = client.post(
            "/api/users",
            json={"username": "weakone", "password": "iloveyou"},
            headers=auth_headers,
        )
        assert guessed.status_code == 422
        assert guessed.get_json()["code"] == "register_password_weak"
        assert mock_db["users"].find_one({"username": "weakone"}) is None

        short = client.post(
            "/api/users",
            json={"username": "shortone", "password": "abc123"},
            headers=auth_headers,
        )
        assert short.status_code == 422
        assert short.get_json()["code"] == "register_password_short"
        assert mock_db["users"].find_one({"username": "shortone"}) is None

    def test_create_user_duplicate_username(self, client, mock_db, auth_headers, regular_user):
        """Test creating user with duplicate username."""
        response = client.post(
            "/api/users",
            json={"username": regular_user["username"], "password": "password123", "full_name": "Duplicate User"},
            headers=auth_headers,
        )

        assert response.status_code == 422
        data = response.get_json()
        assert "error" in data or isinstance(data, list)
        assert "уже существует" in data["error"]

    def test_create_user_missing_fields(self, client, auth_headers):
        """Test creating user with missing required fields."""
        response = client.post("/api/users", json={"username": "incomplete"}, headers=auth_headers)

        assert response.status_code == 422
        data = response.get_json()
        assert "error" in data or isinstance(data, list)

    def test_get_user_success(self, client, mock_db, auth_headers, regular_user):
        """Test getting a specific user."""
        response = client.get(f"/api/users/{regular_user['username']}", headers=auth_headers)

        assert response.status_code == 200
        data = response.get_json()
        assert data["user"]["username"] == regular_user["username"]
        assert "password_hash" not in data["user"]

    def test_get_user_not_found(self, client, auth_headers):
        """Test getting non-existent user."""
        response = client.get("/api/users/nonexistent", headers=auth_headers)

        assert response.status_code == 404
        data = response.get_json()
        assert "error" in data

    def test_update_user_success(self, client, mock_db, auth_headers, regular_user):
        """Test updating user information."""
        response = client.put(
            f"/api/users/{regular_user['username']}",
            json={"full_name": "Updated Name", "email": "updated@example.com", "is_active": True},
            headers=auth_headers,
        )

        assert response.status_code == 200
        data = response.get_json()
        assert data["success"] is True

        # Verify update in database
        from web.app import db

        user = db["users"].find_one({"username": regular_user["username"]})
        assert user["full_name"] == "Updated Name"
        assert user["email"] == "updated@example.com"

    def test_update_user_not_found(self, client, auth_headers):
        """Test updating non-existent user."""
        response = client.put("/api/users/nonexistent", json={"full_name": "New Name"}, headers=auth_headers)

        assert response.status_code == 404
        data = response.get_json()
        assert "error" in data

    def test_update_user_no_data(self, client, auth_headers, regular_user):
        """Test updating user with no data."""
        response = client.put(f"/api/users/{regular_user['username']}", json={}, headers=auth_headers)

        assert response.status_code == 422
        data = response.get_json()
        assert "error" in data or isinstance(data, list)

    def test_delete_user_success(self, client, mock_db, auth_headers, regular_user):
        """Test deactivating a user."""
        response = client.delete(f"/api/users/{regular_user['username']}", headers=auth_headers)

        assert response.status_code == 200
        data = response.get_json()
        assert data["success"] is True

        # Verify user is deactivated
        from web.app import db

        user = db["users"].find_one({"username": regular_user["username"]})
        assert user["is_active"] is False

    def test_delete_admin_not_allowed(self, client, auth_headers):
        """Test that admin cannot be deactivated."""
        response = client.delete("/api/users/admin", headers=auth_headers)

        assert response.status_code == 422
        data = response.get_json()
        assert "error" in data or isinstance(data, list)
        assert "администратора" in data["error"]

    def test_reset_user_password_success(self, client, mock_db, auth_headers, regular_user):
        """Test resetting user password."""
        new_password = "newpassword123"
        response = client.post(
            f"/api/users/{regular_user['username']}/reset-password",
            json={"password": new_password},
            headers=auth_headers,
        )

        assert response.status_code == 200
        data = response.get_json()
        assert data["success"] is True

        # Verify password was changed
        from web.app import db

        user = db["users"].find_one({"username": regular_user["username"]})
        assert bcrypt.checkpw(new_password.encode(), user["password_hash"].encode())

    def test_reset_user_password_missing_password(self, client, auth_headers, regular_user):
        """Test resetting password without providing new password."""
        response = client.post(f"/api/users/{regular_user['username']}/reset-password", json={}, headers=auth_headers)

        assert response.status_code == 422
        data = response.get_json()
        assert "error" in data or isinstance(data, list)

    def test_reset_user_password_not_found(self, client, auth_headers):
        """Test resetting password for non-existent user."""
        response = client.post(
            "/api/users/nonexistent/reset-password", json={"password": "newpass"}, headers=auth_headers
        )

        assert response.status_code == 404
        data = response.get_json()
        assert "error" in data

    def test_a_guessed_password_is_refused_on_update_and_reset(self, client, mock_db, auth_headers, regular_user):
        """The same rules on the other two ways an admin sets a password:
        the old hash stays when the new one is among the most guessed."""
        before = mock_db["users"].find_one({"username": regular_user["username"]})["password_hash"]

        update = client.put(
            f"/api/users/{regular_user['username']}",
            json={"password": "iloveyou"},
            headers=auth_headers,
        )
        assert update.status_code == 422
        assert update.get_json()["code"] == "register_password_weak"

        reset = client.post(
            f"/api/users/{regular_user['username']}/reset-password",
            json={"password": "iloveyou"},
            headers=auth_headers,
        )
        assert reset.status_code == 422
        assert reset.get_json()["code"] == "register_password_weak"

        assert mock_db["users"].find_one({"username": regular_user["username"]})["password_hash"] == before

    def test_update_user_password_gets_hashed(self, client, mock_db, auth_headers, regular_user):
        import bcrypt

        response = client.put(
            f"/api/users/{regular_user['username']}",
            json={"password": "newpass456"},
            headers=auth_headers,
        )

        assert response.status_code == 200
        user = mock_db["users"].find_one({"username": regular_user["username"]})
        assert user["password_hash"] != "newpass456"
        assert bcrypt.checkpw(b"newpass456", user["password_hash"].encode())


@pytest.mark.auth
class TestSearchUsers:
    """GET /api/users/search — autocomplete for sharing a pet. Untested before this class."""

    def test_requires_authentication(self, client):
        response = client.get("/api/users/search?q=test")
        assert response.status_code == 401

    def test_finds_a_user_by_exact_login_any_case(self, client, auth_headers, regular_user):
        for q in ("testuser", "TestUser"):
            response = client.get(f"/api/users/search?q={q}", headers=auth_headers)
            assert response.get_json()["users"] == [{"username": "testuser"}]

    def test_a_partial_login_lists_nobody(self, client, auth_headers, regular_user):
        """No browsing other households: «test» doesn't reveal «testuser»."""
        response = client.get("/api/users/search?q=test", headers=auth_headers)
        assert response.get_json()["users"] == []

    def test_an_empty_query_lists_nobody(self, client, auth_headers, regular_user):
        response = client.get("/api/users/search", headers=auth_headers)
        assert response.get_json()["users"] == []

    @pytest.mark.parametrize("pattern", [".*", "t.*", "^test", "testuse.", "(testuser)"])
    def test_a_pattern_is_not_run(self, client, auth_headers, regular_user, pattern):
        response = client.get("/api/users/search", query_string={"q": pattern}, headers=auth_headers)
        assert response.get_json()["users"] == []

    def test_people_you_share_pets_with_are_suggested_by_prefix(
        self, client, mock_db, auth_headers, regular_user, admin_pet
    ):
        mock_db["pets"].update_one({"_id": admin_pet["_id"]}, {"$set": {"shared_with": ["testuser"]}})

        response = client.get("/api/users/search?q=tes", headers=auth_headers)

        assert response.get_json()["users"] == [{"username": "testuser"}]

    def test_yourself_is_not_suggested(self, client, auth_headers):
        response = client.get("/api/users/search?q=admin", headers=auth_headers)
        assert response.get_json()["users"] == []

    def test_an_inactive_user_is_not_found(self, client, mock_db, auth_headers):
        mock_db["users"].insert_one({"username": "gone", "password_hash": "x", "is_active": False})
        response = client.get("/api/users/search?q=gone", headers=auth_headers)
        assert response.get_json()["users"] == []

    def test_delete_user_not_found(self, client, auth_headers):
        response = client.delete("/api/users/nonexistent", headers=auth_headers)

        assert response.status_code == 404
        assert "error" in response.get_json()

    def test_update_user_race_condition_reports_not_found(self, client, mock_db, auth_headers, regular_user):
        """User existed for the initial find_one but vanished (a
        concurrent deactivation/delete) before update_one ran."""
        import web.app as app
        from unittest.mock import patch, MagicMock

        with patch.object(app.db.users, "update_one", return_value=MagicMock(matched_count=0)):
            response = client.put(
                f"/api/users/{regular_user['username']}",
                json={"full_name": "New Name"},
                headers=auth_headers,
            )
        assert response.status_code == 404

    def test_reset_user_password_race_condition_reports_not_found(self, client, mock_db, auth_headers, regular_user):
        import web.app as app
        from unittest.mock import patch, MagicMock

        with patch.object(app.db.users, "update_one", return_value=MagicMock(matched_count=0)):
            response = client.post(
                f"/api/users/{regular_user['username']}/reset-password",
                json={"password": "newpass456"},
                headers=auth_headers,
            )
        assert response.status_code == 404


@pytest.mark.auth
class TestGetUserPublicProfile:
    """GET /api/users/<username>/profile — a co-owner's public profile.

    Unlike GET /api/users/<username>, not admin-only: gated on actually
    sharing a pet with the target instead.
    """

    def _create_second_user(self, mock_db, username="shareuser", full_name="Share User"):
        password_hash = password_hash_for(b"pass123")
        mock_db["users"].insert_one(
            {
                "username": username,
                "password_hash": password_hash,
                "full_name": full_name,
                "email": "",
                "created_at": datetime(2024, 1, 15, 14, 30, tzinfo=timezone.utc),
                "created_by": "admin",
                "is_active": True,
            }
        )
        from web.security import create_access_token

        return create_access_token(username)

    def test_requires_authentication(self, client, regular_user):
        response = client.get(f"/api/users/{regular_user['username']}/profile")
        assert response.status_code == 401

    def test_nonexistent_user_returns_404(self, client, regular_user_token):
        response = client.get(
            "/api/users/nonexistent/profile", headers={"Authorization": f"Bearer {regular_user_token}"}
        )
        assert response.status_code == 404

    def test_no_shared_pet_returns_404_not_403(self, client, mock_db, regular_user_token, regular_user):
        """No sharing relationship — same 404 as a nonexistent username,
        so the endpoint can't be used to confirm a username exists."""
        self._create_second_user(mock_db, username="stranger")

        response = client.get("/api/users/stranger/profile", headers={"Authorization": f"Bearer {regular_user_token}"})
        assert response.status_code == 404

    def test_sharing_a_pet_grants_access_to_the_profile(
        self, client, mock_db, regular_user_token, regular_user, test_pet
    ):
        other_token = self._create_second_user(mock_db)
        mock_db["pets"].update_one({"_id": test_pet["_id"]}, {"$set": {"shared_with": ["shareuser"]}})

        # The pet's owner can view the shared user's profile...
        response = client.get("/api/users/shareuser/profile", headers={"Authorization": f"Bearer {regular_user_token}"})
        assert response.status_code == 200
        data = response.get_json()
        assert data["username"] == "shareuser"
        assert data["full_name"] == "Share User"
        assert data["created_at"] == "2024-01-15T14:30:00Z"
        # id and name, so the name can open the pet's medical card.
        assert data["shared_pets"] == [{"id": str(test_pet["_id"]), "name": test_pet["name"]}]

        # ...and the shared user can view the owner's profile back.
        response = client.get(
            f"/api/users/{regular_user['username']}/profile",
            headers={"Authorization": f"Bearer {other_token}"},
        )
        assert response.status_code == 200
        assert response.get_json()["shared_pets"] == [{"id": str(test_pet["_id"]), "name": test_pet["name"]}]

    def test_can_always_view_own_profile(self, client, regular_user_token, regular_user):
        response = client.get(
            f"/api/users/{regular_user['username']}/profile",
            headers={"Authorization": f"Bearer {regular_user_token}"},
        )
        assert response.status_code == 200
        assert response.get_json()["username"] == regular_user["username"]

    def test_admin_can_view_any_profile_without_sharing(self, client, auth_headers, mock_db):
        self._create_second_user(mock_db, username="lonelyuser")

        response = client.get("/api/users/lonelyuser/profile", headers=auth_headers)

        assert response.status_code == 200
        assert response.get_json()["username"] == "lonelyuser"


@pytest.mark.admin
class TestUserRouteValueErrorHandling:
    """Same defensive-net-verification pattern as pets.py: each of these
    routes wraps its body in `except ValueError` for anything unexpected
    raising one. Forced via a mock rather than deleted, since (unlike
    the auth_error re-checks removed from pets.py) there's no airtight
    proof these can never fire — just no currently known trigger.
    """

    def test_create_user_value_error_handled(self, client, mock_db, auth_headers):
        from unittest.mock import patch

        with patch("web.users.bcrypt.hashpw", side_effect=ValueError("simulated")):
            response = client.post(
                "/api/users",
                json={"username": "newuser2", "password": "pass123", "full_name": "New"},
                headers=auth_headers,
            )
        assert response.status_code == 422

    def test_update_user_value_error_handled(self, client, mock_db, auth_headers, regular_user):
        from unittest.mock import patch

        with patch("web.users.bcrypt.hashpw", side_effect=ValueError("simulated")):
            response = client.put(
                f"/api/users/{regular_user['username']}",
                json={"password": "newpass456"},
                headers=auth_headers,
            )
        assert response.status_code == 422

    def test_delete_user_value_error_handled(self, client, mock_db, auth_headers, regular_user):
        import web.app as app
        from unittest.mock import patch

        with patch.object(app.db.users, "update_one", side_effect=ValueError("simulated")):
            response = client.delete(
                f"/api/users/{regular_user['username']}",
                headers=auth_headers,
            )
        assert response.status_code == 422

    def test_reset_user_password_value_error_handled(self, client, mock_db, auth_headers, regular_user):
        from unittest.mock import patch

        with patch("web.users.bcrypt.hashpw", side_effect=ValueError("simulated")):
            response = client.post(
                f"/api/users/{regular_user['username']}/reset-password",
                json={"password": "newpass456"},
                headers=auth_headers,
            )
        assert response.status_code == 422
