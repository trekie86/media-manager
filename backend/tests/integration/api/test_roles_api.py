"""Integration tests for account approval and role-based access."""

import pytest
from fastapi import status

from app.core.config import get_settings

pytestmark = pytest.mark.asyncio

ADMIN_EMAIL = "boss@example.com"
PASSWORD = "SecurePass123"


@pytest.fixture(autouse=True)
def initial_admin_email(settings):
    original = settings.INITIAL_ADMIN_EMAIL
    settings.INITIAL_ADMIN_EMAIL = ADMIN_EMAIL
    yield
    settings.INITIAL_ADMIN_EMAIL = original


async def register(client, username, email):
    resp = await client.post(
        "/api/auth/register",
        json={"username": username, "email": email, "password": PASSWORD},
    )
    assert resp.status_code == status.HTTP_201_CREATED, resp.text
    return resp.json()


async def login(client, username):
    resp = await client.post(
        "/api/auth/login", json={"username": username, "password": PASSWORD}
    )
    return resp


async def headers_for(client, username):
    resp = await login(client, username)
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


async def make_admin(client):
    await register(client, "boss", ADMIN_EMAIL)
    return await headers_for(client, "boss")


async def test_initial_admin_is_auto_approved(client):
    user = await register(client, "boss", ADMIN_EMAIL)
    assert user["role"] == "admin"
    assert user["is_approved"] is True


async def test_initial_admin_email_is_case_insensitive(client):
    user = await register(
        client, "boss", ADMIN_EMAIL.upper().replace("EXAMPLE", "example")
    )
    assert user["role"] == "admin"


async def test_other_accounts_start_pending_with_read_role(client):
    user = await register(client, "alice", "alice@example.com")
    assert user["role"] == "read"
    assert user["is_approved"] is False


async def test_no_initial_admin_configured_means_nobody_is_approved(client, settings):
    settings.INITIAL_ADMIN_EMAIL = ""
    user = await register(client, "boss", ADMIN_EMAIL)
    assert user["is_approved"] is False


async def test_pending_user_cannot_login(client):
    await register(client, "alice", "alice@example.com")
    resp = await login(client, "alice")
    assert resp.status_code == status.HTTP_403_FORBIDDEN
    assert "pending" in resp.json()["detail"]


async def test_wrong_password_still_401_for_pending_user(client):
    await register(client, "alice", "alice@example.com")
    resp = await client.post(
        "/api/auth/login", json={"username": "alice", "password": "WrongPass123"}
    )
    assert resp.status_code == status.HTTP_401_UNAUTHORIZED


async def test_pending_user_token_is_rejected(client, test_db):
    await register(client, "alice", "alice@example.com")
    from app.api.auth import create_access_token

    token = create_access_token({"sub": "alice"})
    resp = await client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert resp.status_code == status.HTTP_403_FORBIDDEN


async def test_admin_registering_late_cannot_claim_seat_twice(client):
    admin = await make_admin(client)
    # A second account cannot reuse the admin email (unique) and nobody else
    # becomes admin without approval.
    user = await register(client, "alice", "alice@example.com")
    assert user["role"] == "read" and user["is_approved"] is False
    assert (await client.get("/api/users", headers=admin)).status_code == 200


