"""Integration tests for per-parent name uniqueness and cloning storage."""

import pytest
from bson import ObjectId
from fastapi import status
from loguru import logger
from motor.motor_asyncio import AsyncIOMotorCollection
from pymongo.errors import BulkWriteError

from tests.integration.api.test_roles_api import PASSWORD, register

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
def _authenticated(auth_client):
    """Content routes require a signed-in user; authenticate every test."""


async def make_storage(client, name, type="bin", parent_id=None, **extra):
    body = {"name": name, "type": type, **extra}
    if parent_id:
        body["parent_id"] = parent_id
    resp = await client.post("/api/storage", json=body)
    assert resp.status_code == status.HTTP_201_CREATED, resp.text
    return resp.json()


async def names_under(client, parent_id):
    resp = await client.get("/api/storage", params={"parent_id": parent_id})
    return sorted(s["name"] for s in resp.json())


# --- per-parent uniqueness -------------------------------------------------


async def test_same_name_allowed_under_different_parents(client):
    shelf1 = await make_storage(client, "Shelf 1", "shelf")
    shelf2 = await make_storage(client, "Shelf 2", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf1["id"])
    await make_storage(client, "Bin A", parent_id=shelf2["id"])


async def test_same_name_rejected_under_same_parent_case_insensitive(client):
    shelf = await make_storage(client, "Shelf 1", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf["id"])
    resp = await client.post(
        "/api/storage", json={"name": "bin a", "type": "bin", "parent_id": shelf["id"]}
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    assert resp.json()["detail"] == "Storage name already exists"


async def test_top_level_names_are_unique_among_top_level(client):
    await make_storage(client, "Cabinet", "cabinet")
    resp = await client.post(
        "/api/storage", json={"name": "Cabinet", "type": "cabinet"}
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST


async def test_top_level_name_may_match_a_nested_name(client):
    shelf = await make_storage(client, "Shelf 1", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf["id"])
    await make_storage(client, "Bin A")


async def test_rename_to_sibling_name_rejected(client):
    shelf = await make_storage(client, "Shelf 1", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf["id"])
    b = await make_storage(client, "Bin B", parent_id=shelf["id"])
    resp = await client.put(f"/api/storage/{b['id']}", json={"name": "Bin A"})
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    # Renaming to its own name (or only changing case) is fine
    resp = await client.put(f"/api/storage/{b['id']}", json={"name": "BIN B"})
    assert resp.status_code == status.HTTP_200_OK


async def test_rename_to_name_used_elsewhere_allowed(client):
    shelf1 = await make_storage(client, "Shelf 1", "shelf")
    shelf2 = await make_storage(client, "Shelf 2", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf1["id"])
    other = await make_storage(client, "Bin Q", parent_id=shelf2["id"])
    resp = await client.put(f"/api/storage/{other['id']}", json={"name": "Bin A"})
    assert resp.status_code == status.HTTP_200_OK


async def test_move_to_parent_with_same_name_rejected_and_nothing_changes(client):
    shelf1 = await make_storage(client, "Shelf 1", "shelf")
    shelf2 = await make_storage(client, "Shelf 2", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf1["id"])
    moving = await make_storage(client, "Bin A", parent_id=shelf2["id"])
    resp = await client.put(
        f"/api/storage/{moving['id']}", json={"parent_id": shelf1["id"]}
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    still = (await client.get(f"/api/storage/{moving['id']}")).json()
    assert still["parent_id"] == shelf2["id"]


async def test_move_to_parent_without_clash_allowed(client):
    shelf1 = await make_storage(client, "Shelf 1", "shelf")
    shelf2 = await make_storage(client, "Shelf 2", "shelf")
    await make_storage(client, "Bin A", parent_id=shelf1["id"])
    moving = await make_storage(client, "Bin B", parent_id=shelf2["id"])
    resp = await client.put(
        f"/api/storage/{moving['id']}", json={"parent_id": shelf1["id"]}
    )
    assert resp.status_code == status.HTTP_200_OK


async def test_unique_index_is_per_parent(test_db):
    from app.db.connection import ensure_storage_indexes

    # Legacy global unique index is replaced, and re-running is idempotent
    await test_db.storage.create_index("name", unique=True, name="name_1")
    await ensure_storage_indexes(test_db)
    await ensure_storage_indexes(test_db)
    info = await test_db.storage.index_information()
    assert not any(i["key"] == [("name", 1)] for i in info.values())
    assert any(
        i["key"] == [("parent_id", 1), ("name", 1)] and i.get("unique")
        for i in info.values()
    )


# --- clone -----------------------------------------------------------------


async def test_clone_copies_type_parent_description_and_path(client):
    cabinet = await make_storage(client, "Cabinet 1", "cabinet")
    shelf = await make_storage(client, "Shelf 1", "shelf", parent_id=cabinet["id"])
    source = await make_storage(
        client, "Bin A", parent_id=shelf["id"], description="Blu-rays"
    )

    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    assert resp.status_code == status.HTTP_201_CREATED, resp.text
    [clone] = resp.json()
    assert clone["id"] != source["id"]
    assert clone["name"] == "Bin B"
    assert clone["type"] == "bin"
    assert clone["description"] == "Blu-rays"
    assert clone["parent_id"] == shelf["id"]
    assert clone["path"] == source["path"] == [cabinet["id"], shelf["id"]]
    assert await names_under(client, shelf["id"]) == ["Bin A", "Bin B"]


async def test_clone_of_top_level_location_is_top_level(client):
    source = await make_storage(client, "Cabinet 1", "cabinet")
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Cabinet 2"}
    )
    [clone] = resp.json()
    assert clone["parent_id"] is None
    assert clone["path"] == []


async def test_clone_metadata_only_copied_when_requested(client):
    meta = {
        "capacity": 40,
        "dimensions": "1x2",
        "location": "Attic",
        "custom": {"a": 1},
    }
    source = await make_storage(client, "Bin A", metadata=meta)

    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    [plain] = resp.json()
    assert plain["metadata"]["capacity"] is None
    assert plain["metadata"]["location"] is None
    assert plain["metadata"]["custom"] == {}

    resp = await client.post(
        f"/api/storage/{source['id']}/clone",
        json={"name": "Bin C", "copy_metadata": True},
    )
    [with_meta] = resp.json()
    assert with_meta["metadata"] == meta


async def test_clone_multiple_copies_increment(client):
    source = await make_storage(client, "Bin A")
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B", "copies": 3}
    )
    assert resp.status_code == status.HTTP_201_CREATED
    assert [c["name"] for c in resp.json()] == ["Bin B", "Bin C", "Bin D"]
    assert len({c["id"] for c in resp.json()}) == 3


async def test_clone_name_collision_is_rejected(client):
    source = await make_storage(client, "Bin A")
    await make_storage(client, "Bin B")
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "bin b"}
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    assert "Storage name already exists" in resp.json()["detail"]
    assert "bin b" in resp.json()["detail"]


