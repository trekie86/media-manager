"""Authentication routes for user registration and login."""

from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import uuid4

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
import jwt
from jwt import PyJWTError
from pymongo.errors import DuplicateKeyError

from app.core.config import get_settings
from app.db.connection import get_database
from app.models.user import (
    TokenResponse,
    UserCreate,
    UserInDB,
    UserLogin,
    UserResponse,
    UserRole,
)

# Setup router
router = APIRouter()

# Security utilities
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/login")


# Password utilities
def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its hash."""
    return bcrypt.checkpw(
        plain_password.encode("utf-8"), hashed_password.encode("utf-8")
    )


def get_password_hash(password: str) -> str:
    """Generate password hash."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


# Token utilities
def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create JWT access token."""
    settings = get_settings()
    to_encode = data.copy()

    # Add token ID for revocation capability
    to_encode.update(
        {
            "jti": str(uuid4()),  # JWT ID
            "iat": datetime.now(timezone.utc),  # Issued at
            "iss": "media-manager-api",  # Issuer
        }
    )

    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
        )

    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(
        to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM
    )
    return encoded_jwt


def user_from_doc(doc: dict) -> UserInDB:
    """Build a UserInDB from a stored document.

    Accounts created before roles existed have no role/approval fields; they
    keep working with write access instead of being locked out.
    """
    data = dict(doc)
    data.setdefault("role", UserRole.WRITE.value)
    data.setdefault("is_approved", True)
    if "_id" in data:
        data["id"] = str(data.pop("_id"))
    return UserInDB(**data)


def is_initial_admin_email(email: Optional[str]) -> bool:
    """True if email matches the configured INITIAL_ADMIN_EMAIL."""
    configured = get_settings().INITIAL_ADMIN_EMAIL.strip().casefold()
    return bool(configured) and bool(email) and email.casefold() == configured


async def has_admin(db) -> bool:
    """True if any approved admin exists."""
    query = {"role": UserRole.ADMIN.value, "is_approved": True}
    return await db.users.find_one(query) is not None


async def get_current_user(
    token: str = Depends(oauth2_scheme), db=Depends(get_database)
) -> UserInDB:
    """
    Authentication middleware to get current user from JWT token.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        settings = get_settings()
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        username: Optional[str] = payload.get("sub")
        if username is None:
            raise credentials_exception
    except PyJWTError:
        raise credentials_exception

    # Get user from database
    user_doc = await db.users.find_one({"username": username})
    if user_doc is None:
        raise credentials_exception

    return user_from_doc(user_doc)


async def get_current_active_user(
    current_user: UserInDB = Depends(get_current_user),
) -> UserInDB:
    """Get the current user, rejecting accounts an admin has not approved."""
    if current_user.is_rejected or not current_user.is_approved:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is pending approval",
        )
    return current_user


def require_role(minimum: UserRole):
    """Dependency factory: require an approved user with at least this role."""

    async def checker(
        current_user: UserInDB = Depends(get_current_active_user),
    ) -> UserInDB:
        if current_user.role.level < minimum.level:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Requires {minimum.value} role",
            )
        return current_user

    return checker


require_admin = require_role(UserRole.ADMIN)

_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


async def require_content_access(
    request: Request, current_user: UserInDB = Depends(get_current_active_user)
) -> UserInDB:
    """Router-level guard: read role for safe methods, write role otherwise."""
    minimum = UserRole.READ if request.method in _SAFE_METHODS else UserRole.WRITE
    if current_user.role.level < minimum.level:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Requires {minimum.value} role",
        )
    return current_user


@router.post(
    "/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED
)
async def register_user(user_data: UserCreate, db=Depends(get_database)):
    """Register a new user."""
    # A rejected registration stays on record so the same username or email
    # is turned away automatically. An admin can delete the record to clear it.
    match = [{"username": user_data.username}]
    if user_data.email:
        match.append({"email": user_data.email})
    if await db.users.find_one({"$or": match, "is_rejected": True}):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This registration was rejected by an administrator",
        )

    # Check if username exists
    if await db.users.find_one({"username": user_data.username}):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username already registered",
        )

    # Only the configured initial admin skips approval, and only while no
    # admin exists yet. Everyone else waits for an admin to approve them.
    is_bootstrap = is_initial_admin_email(user_data.email) and not await has_admin(db)

    user_in_db = UserInDB(
        **user_data.model_dump(exclude={"password"}),
        password_hash=get_password_hash(user_data.password),
        role=UserRole.ADMIN if is_bootstrap else UserRole.READ,
        is_approved=is_bootstrap,
    )

    try:
        result = await db.users.insert_one(
            user_in_db.model_dump(exclude_none=True, exclude={"id"})
        )
        user_in_db.id = str(result.inserted_id)
    except DuplicateKeyError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username already registered",
        )

    return UserResponse(**user_in_db.model_dump(exclude={"password_hash"}))


@router.post("/login", response_model=TokenResponse)
async def login(form_data: UserLogin, db=Depends(get_database)):
    """Authenticate user and return JWT token."""
    # Find user
    user_doc = await db.users.find_one({"username": form_data.username})
    if not user_doc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = user_from_doc(user_doc)

    # Verify password
    if not verify_password(form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # An account registered before INITIAL_ADMIN_EMAIL was configured can
    # still claim the admin seat, as long as no admin exists.
    if (
        not (user.is_approved and user.role == UserRole.ADMIN)
        and not user.is_rejected
        and is_initial_admin_email(user.email)
        and not await has_admin(db)
    ):
        await db.users.update_one(
            {"username": user.username},
            {"$set": {"role": UserRole.ADMIN.value, "is_approved": True}},
        )
        user.role, user.is_approved = UserRole.ADMIN, True

    if user.is_rejected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This registration was rejected by an administrator",
        )
    if not user.is_approved:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is pending approval",
        )

    # Create access token
    access_token = create_access_token(data={"sub": user.username})

    return TokenResponse(access_token=access_token, token_type="bearer")


@router.post("/logout")
async def logout(current_user: UserInDB = Depends(get_current_active_user)):
    """
    Logout endpoint - in a stateless JWT system, logout is handled client-side
    by removing the token. This endpoint can be used for logging purposes.
    """
    return {"message": f"User {current_user.username} logged out successfully"}


@router.get("/me", response_model=UserResponse)
async def get_current_user_info(
    current_user: UserInDB = Depends(get_current_active_user),
):
    """Get current user information."""
    return UserResponse(**current_user.model_dump(exclude={"password_hash"}))


@router.post("/refresh", response_model=TokenResponse)
async def refresh_token(current_user: UserInDB = Depends(get_current_active_user)):
    """
    Refresh the access token for the current user.
    This creates a new token with a fresh expiration time.
    """
    access_token = create_access_token(data={"sub": current_user.username})

    return TokenResponse(access_token=access_token, token_type="bearer")
