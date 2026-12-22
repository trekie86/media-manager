// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MockBackend, tokenFor } from './backend';
import { nameSequence, nextName } from './names';
import { defaultData, emptyData } from './seed';
import type { TmdbMode } from './types';

function setup(mode: TmdbMode = 'ok') {
	const backend = new MockBackend(defaultData(), () => mode);
	const storage = (name: string) => backend.data.storage.find((s) => s.name === name)!;
	const user = (name: string) => backend.data.users.find((u) => u.username === name)!;
	return { backend, storage, user };
}

/** The HttpError a call fails with. */
function failure(call: () => unknown) {
	try {
		call();
	} catch (err) {
		return err as { status: number; detail: unknown };
	}
	throw new Error('expected the call to fail');
}

describe('default data', () => {
	it('matches the dev seed script', () => {
		const { backend } = setup();
		expect(backend.data.storage.map((s) => s.name)).toEqual([
			'Living Room Cabinet', 'Top Shelf', 'Bin A', 'Basement Shelf', 'Bin B'
		]);
		expect(backend.data.movies).toHaveLength(6);
		expect(backend.data.users.map((u) => [u.username, u.role, u.is_approved])).toEqual([
			['admin', 'admin', true],
			['writer', 'write', true],
			['reader', 'read', true],
			['pending', 'read', false]
		]);
	});
});

describe('accounts and roles', () => {
	it('refuses a missing, unknown, pending or under-privileged caller', () => {
		const { backend } = setup();
		expect(failure(() => backend.authorize(null))).toMatchObject({ status: 401, detail: 'Not authenticated' });
		expect(failure(() => backend.authorize('nope'))).toMatchObject({ status: 401 });
		expect(failure(() => backend.authorize(tokenFor('pending')))).toMatchObject({ status: 403, detail: 'Account is pending approval' });
		expect(failure(() => backend.authorize(tokenFor('reader'), 'write'))).toMatchObject({ status: 403, detail: 'Requires write role' });
		expect(backend.authorize(tokenFor('admin'), 'write').username).toBe('admin');
	});

	it('holds a new registration until approved, then lets it sign in', () => {
		const { backend } = setup();
		const body = { username: 'newbie', password: 'Passw0rdOk' };
		const created = backend.register(body);
		expect(created).toMatchObject({ role: 'read', is_approved: false });
		expect(created).not.toHaveProperty('password');
		expect(failure(() => backend.login(body))).toMatchObject({ status: 403 });
		backend.approveUser(created.id);
		expect(backend.login(body).access_token).toBe(tokenFor('newbie'));
	});

	it('keeps refusing a rejected registration', () => {
		const { backend, user } = setup();
		backend.rejectUser(user('admin'), user('pending').id);
		expect(failure(() => backend.register({ username: 'pending', password: 'Passw0rdOk' }))).toMatchObject({ status: 403 });
	});

	it('reports weak passwords as 422 validation issues', () => {
		const { backend } = setup();
		expect(failure(() => backend.register({ username: 'ab', password: 'short' }))).toMatchObject({
			status: 422,
			detail: [{ loc: ['body', 'username'] }, { loc: ['body', 'password'] }]
		});
	});

	it('stops admins changing or removing themselves', () => {
		const { backend, user } = setup();
		const admin = user('admin');
		for (const act of [
			() => backend.rejectUser(admin, admin.id),
			() => backend.setRole(admin, admin.id, { role: 'read' }),
			() => backend.deleteUser(admin, admin.id)
		]) {
			expect(failure(act)).toMatchObject({ status: 400 });
		}
	});
});