async def test_clone_multiple_is_all_or_nothing(client, test_db):
    source = await make_storage(client, "Bin A")
    await make_storage(client, "Bin D")  # third copy would collide
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B", "copies": 3}
    )
    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    assert "Bin D" in resp.json()["detail"]
    assert await test_db.storage.count_documents({}) == 2


async def test_clone_allowed_when_name_exists_under_another_parent(client):
    shelf1 = await make_storage(client, "Shelf 1", "shelf")
    shelf2 = await make_storage(client, "Shelf 2", "shelf")
    source = await make_storage(client, "Bin A", parent_id=shelf1["id"])
    await make_storage(client, "Bin B", parent_id=shelf2["id"])
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    assert resp.status_code == status.HTTP_201_CREATED


async def test_clone_copies_no_movies_or_children(client, test_db):
    source = await make_storage(client, "Bin A")
    await make_storage(client, "Sleeve", parent_id=source["id"])
    movie = await client.post(
        "/api/movies/",
        json={
            "title": "The Matrix",
            "year": 1999,
            "format": "Blu-ray",
            "storage_id": source["id"],
        },
    )
    assert movie.status_code == status.HTTP_201_CREATED, movie.text

    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    [clone] = resp.json()

    detail = (await client.get(f"/api/storage/{clone['id']}")).json()
    assert detail["movies"] == []
    assert detail["children"] == []
    original = (await client.get(f"/api/storage/{source['id']}")).json()
    assert [m["title"] for m in original["movies"]] == ["The Matrix"]
    assert len(original["children"]) == 1
    assert await test_db.movies.count_documents({}) == 1


@pytest.mark.parametrize("copies", [0, 51, -1])
async def test_clone_copies_limits(client, copies):
    source = await make_storage(client, "Bin A")
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B", "copies": copies}
    )
    assert resp.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY


async def test_clone_max_copies_allowed(client):
    source = await make_storage(client, "Bin 1")
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin 2", "copies": 50}
    )
    assert resp.status_code == status.HTTP_201_CREATED
    assert len(resp.json()) == 50
    assert resp.json()[-1]["name"] == "Bin 51"


@pytest.mark.parametrize("name", ["", "   "])
async def test_clone_blank_name_rejected(client, name):
    source = await make_storage(client, "Bin A")
    resp = await client.post(f"/api/storage/{source['id']}/clone", json={"name": name})
    assert resp.status_code == status.HTTP_422_UNPROCESSABLE_ENTITY


