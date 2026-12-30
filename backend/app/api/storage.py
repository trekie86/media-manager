"""Storage routes for managing storage locations."""

import copy
from typing import List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query, status
from loguru import logger
from pymongo.collation import Collation
from pymongo.errors import BulkWriteError, DuplicateKeyError

from app.db.connection import get_database
from app.models.storage import (
    CloneNamesResponse,
    StorageCloneRequest,
    StorageResponse,
    StorageUpdate,
    StorageTreeResponse,
)
from app.services.storage_names import (
    MAX_COPIES,
    find_conflicts,
    name_key,
    name_sequence,
    suggest_start_name,
)

# Setup router
router = APIRouter()

# Names are unique per parent, ignoring case ("Bin A" == "bin a").
NAME_COLLATION = Collation(locale="en", strength=2)
NAME_EXISTS_DETAIL = "Storage name already exists"


async def name_taken(
    db, name: str, parent_oid: Optional[ObjectId], exclude_id: Optional[ObjectId] = None
) -> bool:
    """True if a sibling under ``parent_oid`` (None = top level) has this name."""
    query = {"name": name, "parent_id": parent_oid}
    if exclude_id is not None:
        query["_id"] = {"$ne": exclude_id}
    return (
        await db.storage.find_one(
            query, collation=NAME_COLLATION, projection={"_id": 1}
        )
        is not None
    )


async def sibling_name_keys(db, parent_oid: Optional[ObjectId]) -> set:
    """Normalised names of every location under ``parent_oid``."""
    cursor = db.storage.find({"parent_id": parent_oid}, {"name": 1})
    return {name_key(doc["name"]) async for doc in cursor}


def without_empty_description(doc: dict) -> dict:
    """Leave out a null description: existing databases only accept a string."""
    if doc.get("description") is None:
        doc.pop("description", None)
    return doc


def is_duplicate_key(error: DuplicateKeyError | BulkWriteError) -> bool:
    """True if a write was refused by a unique index and for no other reason."""
    if isinstance(error, DuplicateKeyError):
        return True
    codes = {e.get("code") for e in (error.details or {}).get("writeErrors", [])}
    return codes == {11000}


def storage_to_response(doc: dict) -> StorageResponse:
    """Convert a storage document to a response model."""
    return StorageResponse(
        id=str(doc["_id"]),
        name=doc["name"],
        description=doc.get("description"),
        type=doc["type"],
        parent_id=str(doc["parent_id"]) if doc.get("parent_id") else None,
        path=[str(p) for p in doc.get("path", [])],
        metadata=doc.get("metadata") or {},
    )


@router.post("", response_model=StorageResponse, status_code=status.HTTP_201_CREATED)
async def create_storage(storage_data_input: dict, db=Depends(get_database)):
    """Create a new storage location."""
    # Initialize path as empty list if not set
    if "path" not in storage_data_input:
        storage_data_input["path"] = []

    # If parent_id is provided, validate it exists and update path
    if "parent_id" in storage_data_input and storage_data_input["parent_id"]:
        try:
            parent_oid = ObjectId(storage_data_input["parent_id"])
            parent = await db.storage.find_one({"_id": parent_oid})
            if not parent:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Parent storage location not found",
                )

            # Set path based on parent's path
            parent_path = parent.get("path", [])
            # Convert path to ObjectId for MongoDB
            storage_data_input["path"] = parent_path + [parent_oid]
        except Exception as e:
            if "Invalid ObjectId" in str(e):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid parent ID format",
                )
            raise

    # Names only have to be unique among siblings (same parent)
    parent_for_check = (
        ObjectId(storage_data_input["parent_id"])
        if storage_data_input.get("parent_id")
        else None
    )
    if await name_taken(db, storage_data_input["name"], parent_for_check):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=NAME_EXISTS_DETAIL,
        )

    # Create storage document
    try:
        # Convert to dict for MongoDB
        storage_dict = without_empty_description(dict(storage_data_input))

        # Convert parent_id to ObjectId if present
        if "parent_id" in storage_dict and storage_dict["parent_id"]:
            storage_dict["parent_id"] = ObjectId(storage_dict["parent_id"])

        result = await db.storage.insert_one(storage_dict)
        storage_id = str(result.inserted_id)

        # Retrieve the created storage for response
        created_storage = await db.storage.find_one({"_id": result.inserted_id})

        # Convert ObjectId to string for response
        response_data = {
            "id": storage_id,
            "name": created_storage["name"],
            "description": created_storage.get("description"),
            "type": created_storage["type"],
            "parent_id": (
                str(created_storage["parent_id"])
                if created_storage.get("parent_id")
                else None
            ),
            "path": [str(p) for p in created_storage.get("path", [])],
            "metadata": created_storage.get("metadata", {}),
        }

        return StorageResponse(**response_data)
    except DuplicateKeyError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=NAME_EXISTS_DETAIL,
        )


