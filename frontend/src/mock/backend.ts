/**
 * The backend's rules, over an in-memory MockData. No MSW or browser APIs here:
 * handlers.ts turns HTTP requests into these calls. Keep it in step with
 * backend/app/api/ (status codes and `detail` text are what the UI shows).
 */
import type { TokenResponse, UserResponse, UserRole } from '$lib/api/auth';
import type { Movie, TmdbMovie, TmdbMovieDetails, TmdbSearchResult } from '$lib/api/movies';
import type { CloneNames, Storage, StorageMetadata } from '$lib/api/storage';
import { CATALOGUE, GENRES, posterPath, posterUrl, type CatalogueMovie } from './catalogue';
import { isObjectId, nextId } from './ids';
import { nameKey, nameSequence, suggestStartName } from './names';
import type { MockData, MockUser, TmdbMode } from './types';

export interface ValidationIssue {
	type: string;
	loc: (string | number)[];
	msg: string;
}

export class HttpError extends Error {
	constructor(
		public status: number,
		public detail: string | ValidationIssue[]
	) {
		super(typeof detail === 'string' ? detail : (detail[0]?.msg ?? 'Invalid request'));
		this.name = 'HttpError';
	}
}

const fail = (status: number, detail: string): never => {
	throw new HttpError(status, detail);
};

const invalid = (issues: ValidationIssue[]) => {
	if (issues.length) throw new HttpError(422, issues);
};

const issue = (loc: (string | number)[], msg: string): ValidationIssue => ({
	type: 'value_error',
	loc,
	msg
});

export type Body = Record<string, unknown>;

const ROLE_LEVEL: Record<UserRole, number> = { read: 1, write: 2, admin: 3 };
const FORMATS = ['DVD', 'Blu-ray', 'Digital'];
const STORAGE_TYPES = ['cabinet', 'shelf', 'bin', 'drawer'];
const NAME_EXISTS = 'Storage name already exists';
const MAX_COPIES = 50;

export const tokenFor = (username: string) => `mock.${username}`;

// ── Response shapes ──────────────────────────────────────────────────────────
// The backend sends explicit nulls for unset fields, so these do too.

const orNull = <T>(value: T | undefined): T => (value ?? null) as T;

function userOut({ password: _, ...user }: MockUser): UserResponse {
	return { ...user, email: orNull(user.email) };
}

function movieOut(m: Movie): Movie {
	return {
		id: m.id,
		title: m.title,
		year: m.year,
		format: m.format,
		storage_id: m.storage_id,
		tmdb_id: orNull(m.tmdb_id),
		genre_ids: orNull(m.genre_ids),
		runtime: orNull(m.runtime),
		cover_image: orNull(m.cover_image)
	};
}

function metadataOut(metadata: StorageMetadata | undefined): StorageMetadata {
	return {
		capacity: orNull(metadata?.capacity),
		dimensions: orNull(metadata?.dimensions),
		location: orNull(metadata?.location),
		custom: metadata?.custom ?? {}
	};
}

function storageOut(s: Storage): Storage {
	return {
		id: s.id,
		name: s.name,
		description: orNull(s.description),
		type: s.type,
		parent_id: s.parent_id ?? null,
		path: [...s.path],
		metadata: metadataOut(s.metadata)
	};
}

// ── Validation ───────────────────────────────────────────────────────────────

