"""Unit tests for the role/approval helpers and dependency guards in auth."""

import pytest
from fastapi import HTTPException

from app.api import auth
from app.models.user import UserInDB, UserRole

pytestmark = pytest.mark.unit


class FakeRequest:
    def __init__(self, method):
        self.method = method


def make_user(role=UserRole.READ, approved=True, rejected=False):
    return UserInDB(
        username="tester",
        password_hash="x",
        role=role,
        is_approved=approved,
        is_rejected=rejected,
    )


# --- user_from_doc -------------------------------------------------------


def test_user_from_doc_defaults_legacy_accounts_to_write_and_approved():
    user = auth.user_from_doc({"username": "old", "password_hash": "x"})
    assert user.role is UserRole.WRITE
    assert user.is_approved is True


def test_user_from_doc_keeps_stored_values_and_stringifies_id():
    user = auth.user_from_doc(
        {
            "_id": 123,
            "username": "u",
            "password_hash": "x",
            "role": "read",
            "is_approved": False,
        }
    )
    assert user.role is UserRole.READ
    assert user.is_approved is False
    assert user.id == "123"


# --- is_initial_admin_email ---------------------------------------------


@pytest.mark.parametrize(
    "configured,email,expected",
    [
        ("boss@example.com", "boss@example.com", True),
        ("Boss@Example.com", "boss@EXAMPLE.com", True),
        ("  boss@example.com ", "boss@example.com", True),
        ("boss@example.com", "other@example.com", False),
        ("boss@example.com", None, False),
        ("", "boss@example.com", False),
        ("", None, False),
    ],
)
def test_is_initial_admin_email(settings, configured, email, expected):
    settings.INITIAL_ADMIN_EMAIL = configured
    assert auth.is_initial_admin_email(email) is expected


# --- get_current_active_user --------------------------------------------


@pytest.mark.asyncio
async def test_active_user_allows_approved():
    user = make_user()
    assert await auth.get_current_active_user(user) is user


@pytest.mark.parametrize(
    "approved,rejected", [(False, False), (False, True), (True, True)]
)
@pytest.mark.asyncio
async def test_active_user_blocks_unapproved_or_rejected(approved, rejected):
    with pytest.raises(HTTPException) as exc:
        await auth.get_current_active_user(
            make_user(approved=approved, rejected=rejected)
        )
    assert exc.value.status_code == 403


# --- require_role --------------------------------------------------------


@pytest.mark.parametrize(
    "minimum,role,allowed",
    [
        (UserRole.READ, UserRole.READ, True),
        (UserRole.WRITE, UserRole.READ, False),
        (UserRole.WRITE, UserRole.WRITE, True),
        (UserRole.WRITE, UserRole.ADMIN, True),
        (UserRole.ADMIN, UserRole.WRITE, False),
        (UserRole.ADMIN, UserRole.ADMIN, True),
    ],
)
@pytest.mark.asyncio
async def test_require_role(minimum, role, allowed):
    checker = auth.require_role(minimum)
    user = make_user(role=role)
    if allowed:
        assert await checker(current_user=user) is user
    else:
        with pytest.raises(HTTPException) as exc:
            await checker(current_user=user)
        assert exc.value.status_code == 403


# --- require_content_access ---------------------------------------------


@pytest.mark.parametrize("method", ["GET", "HEAD", "OPTIONS"])
@pytest.mark.asyncio
async def test_content_access_read_role_may_use_safe_methods(method):
    user = make_user(role=UserRole.READ)
    result = await auth.require_content_access(FakeRequest(method), user)
    assert result is user


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
@pytest.mark.asyncio
async def test_content_access_read_role_blocked_from_writes(method):
    with pytest.raises(HTTPException) as exc:
        await auth.require_content_access(FakeRequest(method), make_user())
    assert exc.value.status_code == 403


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
@pytest.mark.parametrize("role", [UserRole.WRITE, UserRole.ADMIN])
@pytest.mark.asyncio
async def test_content_access_write_and_admin_may_write(method, role):
    user = make_user(role=role)
    assert await auth.require_content_access(FakeRequest(method), user) is user
