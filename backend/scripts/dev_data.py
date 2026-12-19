"""Reset or populate the local development database.

Usage (from the backend directory, normally via scripts/dev.ps1 / dev.sh):

    python scripts/dev_data.py purge [--keep-users] [--yes]
    python scripts/dev_data.py seed
    python scripts/dev_data.py reset [--keep-users] [--yes]   # purge, then seed

`purge` deletes every document in users, movies and storage (genres are kept:
the app re-seeds them on startup). `seed` adds sample storage, movies and one
user per role, and is safe to run repeatedly.

Safety: refuses to run when ENVIRONMENT=production or when MONGO_HOST is not
local, unless --allow-remote is given.
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402

from app.api.auth import get_password_hash  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.db.connection import ensure_storage_indexes  # noqa: E402
from app.services.genre import seed_genres  # noqa: E402

LOCAL_HOSTS = {"localhost", "127.0.0.1", "mongodb"}

# Development-only credentials. Never use these outside a local database.
DEV_PASSWORD = "DevPassword1"
SEED_USERS = [
    # username, email, role, approved
    ("admin", "admin@example.com", "admin", True),
    ("writer", "writer@example.com", "write", True),
    ("reader", "reader@example.com", "read", True),
    ("pending", "pending@example.com", "read", False),
]

# name, type, parent name, description
SEED_STORAGE = [
    ("Living Room Cabinet", "cabinet", None, "Glass-door cabinet by the TV"),
    ("Top Shelf", "shelf", "Living Room Cabinet", "Favorites"),
    ("Bin A", "bin", "Top Shelf", "Sci-fi"),
    ("Basement Shelf", "shelf", None, "Overflow storage"),
    ("Bin B", "bin", "Basement Shelf", "Family and animation"),
]

# title, year, format, tmdb_id, genre_ids, runtime, storage name
SEED_MOVIES = [
    ("The Matrix", 1999, "Blu-ray", 603, [28, 878], 136, "Bin A"),
    ("Alien", 1979, "Blu-ray", 348, [27, 878], 117, "Bin A"),
    ("Inception", 2010, "DVD", 27205, [28, 878, 12], 148, "Top Shelf"),
    ("Jaws", 1975, "DVD", 578, [53, 12], 124, "Basement Shelf"),
    ("Toy Story", 1995, "DVD", 862, [16, 35, 10751], 81, "Bin B"),
    ("Spirited Away", 2001, "Blu-ray", 129, [16, 14, 10751], 125, "Bin B"),
]


def check_safe(settings, allow_remote: bool) -> None:
    if settings.ENVIRONMENT == "production":
        sys.exit("Refusing to run: ENVIRONMENT=production.")
    if settings.MONGO_HOST not in LOCAL_HOSTS and not allow_remote:
        sys.exit(
            f"Refusing to run against MONGO_HOST={settings.MONGO_HOST!r} "
            "(not local). Pass --allow-remote if you really mean it."
        )


async def purge(db, keep_users: bool) -> None:
    collections = ["movies", "storage"] + ([] if keep_users else ["users"])
    for name in collections:
        result = await db[name].delete_many({})
        print(f"  {name}: deleted {result.deleted_count}")


async def seed(db) -> None:
    await db.users.create_index("username", unique=True)
    await db.users.create_index("email", unique=True, sparse=True)
    # Per-parent unique names; also drops a legacy global `name` index
    await ensure_storage_indexes(db)

    await seed_genres(db)

    password_hash = get_password_hash(DEV_PASSWORD)
    for username, email, role, approved in SEED_USERS:
        await db.users.update_one(
            {"username": username},
            {
                "$setOnInsert": {
                    "username": username,
                    "email": email,
                    "password_hash": password_hash,
                    "role": role,
                    "is_approved": approved,
                    "is_rejected": False,
                }
            },
            upsert=True,
        )

    ids = {}
    for name, kind, parent_name, description in SEED_STORAGE:
        existing = await db.storage.find_one({"name": name})
        if existing:
            ids[name] = existing
            continue
        parent = ids.get(parent_name) if parent_name else None
        doc = {
            "name": name,
            "type": kind,
            "description": description,
            "parent_id": parent["_id"] if parent else None,
            "path": (parent.get("path", []) + [parent["_id"]]) if parent else [],
            "metadata": {},
        }
        doc["_id"] = (await db.storage.insert_one(doc)).inserted_id
        ids[name] = doc

    for title, year, fmt, tmdb_id, genre_ids, runtime, storage_name in SEED_MOVIES:
        await db.movies.update_one(
            {"tmdb_id": tmdb_id},
            {
                "$setOnInsert": {
                    "title": title,
                    "year": year,
                    "format": fmt,
                    "tmdb_id": tmdb_id,
                    "genre_ids": genre_ids,
                    "runtime": runtime,
                    "storage_id": ids[storage_name]["_id"],
                }
            },
            upsert=True,
        )

    print("  seeded storage, movies and users")
    print(f"  users (password for all: {DEV_PASSWORD}):")
    for username, _, role, approved in SEED_USERS:
        state = role if approved else "pending approval"
        print(f"    {username:8} {state}")


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("command", choices=["purge", "seed", "reset"])
    parser.add_argument("--keep-users", action="store_true")
    parser.add_argument("--yes", action="store_true", help="skip confirmation")
    parser.add_argument("--allow-remote", action="store_true")
    args = parser.parse_args()

    settings = get_settings()
    check_safe(settings, args.allow_remote)

    destructive = args.command in ("purge", "reset")
    if destructive and not args.yes:
        kept = " (users kept)" if args.keep_users else ""
        print(
            f"This deletes movies, storage{'' if args.keep_users else ', users'} "
            f"in '{settings.MONGO_DB}' on {settings.MONGO_HOST}{kept}."
        )
        if input("Type 'yes' to continue: ").strip().lower() != "yes":
            sys.exit("Aborted.")

    client = AsyncIOMotorClient(settings.mongodb_url, serverSelectionTimeoutMS=5000)
    db = client[settings.MONGO_DB]
    try:
        if destructive:
            print("Purging:")
            await purge(db, args.keep_users)
        if args.command in ("seed", "reset"):
            print("Seeding:")
            await seed(db)
    finally:
        client.close()


if __name__ == "__main__":
    asyncio.run(main())
