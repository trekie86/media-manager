import { beforeEach, describe, expect, it } from 'vitest';
import { applyUrlParams, control } from './control';
import { generateData, LONG_TITLE } from './generate';
import { PRESET_NAMES, PRESETS } from './presets';
import { dataProblem } from './store';

beforeEach(() => control.reset());

/** Names must be unique per parent and every movie and path must point somewhere. */
function expectConsistent(data: ReturnType<typeof control.export>) {
	expect(dataProblem(data)).toBeNull();
	const byId = new Map(data.storage.map((s) => [s.id, s]));
	for (const s of data.storage) {
		const parent = s.parent_id ? byId.get(s.parent_id)! : null;
		expect(s.path).toEqual(parent ? [...parent.path, parent.id] : []);
	}
	expect(data.movies.every((m) => byId.has(m.storage_id))).toBe(true);
	const names = data.storage.map((s) => `${s.parent_id}/${s.name.toLowerCase()}`);
	expect(new Set(names).size).toBe(names.length);
	for (const records of [data.users, data.movies, data.storage]) {
		expect(new Set(records.map((r) => r.id)).size).toBe(records.length);
	}
}

describe('generator', () => {
	const options = { seed: 'abc', movies: 60, locations: 12, depth: 6, users: 8 };

	it('reproduces the same data from the same seed', () => {
		expect(generateData(options)).toEqual(generateData(options));
		expect(generateData({ ...options, seed: 'xyz' })).not.toEqual(generateData(options));
	});

	it('honours counts and depth', () => {
		const data = generateData(options);
		expect(data.movies).toHaveLength(60);
		expect(data.storage).toHaveLength(12);
		expect(data.users).toHaveLength(12);
		expect(Math.max(...data.storage.map((s) => s.path.length + 1))).toBe(6);
		expectConsistent(data);
	});

	it('gives some movies a TMDB match to enrich from', () => {
		const { movies } = generateData(options);
		expect(movies.some((m) => m.tmdb_id && !m.cover_image)).toBe(true);
		expect(movies.some((m) => !m.tmdb_id)).toBe(true);
	});

	it('includes the edge cases', () => {
		const { movies, storage } = generateData(options);
		expect(movies.some((m) => m.title === LONG_TITLE)).toBe(true);
		for (const field of ['cover_image', 'runtime', 'genre_ids'] as const) {
			expect(movies.some((m) => m[field] === undefined)).toBe(true);
		}
		expect(new Set(movies.map((m) => m.title)).size).toBeLessThan(movies.length);
		expect(storage.some((s) => !movies.some((m) => m.storage_id === s.id))).toBe(true);
	});

	it.each(PRESET_NAMES)('preset %s is consistent', (name) => expectConsistent(PRESETS[name]()));
});

describe('control', () => {
	it('loads presets', () => {
		control.loadPreset('empty');
		expect(control.export().movies).toEqual([]);
		control.loadPreset('large');
		expect(control.export().movies).toHaveLength(3000);
	});

	it('adds, edits and removes records', () => {
		const id = control.add('genres', { name: 'Noir' });
		control.update('genres', id, { name: 'Neo-noir' });
		expect(control.export().genres.find((g) => g.id === id)?.name).toBe('Neo-noir');
		control.remove('genres', id);
		expect(control.export().genres).toHaveLength(19);
	});

	it('rejects a bad edit or import without changing anything', () => {
		const before = control.export();
		expect(() => control.add('movies', { title: 'No year' })).toThrow(/missing "year"/);
		expect(() => control.import({ ...before, version: 2 as 1 })).toThrow(/version/);
		expect(control.export()).toEqual(before);
	});

	it('round-trips export and import', () => {
		control.loadPreset('edge');
		const shared = JSON.parse(JSON.stringify(control.export()));
		control.reset();
		control.import(shared);
		expect(control.export()).toEqual(shared);
	});

	it('signs in by role, creating the account if the data lacks one', () => {
		expect(control.loginAs('writer')).toBe('writer');
		expect(localStorage.getItem('mm_token')).toBe('mock.writer');
		control.import({ ...control.export(), users: [] });
		control.loginAs('admin');
		expect(control.export().users).toMatchObject([{ username: 'admin', role: 'admin' }]);
		expect(() => control.loginAs('nobody')).toThrow();
	});

	it('applies URL parameters and strips them', () => {
		const url = applyUrlParams(
			'http://x/movies?q=a&mockPreset=empty&mockRole=reader&mockError=500&mockErrorArea=movies&mockLatency=5'
		);
		expect(url).toBe('http://x/movies?q=a');
		expect(control.settings()).toMatchObject({ error: 500, errorArea: 'movies', latencyMs: 5 });
		expect(control.export().movies).toEqual([]);
		expect(localStorage.getItem('mm_token')).toBe('mock.reader');
		expect(applyUrlParams('http://x/movies')).toBeNull();
	});
});
