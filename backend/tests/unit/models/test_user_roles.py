"""Unit tests for user roles and approval fields."""

import pytest
from pydantic import ValidationError

from app.models.user import UserInDB, UserResponse, UserRole, UserRoleUpdate

pytestmark = pytest.mark.unit


def test_role_levels_are_strictly_ordered():
    assert UserRole.READ.level < UserRole.WRITE.level < UserRole.ADMIN.level


@pytest.mark.parametrize("value", ["read", "write", "admin"])
def test_role_values_round_trip(value):
    assert UserRole(value).value == value


def test_role_update_accepts_valid_role():
    assert UserRoleUpdate(role="write").role is UserRole.WRITE


@pytest.mark.parametrize("value", ["superuser", "", "ADMIN "])
def test_role_update_rejects_unknown_role(value):
    with pytest.raises(ValidationError):
        UserRoleUpdate(role=value)


def test_role_update_requires_role():
    with pytest.raises(ValidationError):
        UserRoleUpdate()


def test_new_user_defaults_to_read_only_and_unapproved():
    user = UserInDB(username="newbie", password_hash="x")
    assert user.role is UserRole.READ
    assert user.is_approved is False
    assert user.is_rejected is False


def test_user_response_exposes_role_and_status_but_not_hash():
    resp = UserResponse(username="newbie", role="admin", is_approved=True)
    dumped = resp.model_dump()
    assert dumped["role"] == UserRole.ADMIN
    assert dumped["is_approved"] is True
    assert "password_hash" not in dumped