describe('storage', () => {
	it('keeps names unique per parent only, ignoring case', () => {
		const { backend, storage } = setup();
		const under = (parent: string) => ({ name: 'bin a', type: 'bin', parent_id: storage(parent).id });
		expect(failure(() => backend.createStorage(under('Top Shelf')))).toMatchObject({ status: 400, detail: 'Storage name already exists' });
		expect(backend.createStorage(under('Basement Shelf')).path).toEqual([storage('Basement Shelf').id]);
	});

	it('rewrites descendant paths on a move', () => {
		const { backend, storage } = setup();
		backend.updateStorage(storage('Top Shelf').id, { parent_id: storage('Basement Shelf').id });
		expect(storage('Bin A').path).toEqual([storage('Basement Shelf').id, storage('Top Shelf').id]);
	});

	it('rejects cycles and self-parenting', () => {
		const { backend, storage } = setup();
		const cabinet = storage('Living Room Cabinet').id;
		expect(failure(() => backend.updateStorage(cabinet, { parent_id: cabinet }))).toMatchObject({ status: 400 });
		expect(failure(() => backend.updateStorage(cabinet, { parent_id: storage('Bin A').id }))).toMatchObject({
			detail: 'Cannot set a descendant as parent (would create a cycle)'
		});
	});

	it('will not delete a location with children or movies', () => {
		const { backend, storage } = setup();
		expect(failure(() => backend.deleteStorage(storage('Top Shelf').id))).toMatchObject({
			detail: 'Cannot delete storage with children. Delete children first.'
		});
		expect(failure(() => backend.deleteStorage(storage('Bin A').id))).toMatchObject({
			detail: 'Cannot delete storage with movies. Move or delete them first.'
		});
	});

	it('suggests clone names and creates all copies or none', () => {
		const { backend, storage } = setup();
		const binA = storage('Bin A').id;
		expect(backend.cloneNames(binA, null, null)).toEqual({ names: ['Bin B'], conflicts: [] });
		expect(backend.cloneStorage(binA, { name: 'Bin B', copies: 3 }).map((s) => s.name)).toEqual(['Bin B', 'Bin C', 'Bin D']);
		const before = backend.data.storage.length;
		expect(failure(() => backend.cloneStorage(binA, { name: 'Bin D', copies: 2 }))).toMatchObject({
			detail: 'Storage name already exists: Bin D'
		});
		expect(backend.data.storage).toHaveLength(before);
	});

	// same cases as backend/app/services/storage_names.py documents
	it.each([
		['Bin 9', 'Bin 10'],
		['Bin 09', 'Bin 10'],
		['Bin Z', 'Bin AA'],
		['Bin AZ', 'Bin BA'],
		['Cabin', 'Cabin copy'],
		['Cabin copy', 'Cabin copy 2'],
		['Cabin copy 2', 'Cabin copy 3']
	])('next name after %s is %s', (from, to) => {
		expect(nextName(from)).toBe(to);
		expect(nameSequence(from, 2)).toEqual([from, to]);
	});
});

describe('movies', () => {
	it('filters by storage, optionally including sub-locations', () => {
		const { backend, storage } = setup();
		const query = { storage_id: storage('Living Room Cabinet').id };
		expect(backend.listMovies(query)).toHaveLength(0);
		expect(backend.listMovies({ ...query, include_descendants: 'true' })).toHaveLength(3);
		expect(backend.listMovies({ format: 'DVD', genre_id: '878' }).map((m) => m.title)).toEqual(['Inception']);
	});

	it('pages and bounds the limit', () => {
		const { backend } = setup();
		expect(backend.listMovies({ skip: '4', limit: '10' })).toHaveLength(2);
		expect(failure(() => backend.listMovies({ limit: '1001' }))).toMatchObject({ status: 422 });
	});

	it('searches whole words, like the text index', () => {
		const { backend } = setup();
		expect(backend.searchMovies({ q: 'matrix' }).map((m) => m.title)).toEqual(['The Matrix']);
		expect(backend.searchMovies({ q: 'matr' })).toEqual([]);
		expect(backend.searchMovies({ q: 'the' })).toEqual([]);
	});

	it('validates and checks the storage location', () => {
		const { backend } = setup();
		const movie = { title: 'X', year: 1800, format: 'VHS', storage_id: 'bad' };
		expect(failure(() => backend.createMovie(movie))).toMatchObject({ status: 422 });
		expect(failure(() => backend.createMovie({ ...movie, year: 2000, format: 'DVD' }))).toMatchObject({ status: 400 });
		expect(failure(() => backend.getMovie('f'.repeat(24)))).toMatchObject({ status: 404 });
	});

	it('fills details from TMDB, and saves without them when TMDB is down', () => {
		const movie = (storage_id: string) => ({ title: 'Jaws', year: 1975, format: 'DVD', tmdb_id: 578, storage_id });
		const up = setup();
		expect(up.backend.createMovie(movie(up.storage('Bin A').id)).runtime).toBe(124);
		const down = setup('down');
		expect(down.backend.createMovie(movie(down.storage('Bin A').id)).runtime).toBeNull();
		expect(down.backend.searchTmdb('jaws', null).results).toEqual([]);
		expect(failure(() => down.backend.enrichMovie(down.backend.data.movies[0].id))).toMatchObject({ status: 502 });
	});

	it('works on an empty collection', () => {
		const backend = new MockBackend(emptyData());
		expect(backend.listMovies({})).toEqual([]);
		expect(backend.listStorage({})).toEqual([]);
	});
});
