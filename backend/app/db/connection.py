"""
MongoDB connection management.
"""

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
from pymongo.errors import OperationFailure

from app.core.config import settings

# Global MongoDB client instance
client: AsyncIOMotorClient = None
db: AsyncIOMotorDatabase = None


async def connect_to_mongo() -> None:
    """
    Creates a connection to MongoDB.
    Should be called on application startup.
    """
    global client, db
    try:
        client = AsyncIOMotorClient(
            settings.mongodb_url,
            maxPoolSize=10,
            minPoolSize=1,
            maxIdleTimeMS=30000,
            serverSelectionTimeoutMS=5000,
        )
        db = client[settings.MONGO_DB]
        # Verify connection
        await client.admin.command("ping")

        # Create indexes
        await create_indexes()

        print("Successfully connected to MongoDB")
    except Exception as e:
        print(f"Failed to connect to MongoDB: {e}")
        raise


async def create_indexes():
    """Create database indexes for performance."""
    await db.users.create_index("username", unique=True)
    await db.users.create_index("email", unique=True, sparse=True)
    await db.movies.create_index([("title", 1), ("year", 1)])
    await db.movies.create_index("storage_id")
    await db.movies.create_index([("title", "text")])
    await db.movies.create_index("genre_ids")
    await db.genres.create_index("id", unique=True)
    await ensure_storage_indexes(db)


async def ensure_storage_indexes(database) -> None:
    """Make storage names unique per parent instead of globally (idempotent).

    Drops any legacy unique index on ``name`` alone and creates a unique
    compound ``(parent_id, name)`` index, case-insensitive. ``parent_id`` is
    null/missing for top-level locations, which Mongo treats as one value, so
    top-level names are unique among themselves.
    """
    for name, info in (await database.storage.index_information()).items():
        if info["key"] == [("name", 1)] and info.get("unique"):
            await database.storage.drop_index(name)

    await database.storage.create_index("parent_id")
    await database.storage.create_index("path")
    try:
        await database.storage.create_index(
            [("parent_id", 1), ("name", 1)],
            unique=True,
            name="parent_id_1_name_1",
            collation={"locale": "en", "strength": 2},
        )
    except OperationFailure as e:
        # Existing data may hold case-only duplicates; the API still enforces
        # uniqueness in code, so don't stop the app from starting.
        print(f"Could not create unique (parent_id, name) storage index: {e}")


async def close_mongo_connection() -> None:
    """
    Closes MongoDB connection.
    Should be called on application shutdown.
    """
    if client is not None:
        client.close()
        print("MongoDB connection closed")


def get_database() -> AsyncIOMotorDatabase:
    """
    Returns the database instance.
    To be used as a FastAPI dependency.
    """
    if db is None:
        raise RuntimeError("Database not initialized. Call connect_to_mongo() first.")
    return db