@router.get("", response_model=List[StorageResponse])
async def list_storage(
    parent_id: Optional[str] = None,
    type: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    db=Depends(get_database),
):
    """List storage locations with optional filtering."""
    # Build query
    query = {}
    if parent_id:
        try:
            query["parent_id"] = ObjectId(parent_id)
        except Exception:
            # If invalid ObjectId, return empty list (no results will match)
            return []
    if type:
        query["type"] = type

    # Execute query
    cursor = db.storage.find(query).skip(skip).limit(limit)
    storage_list = await cursor.to_list(length=limit)

    # Convert to response models
    result = []
    for item in storage_list:
        # Convert ObjectId to string
        item_dict = {
            "id": str(item["_id"]),
            "name": item["name"],
            "description": item.get("description"),
            "type": item["type"],
            "parent_id": str(item["parent_id"]) if item.get("parent_id") else None,
            "path": [str(p) for p in item.get("path", [])],
            "metadata": item.get("metadata", {}),
        }
        result.append(StorageResponse(**item_dict))

    return result


@router.get("/{storage_id}", response_model=StorageResponse)
async def get_storage(storage_id: str, db=Depends(get_database)):
    """Get a specific storage location by ID."""
    try:
        storage = await db.storage.find_one({"_id": ObjectId(storage_id)})
        if not storage:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Storage location not found",
            )

        # Get movies in this storage location
        movies_cursor = db.movies.find({"storage_id": ObjectId(storage_id)})
        movies = await movies_cursor.to_list(length=100)

        # Convert movie ObjectIds to strings
        movies_list = []
        for movie in movies:
            movie_dict = {
                "id": str(movie["_id"]),
                "title": movie["title"],
                "year": movie["year"],
                "format": movie["format"],
                "storage_id": str(movie["storage_id"]),
                "tmdb_id": movie.get("tmdb_id"),
                "genre": movie.get("genre", []),
                "runtime": movie.get("runtime"),
                "cover_image": movie.get("cover_image"),
            }
            movies_list.append(movie_dict)

        # Get children storage locations
        children_cursor = db.storage.find({"parent_id": ObjectId(storage_id)})
        children = await children_cursor.to_list(length=100)

        # Convert children ObjectIds to strings
        children_list = []
        for child in children:
            child_dict = {
                "id": str(child["_id"]),
                "name": child["name"],
                "description": child.get("description"),
                "type": child["type"],
                "parent_id": (
                    str(child["parent_id"]) if child.get("parent_id") else None
                ),
                "path": [str(p) for p in child.get("path", [])],
                "metadata": child.get("metadata", {}),
            }
            children_list.append(StorageResponse(**child_dict))

        # Build response
        response_data = {
            "id": str(storage["_id"]),
            "name": storage["name"],
            "description": storage.get("description"),
            "type": storage["type"],
            "parent_id": (
                str(storage["parent_id"]) if storage.get("parent_id") else None
            ),
            "path": [str(p) for p in storage.get("path", [])],
            "metadata": storage.get("metadata", {}),
            "movies": movies_list,
            "children": children_list,
        }

        return StorageResponse(**response_data)
    except Exception as e:
        if "Invalid ObjectId" in str(e):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid storage ID format",
            )
        raise