function movieIssues(body: Body, partial: boolean): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	const given = (field: string) => body[field] !== undefined && body[field] !== null;
	const bad = (field: string, msg: string) => issues.push(issue(['body', field], msg));

	if (!partial) {
		for (const field of ['title', 'year', 'format', 'storage_id']) {
			if (!given(field)) bad(field, 'Field required');
		}
	}
	if (given('title') && typeof body.title !== 'string') bad('title', 'Input should be a valid string');
	if (given('year')) {
		const year = body.year as number;
		if (!Number.isInteger(year)) bad('year', 'Input should be a valid integer');
		else if (year < 1900) bad('year', 'Input should be greater than or equal to 1900');
		else if (year > 2100) bad('year', 'Input should be less than or equal to 2100');
	}
	if (given('format') && !FORMATS.includes(body.format as string)) {
		bad('format', "Input should be 'DVD', 'Blu-ray' or 'Digital'");
	}
	if (given('runtime')) {
		if (!Number.isInteger(body.runtime)) bad('runtime', 'Input should be a valid integer');
		else if ((body.runtime as number) < 0) bad('runtime', 'Input should be greater than or equal to 0');
	}
	return issues;
}

function registrationIssues(body: Body): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	const bad = (field: string, msg: string) => issues.push(issue(['body', field], msg));
	const { username, password, email } = body;

	if (typeof username !== 'string') bad('username', 'Field required');
	else if (username.length < 3) bad('username', 'Value error, Username must be at least 3 characters long');
	else if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
		bad('username', 'Value error, Username can only contain letters, numbers, underscores, and hyphens');
	}
	if (typeof password !== 'string') bad('password', 'Field required');
	else if (password.length < 8) bad('password', 'String should have at least 8 characters');
	else if (!/[A-Z]/.test(password)) bad('password', 'Value error, Password must contain at least one uppercase letter');
	else if (!/[a-z]/.test(password)) bad('password', 'Value error, Password must contain at least one lowercase letter');
	else if (!/\d/.test(password)) bad('password', 'Value error, Password must contain at least one digit');
	if (email != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email))) {
		bad('email', 'value is not a valid email address');
	}
	return issues;
}

// ── Search ───────────────────────────────────────────────────────────────────
// MongoDB's text index matches whole words (any of them), ignoring stop words.

const STOP_WORDS = new Set(['a', 'an', 'and', 'in', 'of', 'on', 'or', 'the', 'to']);

function words(text: string): string[] {
	return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
		.filter((w) => !STOP_WORDS.has(w))
		.map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));
}

export interface ListQuery {
	skip?: string | null;
	limit?: string | null;
}

function intParam(value: string | null | undefined, name: string, fallback: number, min: number, max = Infinity): number {
	if (value == null) return fallback;
	const n = Number(value);
	if (!Number.isInteger(n) || n < min || n > max) {
		throw new HttpError(422, [issue(['query', name], `Input should be between ${min} and ${max}`)]);
	}
	return n;
}

function page<T>(items: T[], query: ListQuery): T[] {
	const skip = intParam(query.skip, 'skip', 0, 0);
	const limit = intParam(query.limit, 'limit', 100, 1, 1000);
	return items.slice(skip, skip + limit);
}

export interface MovieQuery extends ListQuery {
	q?: string | null;
	storage_id?: string | null;
	include_descendants?: string | null;
	format?: string | null;
	genre_id?: string | null;
}

export class MockBackend {
	constructor(
		public data: MockData,
		private tmdbMode: () => TmdbMode = () => 'ok'
	) {}

	// ── Auth ─────────────────────────────────────────────────────────────────

	/** The approved account behind a token, holding at least `minimum` role. */
	authorize(token: string | null, minimum: UserRole = 'read'): MockUser {
		if (!token) fail(401, 'Not authenticated');
		const user = this.data.users.find((u) => tokenFor(u.username) === token);
		if (!user) return fail(401, 'Could not validate credentials');
		if (user.is_rejected || !user.is_approved) fail(403, 'Account is pending approval');
		if (ROLE_LEVEL[user.role] < ROLE_LEVEL[minimum]) fail(403, `Requires ${minimum} role`);
		return user;
	}