async def test_admin_can_approve_and_user_can_then_login(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")

    pending = await client.get("/api/users?pending=true", headers=admin)
    assert [u["username"] for u in pending.json()] == ["alice"]

    resp = await client.post(f"/api/users/{alice['id']}/approve", headers=admin)
    assert resp.status_code == 200
    assert resp.json()["is_approved"] is True
    assert (await login(client, "alice")).status_code == 200


async def test_admin_can_change_role_and_make_other_admins(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    await client.post(f"/api/users/{alice['id']}/approve", headers=admin)

    resp = await client.put(
        f"/api/users/{alice['id']}/role", json={"role": "admin"}, headers=admin
    )
    assert resp.status_code == 200
    assert resp.json()["role"] == "admin"

    alice_headers = await headers_for(client, "alice")
    assert (await client.get("/api/users", headers=alice_headers)).status_code == 200


async def test_admin_cannot_change_own_role_or_delete_self(client):
    admin = await make_admin(client)
    me = (await client.get("/api/auth/me", headers=admin)).json()
    resp = await client.put(
        f"/api/users/{me['id']}/role", json={"role": "read"}, headers=admin
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    resp = await client.delete(f"/api/users/{me['id']}", headers=admin)
    assert resp.status_code == status.HTTP_400_BAD_REQUEST


async def test_admin_can_delete_user(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    resp = await client.delete(f"/api/users/{alice['id']}", headers=admin)
    assert resp.status_code == status.HTTP_204_NO_CONTENT
    assert (await login(client, "alice")).status_code == 401


async def test_rejected_user_is_kept_and_blocked_from_reregistering(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")

    resp = await client.post(f"/api/users/{alice['id']}/reject", headers=admin)
    assert resp.status_code == 200
    assert resp.json()["is_rejected"] is True

    # No longer listed as pending, but still listed overall
    pending = await client.get("/api/users?pending=true", headers=admin)
    assert pending.json() == []
    everyone = await client.get("/api/users", headers=admin)
    assert "alice" in [u["username"] for u in everyone.json()]

    # Login and re-registration (same username or same email) are refused
    assert (await login(client, "alice")).status_code == 403
    for username, email in [
        ("alice", "x@example.com"),
        ("alice2", "alice@example.com"),
    ]:
        resp = await client.post(
            "/api/auth/register",
            json={"username": username, "email": email, "password": PASSWORD},
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN
        assert "rejected" in resp.json()["detail"]


async def test_deleting_rejected_record_allows_registering_again(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    await client.post(f"/api/users/{alice['id']}/reject", headers=admin)
    await client.delete(f"/api/users/{alice['id']}", headers=admin)
    again = await register(client, "alice", "alice@example.com")
    assert again["is_approved"] is False and again["is_rejected"] is False


async def test_rejected_approved_user_loses_access_and_can_be_reapproved(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    await client.post(f"/api/users/{alice['id']}/approve", headers=admin)
    alice_headers = await headers_for(client, "alice")

    await client.post(f"/api/users/{alice['id']}/reject", headers=admin)
    assert (await client.get("/api/storage", headers=alice_headers)).status_code == 403

    await client.post(f"/api/users/{alice['id']}/approve", headers=admin)
    assert (await client.get("/api/storage", headers=alice_headers)).status_code == 200


async def test_admin_cannot_reject_self(client):
    admin = await make_admin(client)
    me = (await client.get("/api/auth/me", headers=admin)).json()
    resp = await client.post(f"/api/users/{me['id']}/reject", headers=admin)
    assert resp.status_code == status.HTTP_400_BAD_REQUEST


async def test_invalid_and_unknown_user_ids(client):
    admin = await make_admin(client)
    resp = await client.post("/api/users/not-an-id/approve", headers=admin)
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    resp = await client.post(f"/api/users/{'a' * 24}/approve", headers=admin)
    assert resp.status_code == status.HTTP_404_NOT_FOUND


async def test_non_admin_cannot_use_user_management(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    await client.post(f"/api/users/{alice['id']}/approve", headers=admin)
    alice_headers = await headers_for(client, "alice")  # read role

    assert (await client.get("/api/users", headers=alice_headers)).status_code == 403
    resp = await client.post(f"/api/users/{alice['id']}/approve", headers=alice_headers)
    assert resp.status_code == 403
    resp = await client.put(
        f"/api/users/{alice['id']}/role", json={"role": "admin"}, headers=alice_headers
    )
    assert resp.status_code == 403


async def test_content_requires_login(client):
    assert (await client.get("/api/movies/")).status_code == 401
    assert (await client.get("/api/storage")).status_code == 401
    assert (await client.get("/api/genres/")).status_code == 401


async def test_read_role_can_read_but_not_write(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    await client.post(f"/api/users/{alice['id']}/approve", headers=admin)
    h = await headers_for(client, "alice")

    assert (await client.get("/api/storage", headers=h)).status_code == 200
    assert (await client.get("/api/movies/", headers=h)).status_code == 200
    resp = await client.post(
        "/api/storage", json={"name": "X", "type": "bin"}, headers=h
    )
    assert resp.status_code == status.HTTP_403_FORBIDDEN
    resp = await client.delete(f"/api/movies/{'a' * 24}", headers=h)
    assert resp.status_code == status.HTTP_403_FORBIDDEN


async def test_write_role_can_write_but_not_manage_users(client):
    admin = await make_admin(client)
    alice = await register(client, "alice", "alice@example.com")
    await client.post(f"/api/users/{alice['id']}/approve", headers=admin)
    await client.put(
        f"/api/users/{alice['id']}/role", json={"role": "write"}, headers=admin
    )
    h = await headers_for(client, "alice")

    resp = await client.post(
        "/api/storage", json={"name": "Shelf", "type": "cabinet"}, headers=h
    )
    assert resp.status_code == status.HTTP_201_CREATED
    assert (await client.get("/api/users", headers=h)).status_code == 403


async def test_legacy_users_without_role_fields_keep_write_access(client, test_db):
    from app.api.auth import get_password_hash

    await test_db.users.insert_one(
        {
            "username": "olduser",
            "email": "old@example.com",
            "password_hash": get_password_hash(PASSWORD),
        }
    )
    h = await headers_for(client, "olduser")
    resp = await client.post(
        "/api/storage", json={"name": "Shelf", "type": "cabinet"}, headers=h
    )
    assert resp.status_code == status.HTTP_201_CREATED


async def test_existing_account_claims_admin_on_login(client, settings):
    settings.INITIAL_ADMIN_EMAIL = ""
    await register(client, "boss", ADMIN_EMAIL)  # pending, config not set yet
    settings.INITIAL_ADMIN_EMAIL = ADMIN_EMAIL
    h = await headers_for(client, "boss")
    assert (await client.get("/api/users", headers=h)).status_code == 200