@router.get("/{storage_id}/tree", response_model=StorageTreeResponse)
async def get_storage_tree(storage_id: str, db=Depends(get_database)):
    """Get a storage location with its full tree (ancestors and descendants)."""
    try:
        storage_oid = ObjectId(storage_id)

        # Get the storage location
        storage = await db.storage.find_one({"_id": storage_oid})
        if not storage:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Storage location not found",
            )

        # Get ancestors
        ancestors = []
        ancestors_list = []
        if storage.get("path"):
            ancestor_ids = [
                ObjectId(p) if isinstance(p, str) else p
                for p in storage.get("path", [])
            ]
            ancestors_cursor = db.storage.find({"_id": {"$in": ancestor_ids}})
            ancestors = await ancestors_cursor.to_list(length=100)

            # Convert ancestor ObjectIds to strings for response
            for ancestor in ancestors:
                ancestor_dict = {
                    "id": str(ancestor["_id"]),
                    "name": ancestor["name"],
                    "description": ancestor.get("description"),
                    "type": ancestor["type"],
                    "parent_id": (
                        str(ancestor["parent_id"])
                        if ancestor.get("parent_id")
                        else None
                    ),
                    "path": [str(p) for p in ancestor.get("path", [])],
                    "metadata": ancestor.get("metadata", {}),
                }
                ancestors_list.append(ancestor_dict)

        # Get descendants (all storage items that have this ID in their path)
        descendants_cursor = db.storage.find({"path": storage_oid})
        descendants = await descendants_cursor.to_list(length=1000)

        # Convert descendant ObjectIds to strings for response
        descendants_list = []
        for descendant in descendants:
            descendant_dict = {
                "id": str(descendant["_id"]),
                "name": descendant["name"],
                "description": descendant.get("description"),
                "type": descendant["type"],
                "parent_id": (
                    str(descendant["parent_id"])
                    if descendant.get("parent_id")
                    else None
                ),
                "path": [str(p) for p in descendant.get("path", [])],
                "metadata": descendant.get("metadata", {}),
            }
            descendants_list.append(descendant_dict)

        # Get movies in this storage location
        movies_cursor = db.movies.find({"storage_id": storage_oid})
        movies = await movies_cursor.to_list(length=100)

        # Convert movie ObjectIds to strings for response
        movies_list = []
        for movie in movies:
            movie_dict = {
                "id": str(movie["_id"]),
                "title": movie["title"],
                "year": movie["year"],
                "format": movie["format"],
                "storage_id": str(movie["storage_id"]),
                "tmdb_id": movie.get("tmdb_id"),
                "genre": movie.get("genre", []),
                "runtime": movie.get("runtime"),
                "cover_image": movie.get("cover_image"),
            }
            movies_list.append(movie_dict)

        # Get immediate children
        children_cursor = db.storage.find({"parent_id": storage_oid})
        children = await children_cursor.to_list(length=100)

        # Convert children ObjectIds to strings for response
        children_list = []
        for child in children:
            child_dict = {
                "id": str(child["_id"]),
                "name": child["name"],
                "description": child.get("description"),
                "type": child["type"],
                "parent_id": (
                    str(child["parent_id"]) if child.get("parent_id") else None
                ),
                "path": [str(p) for p in child.get("path", [])],
                "metadata": child.get("metadata", {}),
            }
            children_list.append(child_dict)

        # Build response
        response_data = {
            "id": str(storage["_id"]),
            "name": storage["name"],
            "description": storage.get("description"),
            "type": storage["type"],
            "parent_id": (
                str(storage["parent_id"]) if storage.get("parent_id") else None
            ),
            "path": [str(p) for p in storage.get("path", [])],
            "metadata": storage.get("metadata", {}),
            "movies": movies_list,
            "children": [StorageResponse(**child) for child in children_list],
            "ancestors": [StorageResponse(**ancestor) for ancestor in ancestors_list],
            "descendants": [
                StorageResponse(**descendant) for descendant in descendants_list
            ],
        }

        return StorageTreeResponse(**response_data)
    except Exception as e:
        if "Invalid ObjectId" in str(e):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid storage ID format",
            )
        raise