	register(body: Body): UserResponse {
		invalid(registrationIssues(body));
		const username = body.username as string;
		const email = (body.email as string | null | undefined) || undefined;
		const matches = this.data.users.filter(
			(u) => u.username === username || (email && u.email === email)
		);
		if (matches.some((u) => u.is_rejected)) fail(403, 'This registration was rejected by an administrator');
		// the email index is unique too, and reports the same message
		if (matches.length) fail(400, 'Username already registered');
		const user: MockUser = {
			id: nextId('users', this.data.users),
			username,
			email,
			role: 'read',
			is_approved: false,
			is_rejected: false,
			password: body.password as string
		};
		this.data.users.push(user);
		return userOut(user);
	}

	login(body: Body): TokenResponse {
		invalid(
			['username', 'password']
				.filter((f) => typeof body[f] !== 'string')
				.map((f) => issue(['body', f], 'Field required'))
		);
		const user = this.data.users.find((u) => u.username === body.username);
		if (!user || user.password !== body.password) return fail(401, 'Invalid username or password');
		if (user.is_rejected) fail(403, 'This registration was rejected by an administrator');
		if (!user.is_approved) fail(403, 'Account is pending approval');
		return { access_token: tokenFor(user.username), token_type: 'bearer' };
	}

	me(token: string | null): UserResponse {
		return userOut(this.authorize(token));
	}

	logout(token: string | null) {
		return { message: `User ${this.authorize(token).username} logged out successfully` };
	}

	refresh(token: string | null): TokenResponse {
		return { access_token: tokenFor(this.authorize(token).username), token_type: 'bearer' };
	}

	// ── Users (admin) ────────────────────────────────────────────────────────

	listUsers(pending: string | null): UserResponse[] {
		return this.data.users
			.filter((u) => pending !== 'true' || (!u.is_approved && !u.is_rejected))
			.sort((a, b) => (a.username < b.username ? -1 : a.username > b.username ? 1 : 0))
			.slice(0, 1000)
			.map(userOut);
	}

	private user(id: string): MockUser {
		if (!isObjectId(id)) fail(400, 'Invalid user ID');
		return this.data.users.find((u) => u.id === id) ?? fail(404, 'User not found');
	}

	approveUser(id: string): UserResponse {
		const user = this.user(id);
		Object.assign(user, { is_approved: true, is_rejected: false });
		return userOut(user);
	}

	rejectUser(admin: MockUser, id: string): UserResponse {
		const user = this.user(id);
		if (user.id === admin.id) fail(400, 'You cannot reject your own account');
		Object.assign(user, { is_approved: false, is_rejected: true });
		return userOut(user);
	}

	setRole(admin: MockUser, id: string, body: Body): UserResponse {
		const role = body.role as UserRole;
		if (!(role in ROLE_LEVEL)) {
			invalid([issue(['body', 'role'], "Input should be 'read', 'write' or 'admin'")]);
		}
		const user = this.user(id);
		if (user.id === admin.id) fail(400, 'You cannot change your own role');
		user.role = role;
		return userOut(user);
	}

	deleteUser(admin: MockUser, id: string): void {
		const user = this.user(id);
		if (user.id === admin.id) fail(400, 'You cannot delete your own account');
		this.data.users = this.data.users.filter((u) => u.id !== user.id);
	}

	// ── Genres ───────────────────────────────────────────────────────────────

	listGenres() {
		return [...this.data.genres].sort((a, b) => a.name.localeCompare(b.name));
	}

	// ── Movies ───────────────────────────────────────────────────────────────

	private filterMovies(query: MovieQuery): Movie[] {
		let movies = this.data.movies;
		if (query.storage_id) {
			const id = query.storage_id;
			if (!isObjectId(id)) fail(400, 'Invalid storage_id format');
			const ids = new Set([id]);
			if (query.include_descendants === 'true') {
				for (const s of this.data.storage) if (s.path.includes(id)) ids.add(s.id);
			}
			movies = movies.filter((m) => ids.has(m.storage_id));
		}
		if (query.format) movies = movies.filter((m) => m.format === query.format);
		if (query.genre_id != null) {
			const genre = Number(query.genre_id);
			movies = movies.filter((m) => m.genre_ids?.includes(genre));
		}
		return movies;
	}

