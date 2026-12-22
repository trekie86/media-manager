// @vitest-environment node
/** The real API client, against the MSW handlers. */
import { getResponse } from 'msw';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '$lib/api/auth';
import { listGenres } from '$lib/api/genres';
import * as movieApi from '$lib/api/movies';
import * as storageApi from '$lib/api/storage';
import * as userApi from '$lib/api/users';
import { setTokenGetter } from '$lib/api/client';

const values = new Map<string, string>();
vi.stubGlobal('localStorage', {
	getItem: (k: string) => values.get(k) ?? null,
	setItem: (k: string, v: string) => values.set(k, v),
	removeItem: (k: string) => values.delete(k)
});

const { control } = await import('./control');
const { createHandlers } = await import('./handlers');

// Answer fetch from the handlers, as the service worker does in the browser
const handlers = createHandlers();
vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
	const res = await getResponse(handlers, new Request(input, init));
	if (!res) throw new Error(`No handler for ${input}`);
	if (res.type === 'error') throw new TypeError('Failed to fetch');
	return res;
});

let token: string | null = null;

beforeAll(() => setTokenGetter(() => token));
beforeEach(() => {
	control.reset();
	token = 'mock.admin';
});

describe('every client call has a handler', () => {
	it('auth', async () => {
		await authApi.register('newbie', 'Passw0rdOk', 'n@example.com');
		await expect(authApi.login('newbie', 'Passw0rdOk')).rejects.toMatchObject({ status: 403 });
		token = (await authApi.login('admin', 'DevPassword1')).access_token;
		expect((await authApi.getMe()).role).toBe('admin');
		expect((await authApi.refreshToken()).access_token).toBe(token);
		await authApi.logout();
	});

	it('users', async () => {
		const [pending] = await userApi.listUsers(true);
		expect(pending.username).toBe('pending');
		await userApi.approveUser(pending.id);
		await userApi.rejectUser(pending.id);
		await userApi.setUserRole(pending.id, 'write');
		await userApi.deleteUser(pending.id);
		expect(await userApi.listUsers()).toHaveLength(3);
	});

	it('movies, TMDB and genres', async () => {
		const [matrix] = await movieApi.searchMovies('matrix', { limit: 5 });
		expect(await movieApi.getMovie(matrix.id)).toEqual(matrix);
		const created = await movieApi.createMovie({
			title: 'New',
			year: 2000,
			format: 'DVD',
			storage_id: matrix.storage_id
		});
		expect((await movieApi.updateMovie(created.id, { title: 'Newer' })).title).toBe('Newer');
		await movieApi.enrichMovie(matrix.id);
		await movieApi.deleteMovie(created.id);
		expect(await movieApi.listMovies({ storage_id: matrix.storage_id, include_descendants: true })).toHaveLength(2);
		const found = await movieApi.searchTmdb('alien', 1979);
		expect((await movieApi.getTmdbMovie(found.results[0].id)).runtime).toBe(117);
		expect(await listGenres()).toHaveLength(19);
	});

	it('storage, including clone', async () => {
		const cabinet = (await storageApi.listStorage({ type: 'cabinet' }))[0];
		const made = await storageApi.createStorage({ name: 'Drawer 1', type: 'drawer', parent_id: cabinet.id });
		expect((await storageApi.getStorage(made.id)).path).toEqual([cabinet.id]);
		await storageApi.updateStorage(made.id, { name: 'Drawer 9' });
		const preview = await storageApi.previewCloneNames(made.id, { copies: 2 });
		expect(preview.names).toEqual(['Drawer 10', 'Drawer 11']);
		const [clone] = await storageApi.cloneStorage(made.id, { name: preview.names[0] });
		await storageApi.deleteStorage(clone.id);
		await storageApi.deleteStorage(made.id);
		expect(await storageApi.listStorage({ parent_id: cabinet.id })).toHaveLength(1);
	});
});

describe('behaviour', () => {
	it('persists writes, and reset restores the defaults', async () => {
		const [movie] = await movieApi.listMovies();
		await movieApi.deleteMovie(movie.id);
		expect(JSON.parse(values.get('mm_mock_data')!).movies).toHaveLength(5);
		control.reset();
		expect(await movieApi.listMovies()).toHaveLength(6);
	});

	it.each([401, 403, 404, 422, 500] as const)('forces a %i in the chosen area', async (status) => {
		control.configure({ error: status, errorArea: 'movies' });
		await expect(movieApi.listMovies()).rejects.toMatchObject({ name: 'ApiError', status });
		await expect(storageApi.listStorage()).resolves.toBeDefined();
	});

	it('can fail writes only', async () => {
		control.configure({ error: 500, errorWritesOnly: true });
		const [movie] = await movieApi.listMovies();
		await expect(movieApi.deleteMovie(movie.id)).rejects.toMatchObject({ status: 500 });
	});

	it('simulates being offline and slow', async () => {
		control.configure({ offline: true });
		await expect(movieApi.listMovies()).rejects.toThrow(TypeError);
		control.configure({ offline: false, latencyMs: 60 });
		const started = Date.now();
		await movieApi.listMovies();
		expect(Date.now() - started).toBeGreaterThanOrEqual(50);
	});

	it('answers unknown API paths itself instead of letting them out', async () => {
		vi.spyOn(console, 'error').mockImplementationOnce(() => {});
		const res = await fetch('http://localhost:8000/api/nope');
		expect(res.status).toBe(404);
	});

	it('serves placeholder posters', async () => {
		const res = await fetch('https://image.tmdb.org/t/p/w500/mock-603.jpg');
		expect(res.headers.get('content-type')).toBe('image/svg+xml');
	});
});