async def _get_source(db, storage_id: str) -> dict:
    """Load the storage location to clone or raise 400/404."""
    try:
        source_oid = ObjectId(storage_id)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid storage ID format",
        )
    source = await db.storage.find_one({"_id": source_oid})
    if not source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Storage location not found",
        )
    return source


@router.get("/{storage_id}/clone-names", response_model=CloneNamesResponse)
async def preview_clone_names(
    storage_id: str,
    name: Optional[str] = Query(None, description="Name for the first clone"),
    copies: int = Query(1, ge=1, le=MAX_COPIES),
    db=Depends(get_database),
):
    """Preview the names a clone would create (suggests one if no name given)."""
    source = await _get_source(db, storage_id)
    taken = await sibling_name_keys(db, source.get("parent_id"))

    start = name.strip() if name else ""
    if not start:
        start = suggest_start_name(source["name"], lambda n: name_key(n) in taken)
    names = name_sequence(start, copies)
    return CloneNamesResponse(names=names, conflicts=find_conflicts(names, taken))


@router.post(
    "/{storage_id}/clone",
    response_model=List[StorageResponse],
    status_code=status.HTTP_201_CREATED,
)
async def clone_storage(
    storage_id: str, clone_request: StorageCloneRequest, db=Depends(get_database)
):
    """Clone a storage location as siblings with new names.

    Copies type, parent, description and (optionally) metadata. Movies and
    sub-locations are never copied. All copies are created or none are.
    """
    source = await _get_source(db, storage_id)
    parent_oid = source.get("parent_id")

    names = name_sequence(clone_request.name, clone_request.copies)
    conflicts = find_conflicts(names, await sibling_name_keys(db, parent_oid))
    if conflicts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{NAME_EXISTS_DETAIL}: {', '.join(conflicts)}",
        )

    metadata = (
        copy.deepcopy(source.get("metadata") or {})
        if (clone_request.copy_metadata)
        else {}
    )
    docs = []
    for new_name in names:
        doc = {
            "name": new_name,
            "description": source.get("description"),
            "type": source["type"],
            "path": list(source.get("path", [])),
            "metadata": copy.deepcopy(metadata),
        }
        if parent_oid is not None:
            doc["parent_id"] = parent_oid
        docs.append(without_empty_description(doc))

    try:
        result = await db.storage.insert_many(docs, ordered=True)
    except (DuplicateKeyError, BulkWriteError) as e:
        # Undo anything that was inserted.
        await db.storage.delete_many(
            {"_id": {"$in": [d["_id"] for d in docs if "_id" in d]}}
        )
        if is_duplicate_key(e):  # lost a race with another writer
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=NAME_EXISTS_DETAIL,
            )
        logger.error(f"Database refused to clone storage {storage_id}: {e.details}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to clone storage location",
        )

    return [
        storage_to_response({**d, "_id": i}) for d, i in zip(docs, result.inserted_ids)
    ]