	listMovies(query: MovieQuery): Movie[] {
		return page(this.filterMovies(query), query).map(movieOut);
	}

	searchMovies(query: MovieQuery): Movie[] {
		if (query.q == null) invalid([issue(['query', 'q'], 'Field required')]);
		const terms = new Set(words(query.q!));
		const scored = this.filterMovies(query)
			.map((movie) => ({ movie, score: words(movie.title).filter((w) => terms.has(w)).length }))
			.filter((m) => m.score > 0)
			.sort((a, b) => b.score - a.score);
		return page(scored, query).map((m) => movieOut(m.movie));
	}

	private movie(id: string): Movie {
		if (!isObjectId(id)) fail(400, 'Invalid movie ID format');
		return this.data.movies.find((m) => m.id === id) ?? fail(404, 'Movie not found');
	}

	getMovie(id: string): Movie {
		return movieOut(this.movie(id));
	}

	private requireStorage(id: unknown): string {
		if (!isObjectId(id)) return fail(400, 'Invalid storage_id format');
		if (!this.data.storage.some((s) => s.id === id)) fail(404, 'Storage location not found');
		return id;
	}

	/** Fill genres, runtime and cover from TMDB where the movie has none. */
	private fillFromCatalogue(movie: Movie): void {
		const match = CATALOGUE.find((m) => m.id === movie.tmdb_id);
		if (!match) return;
		if (!movie.genre_ids?.length) movie.genre_ids = [...match.genre_ids];
		if (!movie.runtime) movie.runtime = match.runtime;
		if (!movie.cover_image) movie.cover_image = posterUrl(posterPath(match.id));
	}

	createMovie(body: Body): Movie {
		invalid(movieIssues(body, false));
		const storage_id = this.requireStorage(body.storage_id);
		const fields = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
		const movie = {
			...fields,
			id: nextId('movies', this.data.movies),
			storage_id
		} as unknown as Movie;
		// a TMDB outage doesn't stop the movie being saved
		if (movie.tmdb_id && this.tmdbMode() === 'ok') this.fillFromCatalogue(movie);
		this.data.movies.push(movie);
		return movieOut(movie);
	}

	updateMovie(id: string, body: Body): Movie {
		invalid(movieIssues(body, true));
		const movie = this.movie(id);
		const changes: Body = {};
		for (const [field, value] of Object.entries(body)) {
			if (field === 'id') continue;
			if (value !== null) {
				changes[field] = field === 'storage_id' ? this.requireStorage(value) : value;
			} else if (field === 'genre_ids') {
				changes[field] = null;
			}
		}
		if (!Object.keys(changes).length) fail(400, 'No valid fields to update');
		Object.assign(movie, changes);
		return movieOut(movie);
	}

	deleteMovie(id: string): void {
		const movie = this.movie(id);
		this.data.movies = this.data.movies.filter((m) => m !== movie);
	}

	enrichMovie(id: string): Movie {
		const movie = this.movie(id);
		const mode = this.tmdbMode();
		if (mode === 'no_key') fail(503, 'TMDB API key is not configured');
		// without a tmdb_id the backend only searches for a suggestion
		if (mode === 'down') fail(502, 'Could not reach TMDB');
		if (mode === 'rate_limited') fail(429, 'TMDB rate limit exceeded, try again later');
		if (mode === 'bad_key') fail(502, 'TMDB rejected the API key (unauthorized)');
		this.fillFromCatalogue(movie);
		return movieOut(movie);
	}

	// ── TMDB ─────────────────────────────────────────────────────────────────

	private tmdbResult(m: CatalogueMovie): TmdbMovie {
		return {
			id: m.id,
			title: m.title,
			release_date: `${m.year}-01-01`,
			overview: `Mock TMDB entry for ${m.title}.`,
			poster_path: posterPath(m.id),
			genre_ids: m.genre_ids
		};
	}