async def test_clone_unknown_and_invalid_source(client):
    resp = await client.post(
        "/api/storage/507f1f77bcf86cd799439011/clone", json={"name": "X"}
    )
    assert resp.status_code == status.HTTP_404_NOT_FOUND
    resp = await client.post("/api/storage/not-an-id/clone", json={"name": "X"})
    assert resp.status_code == status.HTTP_400_BAD_REQUEST


# --- suggestions -----------------------------------------------------------


async def test_clone_names_suggests_next_free_name(client):
    source = await make_storage(client, "Bin A")
    await make_storage(client, "Bin B")
    resp = await client.get(f"/api/storage/{source['id']}/clone-names")
    assert resp.status_code == status.HTTP_200_OK
    assert resp.json() == {"names": ["Bin C"], "conflicts": []}


async def test_clone_names_for_multiple_copies_and_conflicts(client):
    source = await make_storage(client, "Bin A")
    await make_storage(client, "Bin D")
    resp = await client.get(
        f"/api/storage/{source['id']}/clone-names",
        params={"name": "Bin B", "copies": 3},
    )
    assert resp.json() == {"names": ["Bin B", "Bin C", "Bin D"], "conflicts": ["Bin D"]}


async def test_clone_names_unknown_source(client):
    resp = await client.get("/api/storage/507f1f77bcf86cd799439011/clone-names")
    assert resp.status_code == status.HTTP_404_NOT_FOUND


# --- permissions -----------------------------------------------------------


async def test_read_only_user_cannot_clone_but_can_preview(client, test_db):
    source = await make_storage(client, "Bin A")
    await register(client, "reader", "reader@example.com")
    await test_db.users.update_one(
        {"username": "reader"}, {"$set": {"role": "read", "is_approved": True}}
    )
    login = await client.post(
        "/api/auth/login", json={"username": "reader", "password": PASSWORD}
    )
    reader = {"Authorization": f"Bearer {login.json()['access_token']}"}

    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}, headers=reader
    )
    assert resp.status_code == status.HTTP_403_FORBIDDEN
    assert await test_db.storage.count_documents({}) == 1
    resp = await client.get(f"/api/storage/{source['id']}/clone-names", headers=reader)
    assert resp.status_code == status.HTTP_200_OK


async def test_clone_requires_authentication(client):
    source = await make_storage(client, "Bin A")
    client.headers.pop("Authorization")
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    assert resp.status_code == status.HTTP_401_UNAUTHORIZED


# --- optional description --------------------------------------------------
# Databases created before the init script allowed it reject a null
# description, so an empty one has to be left out of the document.


async def stored(test_db, storage_id):
    return await test_db.storage.find_one({"_id": ObjectId(storage_id)})


@pytest.mark.parametrize("extra", [{}, {"description": None}])
async def test_create_and_clone_without_description(client, test_db, extra):
    source = await make_storage(client, "Bin A", **extra)
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    assert resp.status_code == status.HTTP_201_CREATED, resp.text
    clone = resp.json()[0]
    assert clone["description"] is None
    assert "description" not in await stored(test_db, source["id"])
    assert "description" not in await stored(test_db, clone["id"])


async def test_description_can_be_cleared(client, test_db):
    bin_a = await make_storage(client, "Bin A", description="Sci-fi")
    resp = await client.put(f"/api/storage/{bin_a['id']}", json={"description": None})
    assert resp.status_code == status.HTTP_200_OK, resp.text
    assert resp.json()["description"] is None
    assert "description" not in await stored(test_db, bin_a["id"])
    # An update that does not mention it leaves it alone
    await client.put(f"/api/storage/{bin_a['id']}", json={"description": "Horror"})
    resp = await client.put(f"/api/storage/{bin_a['id']}", json={"name": "Bin Z"})
    assert resp.json()["description"] == "Horror"


@pytest.mark.parametrize(
    "code, expected_status, expected_detail",
    [
        (11000, 400, "Storage name already exists"),
        (121, 500, "Failed to clone storage location"),
    ],
)
async def test_clone_reports_why_the_database_refused(
    client, monkeypatch, code, expected_status, expected_detail
):
    """Only a duplicate key means the name is taken."""
    source = await make_storage(client, "Bin A")

    async def refuse(*args, **kwargs):
        raise BulkWriteError({"writeErrors": [{"code": code, "errmsg": "refused"}]})

    monkeypatch.setattr(AsyncIOMotorCollection, "insert_many", refuse)
    logs = []
    sink = logger.add(logs.append)
    resp = await client.post(
        f"/api/storage/{source['id']}/clone", json={"name": "Bin B"}
    )
    logger.remove(sink)
    assert resp.status_code == expected_status
    assert resp.json()["detail"] == expected_detail
    assert ("refused" in "".join(logs)) == (code == 121)