@router.put("/{storage_id}", response_model=StorageResponse)
async def update_storage(
    storage_id: str, storage_data: StorageUpdate, db=Depends(get_database)
):
    """Update a storage location."""
    try:
        storage_oid = ObjectId(storage_id)

        # Check if storage exists
        storage = await db.storage.find_one({"_id": storage_oid})
        if not storage:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Storage location not found",
            )

        # Prepare update data
        update_data = storage_data.model_dump(exclude_unset=True)

        # Renaming within the current parent must stay unique among siblings
        if "name" in update_data and "parent_id" not in update_data:
            if await name_taken(
                db,
                update_data["name"],
                storage.get("parent_id"),
                exclude_id=storage_oid,
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=NAME_EXISTS_DETAIL,
                )

        # If parent_id is being updated, validate and update path
        if "parent_id" in update_data:
            # Prevent circular references
            if update_data["parent_id"] == storage_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Storage location cannot be its own parent",
                )

            # Convert parent_id to ObjectId
            parent_oid = ObjectId(update_data["parent_id"])
            update_data["parent_id"] = parent_oid

            # Check if new parent exists
            parent = await db.storage.find_one({"_id": parent_oid})
            if not parent:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Parent storage location not found",
                )

            # Check if new parent is not a descendant of this storage
            if storage_oid in parent.get("path", []):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot set a descendant as parent (would create a cycle)",
                )

            # Update path
            update_data["path"] = parent.get("path", []) + [parent_oid]

            # Moving may collide with a sibling name under the new parent
            moved_name = update_data.get("name", storage["name"])
            if await name_taken(db, moved_name, parent_oid, exclude_id=storage_oid):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=NAME_EXISTS_DETAIL,
                )

            # Update paths of all descendants
            new_path_prefix = update_data["path"] + [storage_oid]

            # Find all descendants
            descendants = await db.storage.find({"path": storage_oid}).to_list(
                length=1000
            )

            # Update each descendant's path
            for descendant in descendants:
                # Find where in the path the current storage appears
                idx = [str(p) for p in descendant["path"]].index(str(storage_oid))
                # Replace the path up to and including the current storage
                descendant_new_path = new_path_prefix + descendant["path"][idx + 1 :]
                await db.storage.update_one(
                    {"_id": descendant["_id"]}, {"$set": {"path": descendant_new_path}}
                )

        # Update the storage document; a null description clears it
        changes = {}
        if "description" in update_data and update_data["description"] is None:
            changes["$unset"] = {"description": ""}
        changes["$set"] = without_empty_description(update_data)
        try:
            await db.storage.update_one({"_id": storage_oid}, changes)
        except DuplicateKeyError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=NAME_EXISTS_DETAIL,
            )

        # Get updated storage
        updated_storage = await db.storage.find_one({"_id": storage_oid})

        # Create response data with proper ID field
        response_data = {
            "id": str(updated_storage["_id"]),
            "name": updated_storage["name"],
            "description": updated_storage.get("description"),
            "type": updated_storage["type"],
            "parent_id": (
                str(updated_storage["parent_id"])
                if updated_storage.get("parent_id")
                else None
            ),
            "path": [str(p) for p in updated_storage.get("path", [])],
            "metadata": updated_storage.get("metadata", {}),
        }

        return StorageResponse(**response_data)
    except Exception as e:
        if "Invalid ObjectId" in str(e):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid storage ID format",
            )
        raise


@router.delete("/{storage_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_storage(storage_id: str, db=Depends(get_database)):
    """Delete a storage location."""
    try:
        storage_oid = ObjectId(storage_id)

        # Check if storage exists
        storage = await db.storage.find_one({"_id": storage_oid})
        if not storage:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Storage location not found",
            )

        # Check if storage has children
        children_count = await db.storage.count_documents({"parent_id": storage_oid})
        if children_count > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete storage with children. Delete children first.",
            )

        # Check if storage has movies
        movies_count = await db.movies.count_documents({"storage_id": storage_oid})
        if movies_count > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete storage with movies. Move or delete them first.",
            )

        # Delete storage
        await db.storage.delete_one({"_id": storage_oid})

        return None
    except Exception as e:
        if "Invalid ObjectId" in str(e):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid storage ID format",
            )
        raise