	/** Like the backend service, a failing TMDB just gives no results. */
	searchTmdb(q: string | null, year: string | null): TmdbSearchResult {
		if (q == null) invalid([issue(['query', 'q'], 'Field required')]);
		const none = { results: [], total_results: 0, total_pages: 0 } as unknown as TmdbSearchResult;
		if (this.tmdbMode() !== 'ok') return none;
		const needle = q!.trim().toLowerCase();
		const results = CATALOGUE.filter(
			(m) => m.title.toLowerCase().includes(needle) && (!year || m.year === Number(year))
		).map((m) => this.tmdbResult(m));
		return { page: 1, results, total_results: results.length, total_pages: results.length ? 1 : 0 };
	}

	getTmdbMovie(tmdbId: string): TmdbMovieDetails {
		if (!/^\d+$/.test(tmdbId)) invalid([issue(['path', 'tmdb_id'], 'Input should be a valid integer')]);
		const match = CATALOGUE.find((m) => m.id === Number(tmdbId));
		if (!match || this.tmdbMode() !== 'ok') return fail(404, 'Movie not found in TMDB');
		return {
			...this.tmdbResult(match),
			runtime: match.runtime,
			genre_names: match.genre_ids.map((id) => GENRES.find((g) => g.id === id)!.name),
			poster_url: posterUrl(posterPath(match.id))
		};
	}

	// ── Storage ──────────────────────────────────────────────────────────────

	private storageDoc(id: string): Storage {
		if (!isObjectId(id)) fail(400, 'Invalid storage ID format');
		return this.data.storage.find((s) => s.id === id) ?? fail(404, 'Storage location not found');
	}

	private siblingNames(parentId: string | null, excludeId?: string): Set<string> {
		return new Set(
			this.data.storage
				.filter((s) => (s.parent_id ?? null) === parentId && s.id !== excludeId)
				.map((s) => s.name.toLowerCase())
		);
	}

	private requireFreeName(name: string, parentId: string | null, excludeId?: string): void {
		if (this.siblingNames(parentId, excludeId).has(name.toLowerCase())) fail(400, NAME_EXISTS);
	}

	private parentDoc(id: unknown): Storage {
		if (!isObjectId(id)) return fail(400, 'Invalid parent ID format');
		return this.data.storage.find((s) => s.id === id) ?? fail(404, 'Parent storage location not found');
	}

	listStorage(query: ListQuery & { parent_id?: string | null; type?: string | null }): Storage[] {
		let items = this.data.storage;
		if (query.parent_id) items = items.filter((s) => s.parent_id === query.parent_id);
		if (query.type) items = items.filter((s) => s.type === query.type);
		return page(items, query).map(storageOut);
	}

	getStorage(id: string) {
		const storage = this.storageDoc(id);
		return {
			...storageOut(storage),
			movies: this.data.movies.filter((m) => m.storage_id === id).slice(0, 100).map(movieOut),
			children: this.data.storage.filter((s) => s.parent_id === id).slice(0, 100).map(storageOut)
		};
	}

	private storageIssues(body: Body, partial: boolean): void {
		const issues: ValidationIssue[] = [];
		if ((!partial || 'name' in body) && typeof body.name !== 'string') {
			issues.push(issue(['body', 'name'], 'Field required'));
		}
		if ((!partial || 'type' in body) && !STORAGE_TYPES.includes(body.type as string)) {
			issues.push(issue(['body', 'type'], "Input should be 'cabinet', 'shelf', 'bin' or 'drawer'"));
		}
		const capacity = (body.metadata as StorageMetadata | undefined)?.capacity;
		if (capacity != null && !(Number.isInteger(capacity) && capacity >= 0)) {
			issues.push(issue(['body', 'metadata', 'capacity'], 'Input should be greater than or equal to 0'));
		}
		invalid(issues);
	}

