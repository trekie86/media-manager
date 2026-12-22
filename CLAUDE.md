# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Media Manager is a web application for managing physical media collections (movies, DVDs, Blu-rays) with hierarchical storage tracking. Built with FastAPI (Python), Svelte frontend, and MongoDB database.

**Core Problem Being Solved**: Physical media collectors lose track of where movies are stored across multiple bins, shelves, and cabinets. This app enables instant lookup of movie locations and bin contents, preventing duplicate purchases and eliminating the frustration of manual searching.

**Target Users**: Collectors with 100+ DVDs/Blu-rays using multiple storage containers, and their family members who need simple search access.

## Memory Bank (Cline Project Context)

This project was previously developed using [Cline](https://docs.cline.bot) and includes a **memory-bank/** directory containing project context files. These files provide historical context and architectural decisions:

### Memory Bank Structure

```
memory-bank/
├── projectbrief.md       # Core requirements and project goals
├── productContext.md     # Why this project exists, user experience goals
├── systemPatterns.md     # Architectural patterns and design decisions
├── techContext.md        # Technology stack and development environment
├── activeContext.md      # Current working memory and recent changes
└── progress.md           # Completed tasks and what's in progress
```

**When to reference these files:**
- **Starting new work**: Read `activeContext.md` and `progress.md` to understand current state
- **Architectural decisions**: Check `systemPatterns.md` for established patterns
- **Understanding requirements**: Review `projectbrief.md` and `productContext.md`
- **Technical setup questions**: Consult `techContext.md`

### Current Project State (from activeContext.md)

**Completed Phases:**
- ✅ Phase 1: Foundation (Docker, MongoDB, FastAPI setup)
- ✅ Phase 2A: Testing framework and authentication system (JWT-based, 89 tests passing)
- ✅ Phase 2B: OpenAPI documentation and client generation planning
- ✅ Phase 2C: OpenAPI client generation implementation (TypeScript + Python clients)

**Current Priority: Phase 3A - Frontend Development Setup**
- Set up Svelte application with generated TypeScript client
- Implement type-safe authentication UI
- Create movie catalog interface with TMDB integration
- Build storage management UI with generated API client

**Key Recent Implementations:**
- Complete movie management API with CRUD operations and TMDB integration
- Professional TMDB service with singleton pattern and dependency injection
- Generated TypeScript client (`@trekie86/media-manager-client`) for frontend
- Generated Python client for testing
- Front-end-only mock mode (MSW) with tester panel and Playwright UI tests (ADR-007)

### Future Vision (from productContext.md)

**Phase 1 (Current)**: Core functionality - movie/storage CRUD, TMDB integration, basic search, web interface

**Phase 2 (Next)**: Enhanced experience - mobile-responsive design, advanced filtering, collection statistics, bulk import/export

**Phase 3 (Future)**: Smart features - recommendation engine, loan tracking, wishlist integration, collection value tracking

**Success Metrics:**
- Find Rate: Users can locate any movie in under 30 seconds
- Accuracy: Storage locations are 95%+ accurate
- Coverage: 90%+ of movies have complete TMDB metadata
- Adoption: All family members actively use the system

## Technology Stack

- **Backend**: FastAPI (Python 3.11+), MongoDB, Pydantic
- **Frontend**: Svelte with Skeleton UI (separate frontend/ directory)
- **Infrastructure**: Docker, docker-compose
- **Testing**: pytest with comprehensive test suites
- **API**: OpenAPI/Swagger with automated client generation
- **External**: TMDB API for movie metadata

## Development Commands

### One-Command Dev Script (preferred)

`scripts/dev.ps1` (Windows/PowerShell) and `scripts/dev.sh` (bash) are the single entry point for configuring, building, testing and running the whole app. Both take the same commands. Prefer them over the individual commands below.

```powershell
.\scripts\dev.ps1 all        # fresh machine: setup -> build -> test
.\scripts\dev.ps1 run        # daily use: MongoDB + backend (:8000) + frontend (:3000)
```

```bash
./scripts/dev.sh all         # same commands on Unix/macOS/Git Bash
```

| Command | What it does |
|---------|--------------|
| `all` | `setup` + `build` + `test` |
| `setup [-recompile]` | Checks tools (uv, node, pnpm, docker), creates `.env` from `.env.example`, syncs it to `backend/.env` (forcing `MONGO_HOST=localhost`), creates `backend/.venv`, installs deps (`-recompile` re-resolves `requirements*.in`) |
| `build` | Backend import check + frontend production build |
| `test [all\|backend\|frontend] [pytest args]` | Starts MongoDB in Docker if needed, then runs tests. Extra args go to pytest, e.g. `test backend tests/unit -x` or `test backend -k storage`. Frontend runs `pnpm test` (vitest + Testing Library) when a test script exists, otherwise `svelte-check` |
| `run [all\|backend\|frontend\|docker]` | `all` (default) runs MongoDB + backend + frontend, Ctrl+C stops both; `docker` runs the full stack in compose |
| `stop [all\|backend\|frontend\|db]` | `all` (default) stops backend (:8000), frontend (:3000) and the MongoDB containers; or stop just one. Finds servers by port and command line, so it also cleans up orphans from a crashed `run`. Stopping one server leaves the other running |
| `mock` | Frontend only, API mocked in the browser (:3000). Needs just Node and pnpm. See "Testing the UI" below |
| `db [up\|down\|logs]` | Manage the MongoDB + mongo-express containers |
| `purge` / `seed` / `reset` | Dev data: `purge` deletes all users, movies and storage (asks first; `--yes`, `--keep-users`); `seed` adds sample storage/movies and one user per role (`admin`, `writer`, `reader`, `pending`, password `DevPassword1`); `reset` = purge + seed. Refuses to run against production or a non-local `MONGO_HOST`. Implemented in `backend/scripts/dev_data.py` |
| `lint` / `format` | flake8 + black (backend), svelte-check (frontend) / black |
| `clients` | Regenerate OpenAPI clients (backend must be running on :8000) |
| `clean` | Remove build output and caches (keeps `.venv` and `node_modules`) |
| `doctor` | Check prerequisites only |

Run with no arguments for the full help. Notes:
- The root `.env` keeps the Docker value `MONGO_HOST=mongodb`; the script writes a `localhost` copy to `backend/.env` for host-run backend and tests. Edit the root `.env`, then re-run `setup`.
- Docker Desktop must be running for `test` and `run` (MongoDB runs in a container).
- When adding a new workflow step (new service, new build artifact), add it to both `dev.ps1` and `dev.sh`.

### Backend Development

```bash
# Navigate to backend directory
cd backend

# Initial setup (creates virtual environment and installs dependencies)
# Unix/macOS:
./scripts/setup_dev.sh
# Windows:
.\scripts\setup_dev.ps1

# Activate virtual environment
# Unix/macOS:
source .venv/bin/activate
# Windows:
.\.venv\Scripts\Activate.ps1

# Start backend server (requires MongoDB running)
python -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

# Run tests
pytest

# Run tests with coverage
pytest --cov=app

# Format code
python -m black app/

# Lint code
python -m flake8 app/
python -m black --check app/
```

### Frontend Development

```bash
cd frontend

# Install dependencies
pnpm install

# Start dev server
pnpm dev
```

### OpenAPI Client Generation

The project uses OpenAPI Generator for type-safe API clients. Backend must be running on http://localhost:8000.

```bash
# Generate all clients (TypeScript, Python, OpenAPI spec)
npm run generate:clients

# Generate specific clients
npm run generate:typescript    # TypeScript client for frontend
npm run generate:python       # Python client for testing

# Validate generated clients
npm run validate:clients
npm run validate:typescript
npm run validate:python

# Watch backend files and auto-regenerate on changes
npm run watch:openapi
```

Generated clients are created in `generated/` directory (excluded from git).

### Testing the UI

`pnpm test` (jsdom) and `pnpm check` are not enough when a change touches layout, responsiveness or styling, spans several pages, or involves anything jsdom can't render (real navigation, hover, scrolling, images). Then drive the app in a real browser in mock mode. All commands run from `frontend/`.

```bash
pnpm exec playwright install chromium   # once; skip if a browser is already provided
pnpm test:e2e                           # all UI tests, desktop and mobile (starts its own server)
pnpm test:e2e storage --project=desktop # one spec, one size
pnpm test:build                         # mock stays out of production builds
pnpm dev:mock                           # mock app on http://localhost:3000, for your own scripts
```

**Set up a state without clicking.** Add URL parameters; they apply once and are then removed from the address:

| Parameter | Values |
|-----------|--------|
| `mockRole` | `admin`, `writer`, `reader`, `pending`, or a username |
| `mockPreset` | `default`, `empty`, `large`, `edge` |
| `mockSeed`, `mockMovies`, `mockLocations`, `mockDepth`, `mockUsers` | generate data (any one of them replaces the dataset) |
| `mockError` | `401`, `403`, `404`, `422`, `500` |
| `mockErrorArea` | `all`, `auth`, `users`, `movies`, `storage`, `genres` |
| `mockErrorWrites` | `1` = only fail POST/PUT/DELETE |
| `mockLatency` | milliseconds |
| `mockOffline` | `1` |
| `mockTmdb` | `down`, `rate_limited`, `bad_key`, `no_key` |
| `mockReset` | `1` = default data and settings |

Settings and data persist in `localStorage` (a new Playwright context starts clean). Once running, `window.__mediaManagerMock` offers `loadPreset`, `generate`, `loginAs`, `configure`, `add`, `update`, `remove`, `export`, `import` and `reset`; `configure` applies to the next request, the others need a reload. `body[data-ready]` appears when the app is interactive.

**Screenshots and console errors** (with `pnpm dev:mock` running):

```bash
node --input-type=module <<'EOF'
import { chromium, devices } from '@playwright/test';
const browser = await chromium.launch();
for (const [name, device] of [['desktop', devices['Desktop Chrome']], ['mobile', devices['Pixel 7']]]) {
	const page = await (await browser.newContext(device)).newPage();
	page.on('console', (m) => m.type() === 'error' && console.log(name, m.text()));
	await page.goto('http://localhost:3000/movies?mockRole=admin&mockPreset=edge');
	await page.locator('body[data-ready]').waitFor();
	await page.waitForLoadState('networkidle');
	await page.screenshot({ path: `test-results/${name}-movies.png` });
	// anything reaching past the right edge is clipped or scrolls sideways
	const wide = await page.evaluate(() =>
		[...document.querySelectorAll('main *')].some((el) => el.getBoundingClientRect().right > innerWidth + 1)
	);
	console.log(name, 'content past the right edge:', wide);
}
await browser.close();
EOF
```

**What to check:** empty, large and edge-case data; each role (including pending); API failures and offline; browser console errors; horizontal scrolling. The app is not yet mobile-responsive (#54), so some mobile tests are marked `fixme`; remove those as the layout is fixed.

**When the mock is not enough:** run the real stack (`scripts/dev.sh run`) for anything about backend behaviour, database queries, authentication tokens, TMDB, or an API contract change. When you change a backend route, rule or message, update `frontend/src/mock/backend.ts` to match.

### Full Stack Development

```bash
# Start all services in Docker
docker compose up -d

# Start only MongoDB (for local backend development)
docker compose up -d mongodb mongo-express

# View logs
docker compose logs -f

# Stop services
docker compose down
```

### Running Tests

```bash
# Backend tests
cd backend
pytest

# Frontend tests (vitest + @testing-library/svelte)
cd frontend
pnpm test

# All tests from root
npm test
```

## Architecture

### Backend Structure

The backend follows a layered architecture with clear separation of concerns:

```
backend/app/
├── api/            # API route handlers (auth, movies, storage)
├── core/           # Core config, health checks
├── db/             # Database connection and base operations
├── models/         # Pydantic models (movie, storage, user, responses)
└── services/       # Business logic layer (TMDB service)
```

**Key Patterns**:
- **Repository Pattern**: Database operations abstracted in models
- **Service Layer**: Business logic in services/ (e.g., TMDB integration)
- **Dependency Injection**: FastAPI's built-in DI for database connections, config
- **Singleton Pattern**: TMDB service managed as singleton with lifecycle hooks

### Storage Hierarchy (Materialized Path Pattern)

The storage system uses a **materialized path pattern** for hierarchical organization:

**Schema**:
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

**Key Operations**:
- Fast descendant queries: `db.storage.find({ path: parentId })`
- Immediate children: `db.storage.find({ parent_id: parentId })`
- Moving nodes requires cascading path updates to all descendants
- Service layer handles path generation, cycle detection, and validation

**Important**: Tree structure validation happens at both model level (basic checks) and service level (full cycle detection, parent existence).

### MongoDB ID Handling

**Critical Pattern**: Always convert between string IDs (API) and ObjectId (MongoDB):

1. **API Input**: Accept string IDs, convert to ObjectId before MongoDB operations
2. **MongoDB Operations**: Use ObjectId for all queries and storage
3. **API Response**: Convert ObjectId to string before returning responses
4. **Error Handling**: Catch ObjectId conversion errors, return appropriate HTTP codes

Example:
```python
# API receives string ID
storage_id = "507f1f77bcf86cd799439011"

# Convert to ObjectId for MongoDB query
from bson import ObjectId
storage_obj = ObjectId(storage_id)
db.storage.find_one({"_id": storage_obj})

# Convert back to string for response
response = {"id": str(doc["_id"]), ...}
```

### TMDB Integration

Professional service architecture with:
- Singleton pattern via FastAPI dependency injection
- Persistent HTTP client with connection pooling
- Automatic image URL generation (poster, backdrop)
- Graceful degradation on service failures
- Rate limiting and timeout handling
- Service lifecycle management (startup/shutdown)

Location: `backend/app/services/tmdb.py`

### Testing Strategy

**Test Organization**:
```
backend/tests/
├── unit/           # Models, services, utilities
├── integration/    # Database, TMDB, API integration
├── functional/     # Auth flow, movie management, storage operations
└── performance/    # Query performance, API response time
```

**Key Testing Patterns**:
- Isolated test database per session with automatic cleanup
- FastAPI test client fixtures
- Mocked TMDB responses
- Tree operation validation tests
- MongoDB ObjectId conversion tests

Run specific test categories:
```bash
pytest tests/unit/          # Unit tests only
pytest tests/integration/   # Integration tests
pytest -k "storage"         # Tests matching "storage"
pytest tests/unit/test_storage.py::test_create_storage  # Specific test
```

## Environment Configuration

Required environment variables (copy `.env.example` to `.env`):

```bash
# TMDB API
TMDB_API_KEY=your_tmdb_api_key

# MongoDB
MONGO_HOST=localhost        # Use 'localhost' for local dev, 'mongodb' for Docker
MONGO_PORT=27017
MONGO_USER=mediamanager
MONGO_PASSWORD=your_password
MONGO_DB=mediamanager
```

**Important**: When running backend locally, use `MONGO_HOST=localhost`. When running in Docker, use `MONGO_HOST=mongodb`.

## Documentation

The project uses Architecture Decision Records (ADRs) in `docs/adr/`:

- **ADR-001**: Technology stack decisions (Svelte, FastAPI, MongoDB, Docker)
- **ADR-002**: Testing strategy implementation (pytest, multi-layered testing)
- **ADR-003**: Storage tree implementation (materialized path pattern)
- **ADR-004**: OpenAPI client generation architecture (TypeScript/Python clients)

**When to create an ADR** (follow `docs/adr/template.md`):
- Major dependency changes
- Architectural pattern changes
- New integration patterns
- Database schema changes

### Maintaining the Memory Bank (for Cline users)

If continuing development with Cline, update the memory bank files after significant changes:

1. **activeContext.md**: Update after completing features, changing focus, or making architectural decisions
2. **progress.md**: Mark tasks complete, add new tasks, update phase status
3. **systemPatterns.md**: Document new patterns, architectural decisions, or integration approaches
4. **techContext.md**: Update when adding dependencies, changing dev workflow, or adding integrations

Reference: [Cline Memory Bank Documentation](https://docs.cline.bot/prompting/cline-memory-bank)

## API Documentation

When backend is running:
- Swagger UI: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc
- OpenAPI spec: http://localhost:8000/openapi.json

## Common Development Workflows

### Adding a New API Endpoint

1. Define Pydantic models in `backend/app/models/`
2. Create API route handler in `backend/app/api/`
3. Add route to `backend/app/main.py`
4. Write tests in `backend/tests/`
5. Regenerate API clients: `npm run generate:clients`

### Modifying Storage Tree Structure

1. Update models in `backend/app/models/storage.py`
2. Update service layer validation and path management
3. Update tests for tree operations
4. Consider impact on existing data (migration if needed)

### Integrating External Services

Follow TMDB service pattern:
- Create service class in `backend/app/services/`
- Use singleton pattern with startup/shutdown lifecycle
- Implement graceful degradation
- Add comprehensive error handling
- Mock in tests

### Working with MongoDB

- Use `backend/app/db/connection.py` for database connection
- All MongoDB operations should use ObjectId internally
- Convert to/from strings at API boundaries
- Use proper indexing for path arrays in storage collection

## Code Style

- **Backend**: Follow black formatting, flake8 linting
- **Frontend**: Follow project's ESLint/Prettier config
- **Prefer composition over inheritance**
- **Use type hints in Python code**
- **OpenAPI Generator**: Generated code goes in `generated/`, always regenerate after API changes

## Key Project Insights (from Memory Bank)

### Development Philosophy

1. **Test-Driven Development**: The project follows TDD with comprehensive test coverage (89 tests, 62% coverage). Always write tests for new features.

2. **Service-Oriented Architecture**: Business logic lives in the service layer (`backend/app/services/`), not in route handlers. The TMDB service exemplifies this pattern with singleton management and lifecycle hooks.

3. **Type Safety End-to-End**: The OpenAPI client generation ensures type safety from Python Pydantic models through to TypeScript frontend, eliminating integration bugs.

4. **User Experience First**: Architecture decisions prioritize the core user problem: "Where did I put The Matrix?" The entire system is optimized for fast movie location lookup (sub-second response times).

### Technical Lessons Learned

From `activeContext.md` and development sessions:

- **MongoDB Schema Validation**: Requires careful None/null value handling in Pydantic models
- **Exception Handling Order**: Critical for proper HTTP status codes; specific exceptions must be caught before generic ones
- **ObjectId Conversion**: Always convert at API boundaries; MongoDB uses ObjectId internally, API uses strings
- **Path Array Indexing**: Essential for performance in storage tree queries; index the `path` array field
- **TMDB Integration**: Graceful degradation is critical; the app must work even if TMDB API is down

### Common Patterns to Follow

1. **Repository Pattern**: Database operations abstracted in models, not scattered in routes
2. **Dependency Injection**: Use FastAPI's `Depends()` for database connections, services, auth
3. **Singleton Services**: External services (TMDB) use singleton pattern with app lifecycle management
4. **Materialized Path**: Storage hierarchy uses path arrays for efficient tree queries
5. **Comprehensive Testing**: Every new feature needs unit tests, integration tests, and API tests

### User Experience Goals

From `productContext.md`:

- **Speed**: Movie lookup must be sub-second
- **Accuracy**: Storage locations must be 95%+ accurate
- **Simplicity**: One-click movie lookup, minimal data entry
- **Visual Organization**: Storage hierarchy mirrors physical layout
- **Family-Friendly**: Simple enough for all household members

## Important Notes

- The `generated/` directory is excluded from git; always regenerate after pulling API changes
- Storage tree operations require careful path management to maintain consistency
- TMDB service is initialized at app startup; don't create separate instances
- Test database is isolated and automatically cleaned between test runs
- MongoDB connection uses connection pooling; don't create additional connections
- Always activate virtual environment before backend development
- Client generation requires backend server running on port 8000
- **Memory Bank**: If using Cline, keep `activeContext.md` and `progress.md` updated as the source of truth

## Agent skills

### Issue tracker

Issues live in GitHub Issues (trekie86/media-manager), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`. See `docs/agents/domain.md`.
