# Architecture Decision Record: Storage Tree Implementation

## Status

Accepted

## Date

2025-06-17

## Context

The media manager needs to support hierarchical organization of storage locations (cabinets, shelves, bins, drawers) with efficient querying capabilities. Key requirements include:

1. Data Structure Needs:
   - Support for parent-child relationships
   - Efficient ancestor/descendant queries
   - Support for moving subtrees
   - Prevention of cycles in the hierarchy

2. Performance Requirements:
   - Fast tree traversal operations
   - Efficient path-based queries
   - Minimal query complexity for common operations

3. MongoDB Considerations:
   - No built-in tree structure support
   - Limited transaction support
   - Efficient array querying capabilities

4. Use Cases:
   - Finding all items in a cabinet (including nested storage)
   - Moving a shelf between cabinets
   - Validating proper tree structure
   - Preventing circular references

## Decision

We will implement a materialized path pattern for the storage hierarchy with the following components:

1. Data Model:
```javascript
{
  _id: ObjectId,
  name: String,
  type: Enum['cabinet', 'shelf', 'bin', 'drawer'],
  parent_id: Optional[ObjectId],
  path: Array<ObjectId>,  // Materialized path for efficient queries
  metadata: {
    capacity: Optional[Number],
    dimensions: Optional[String],
    location: Optional[String]
  }
}
```

2. Path Management:
- Path array contains ordered list of ancestor IDs
- Service layer responsible for path generation and updates
- Model layer provides basic validation

3. Implementation Strategy:
```mermaid
graph TD
    A[Storage Service] --> B[Tree Operations]
    B --> C[Create Node]
    B --> D[Move Node]
    B --> E[Delete Node]
    B --> F[Query Tree]
    
    C --> G[Validate Parent]
    C --> H[Update Path]
    
    D --> I[Update Children]
    D --> J[Rewrite Paths]
    
    F --> K[Get Ancestors]
    F --> L[Get Descendants]
    F --> M[Get Siblings]
```

4. Validation Rules:
- Model Layer:
  - Parent ID must exist in path if present
  - Path cannot be empty if parent_id exists
  - Basic type validation
- Service Layer:
  - Full cycle detection
  - Parent existence validation
  - Type hierarchy validation
  - Cascading updates

5. Query Patterns:
```javascript
// Find all descendants
db.storage.find({ path: parentId })

// Find immediate children
db.storage.find({ parent_id: parentId })

// Find ancestors
db.storage.find({ _id: { $in: node.path } })

// Find siblings
db.storage.find({ parent_id: node.parent_id })
```

## Consequences

### Positive

- Fast querying for common operations
- Simple path-based ancestor/descendant lookups
- Easy to implement and understand
- Efficient array indexing in MongoDB
- Good read performance

### Negative

- Write operations require cascading updates
- Path array size limited by MongoDB document size
- Need to maintain path consistency
- Additional storage space for paths

### Neutral

- Trade-off between read and write performance
- Need for service layer validation
- Path updates must be atomic

## Alternatives Considered

### Parent Reference Only

Simple parent-child relationship without paths.

#### Pros
- Simpler data model
- Easier updates
- Less storage space

#### Cons
- Recursive queries needed for tree traversal
- Poor performance for deep trees
- Complex ancestor/descendant queries

### Nested Sets

Using left/right numbering for tree structure.

#### Pros
- Very efficient reads
- Good for read-heavy workloads
- Built-in ordering

#### Cons
- Complex write operations
- Expensive tree modifications
- Difficult to maintain

### Adjacency List

Using a separate collection for relationships.

#### Pros
- Flexible relationship modeling
- Good for complex relationships
- Easy to modify structure

#### Cons
- More complex queries
- Additional collection to maintain
- Performance overhead

## Compliance

- Follows MongoDB best practices for tree structures
- Implements proper validation at all levels
- Maintains data integrity constraints

## Related Decisions

- [ADR-001](001-technology-stack.md): Technology Stack Selection
- [ADR-002](002-testing-strategy.md): Testing Strategy Implementation

## References

- [MongoDB Tree Structure Documentation](https://www.mongodb.com/docs/manual/tutorial/model-tree-structures/)
- [Materialized Paths in MongoDB](https://www.mongodb.com/docs/manual/tutorial/model-tree-structures-with-materialized-paths/)
- systemPatterns.md: Tree Structure Pattern section

## Notes

The service layer implementation will be critical for maintaining path consistency. Key implementation notes:

1. Path Updates:
```python
def update_paths(node_id: str, new_parent_id: str):
    # 1. Get current node and its children
    # 2. Calculate new path
    # 3. Update node's path
    # 4. Update all children's paths
    # 5. Validate no cycles created
```

2. Performance Optimization:
- Index on `path` array
- Index on `parent_id`
- Batch updates for path modifications
- Caching for frequently accessed paths

## Addendum (2026-12-16): Storage names are unique per parent

**Status**: Accepted (issue #46)

**Change**: A storage `name` used to be unique across the whole tree (enforced in the API only). It is now unique **among siblings** (same `parent_id`; top-level locations are siblings of each other), compared **case-insensitively**. Two shelves can each hold a "Bin A", which also lets cloned or repeated containers keep tidy names.

**Where it applies**: create, rename, move to a new parent (excluding the location itself) and clone (every name of a multi-copy clone is checked first, so a clone is all or nothing).

**Database**: `ensure_storage_indexes()` (run at startup from `create_indexes()`) drops any legacy unique index on `name` alone and creates a unique compound index `(parent_id, name)` with an English, strength-2 collation. `parent_id` is null/missing for top-level items; MongoDB treats that as one value, giving "unique among top-level". Existing data already satisfied the stricter global rule apart from possible case-only duplicates, so no data rewrite is needed; if such duplicates stop the index from building, startup logs it and carries on with the API check only.

**UI consequence**: bare names are no longer unambiguous, so pickers and movie location labels show the path (`Cabinet 1 > Shelf 2 > Bin A`).

**Cloning** (`POST /api/storage/{id}/clone`): creates 1-50 siblings of a location, copying `type`, `parent_id`, `path` and `description`; `metadata` only when `copy_metadata` is true. Movies and sub-locations are never copied. Names increment from the requested name (`Bin A` → `Bin B`, `Bin Z` → `Bin AA`, `Bin 09` → `Bin 10`, otherwise `<name> copy`). `GET /api/storage/{id}/clone-names` previews the names and any conflicts.