	createStorage(body: Body): Storage {
		this.storageIssues(body, false);
		const parent = body.parent_id ? this.parentDoc(body.parent_id) : null;
		this.requireFreeName(body.name as string, parent?.id ?? null);
		const storage: Storage = {
			id: nextId('storage', this.data.storage),
			name: body.name as string,
			description: body.description as string | undefined,
			type: body.type as Storage['type'],
			parent_id: parent?.id ?? null,
			path: parent ? [...parent.path, parent.id] : [],
			metadata: (body.metadata as StorageMetadata | undefined) ?? {}
		};
		this.data.storage.push(storage);
		return storageOut(storage);
	}

	updateStorage(id: string, body: Body): Storage {
		this.storageIssues(body, true);
		const storage = this.storageDoc(id);
		const changes: Partial<Storage> = {};
		for (const field of ['name', 'description', 'type', 'metadata'] as const) {
			if (field in body) Object.assign(changes, { [field]: body[field] });
		}

		if ('parent_id' in body) {
			if (body.parent_id === id) fail(400, 'Storage location cannot be its own parent');
			const parent = this.parentDoc(body.parent_id);
			if (parent.path.includes(id)) fail(400, 'Cannot set a descendant as parent (would create a cycle)');
			this.requireFreeName(changes.name ?? storage.name, parent.id, id);
			changes.parent_id = parent.id;
			changes.path = [...parent.path, parent.id];
			for (const descendant of this.data.storage) {
				const at = descendant.path.indexOf(id);
				if (at >= 0) descendant.path = [...changes.path, id, ...descendant.path.slice(at + 1)];
			}
		} else if (changes.name !== undefined) {
			this.requireFreeName(changes.name, storage.parent_id ?? null, id);
		}

		Object.assign(storage, changes);
		return storageOut(storage);
	}

	deleteStorage(id: string): void {
		this.storageDoc(id);
		if (this.data.storage.some((s) => s.parent_id === id)) {
			fail(400, 'Cannot delete storage with children. Delete children first.');
		}
		if (this.data.movies.some((m) => m.storage_id === id)) {
			fail(400, 'Cannot delete storage with movies. Move or delete them first.');
		}
		this.data.storage = this.data.storage.filter((s) => s.id !== id);
	}

	private requireCopies(copies: number): number {
		if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
			invalid([issue(['body', 'copies'], `Input should be between 1 and ${MAX_COPIES}`)]);
		}
		return copies;
	}

	cloneNames(id: string, name: string | null, copies: string | null): CloneNames {
		const count = this.requireCopies(Number(copies ?? 1));
		const source = this.storageDoc(id);
		const taken = new Set(
			[...this.siblingNames(source.parent_id ?? null)].map(nameKey)
		);
		const start = name?.trim() || suggestStartName(source.name, (n) => taken.has(nameKey(n)));
		const names = nameSequence(start, count);
		return { names, conflicts: names.filter((n) => taken.has(nameKey(n))) };
	}

	cloneStorage(id: string, body: Body): Storage[] {
		const name = typeof body.name === 'string' ? body.name.trim() : '';
		if (!name) invalid([issue(['body', 'name'], 'Value error, Name must not be blank')]);
		const count = this.requireCopies(Number(body.copies ?? 1));
		const source = this.storageDoc(id);
		const { names, conflicts } = this.cloneNames(id, name, String(count));
		if (conflicts.length) fail(400, `${NAME_EXISTS}: ${conflicts.join(', ')}`);
		return names.map((newName) => {
			const clone: Storage = {
				...source,
				id: nextId('storage', this.data.storage),
				name: newName,
				path: [...source.path],
				metadata: body.copy_metadata ? structuredClone(source.metadata ?? {}) : {}
			};
			this.data.storage.push(clone);
			return storageOut(clone);
		});
	}
}
