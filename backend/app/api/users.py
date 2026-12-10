"""Admin routes for approving accounts and managing roles."""

from typing import List, Optional

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.api.auth import require_admin, user_from_doc
from app.db.connection import get_database
from app.models.user import UserInDB, UserResponse, UserRoleUpdate

router = APIRouter(dependencies=[Depends(require_admin)])


def _to_object_id(user_id: str) -> ObjectId:
    try:
        return ObjectId(user_id)
    except (InvalidId, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid user ID"
        )


def _to_response(doc: dict) -> UserResponse:
    return UserResponse(**user_from_doc(doc).model_dump(exclude={"password_hash"}))


async def _get_user_doc(db, user_id: str) -> dict:
    doc = await db.users.find_one({"_id": _to_object_id(user_id)})
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    return doc


@router.get("", response_model=List[UserResponse])
async def list_users(
    pending: Optional[bool] = Query(
        None, description="True: only users awaiting approval"
    ),
    db=Depends(get_database),
):
    """List users (admin only)."""
    query = {}
    if pending is True:
        query["is_approved"] = False
        query["is_rejected"] = {"$ne": True}
    docs = await db.users.find(query).sort("username", 1).to_list(length=1000)
    return [_to_response(doc) for doc in docs]


@router.post("/{user_id}/approve", response_model=UserResponse)
async def approve_user(user_id: str, db=Depends(get_database)):
    """Approve a pending account (admin only)."""
    doc = await _get_user_doc(db, user_id)
    changes = {"is_approved": True, "is_rejected": False}
    await db.users.update_one({"_id": doc["_id"]}, {"$set": changes})
    doc.update(changes)
    return _to_response(doc)


@router.post("/{user_id}/reject", response_model=UserResponse)
async def reject_user(
    user_id: str,
    db=Depends(get_database),
    current_admin: UserInDB = Depends(require_admin),
):
    """Reject an account (admin only).

    The record is kept so the same username/email is refused on any future
    registration. Use DELETE to clear it.
    """
    doc = await _get_user_doc(db, user_id)
    if str(doc["_id"]) == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot reject your own account",
        )
    changes = {"is_approved": False, "is_rejected": True}
    await db.users.update_one({"_id": doc["_id"]}, {"$set": changes})
    doc.update(changes)
    return _to_response(doc)


@router.put("/{user_id}/role", response_model=UserResponse)
async def set_user_role(
    user_id: str,
    body: UserRoleUpdate,
    db=Depends(get_database),
    current_admin: UserInDB = Depends(require_admin),
):
    """Change a user's role (admin only). Admins cannot change their own role."""
    doc = await _get_user_doc(db, user_id)
    if str(doc["_id"]) == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot change your own role",
        )
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"role": body.role.value}})
    doc["role"] = body.role.value
    return _to_response(doc)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(
    user_id: str,
    db=Depends(get_database),
    current_admin: UserInDB = Depends(require_admin),
):
    """Permanently remove an account or rejection record (admin only)."""
    doc = await _get_user_doc(db, user_id)
    if str(doc["_id"]) == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot delete your own account",
        )
    await db.users.delete_one({"_id": doc["_id"]})
