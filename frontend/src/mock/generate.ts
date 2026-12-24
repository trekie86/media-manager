/** Seeded generator for bulk and edge-case data. */
import type { UserRole } from '$lib/api/auth';
import type { Movie, MovieFormat } from '$lib/api/movies';
import type { Storage, StorageType } from '$lib/api/storage';
import { CATALOGUE, posterUrl } from './catalogue';
import { makeId } from './ids';
import { createRng } from './rng';
import { DEV_PASSWORD, emptyData } from './seed';
import type { MockData } from './types';

export interface GenerateOptions {
	seed?: string | number;
	movies?: number;
	/** Number of storage locations. */
	locations?: number;
	/** Deepest level of the storage tree (1 = top level only). */
	depth?: number;
	/** Users in addition to admin / writer / reader / pending. */
	users?: number;
	/** Mix in long titles, missing fields, duplicates and empty locations. */
	edgeCases?: boolean;
}

export const GENERATE_DEFAULTS: Required<GenerateOptions> = {
	seed: 1,
	movies: 100,
	locations: 20,
	depth: 3,
	users: 5,
	edgeCases: true
};

export const GENERATE_LIMITS = { movies: 10_000, locations: 2_000, depth: 20, users: 500 };

const ADJECTIVES = ['Silent', 'Crimson', 'Last', 'Hidden', 'Electric', 'Frozen', 'Golden', 'Broken', 'Midnight', 'Distant', 'Savage', 'Quiet'];
const NOUNS = ['Harbor', 'Signal', 'Garden', 'Voyage', 'Empire', 'River', 'Machine', 'Summer', 'Witness', 'Frontier', 'Lantern', 'Echo'];
const FORMATS: MovieFormat[] = ['DVD', 'Blu-ray', 'Digital'];
const TYPES: StorageType[] = ['cabinet', 'shelf', 'bin', 'drawer'];

export const LONG_TITLE =
	'The Extraordinarily Long and Completely Unabridged Chronicle of a Collector Who Could Not Remember Which Shelf Held the Director’s Cut, Part Two: The Search Continues';
export const UNBROKEN_TITLE = 'Supercalifragilisticexpialidocious'.repeat(3);

function clamp(value: number | undefined, fallback: number, max: number, min = 0): number {
	const n = Math.floor(Number(value ?? fallback));
	return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}

/** A fresh dataset: the four dev users plus what was asked for. Same seed, same data. */
export function generateData(options: GenerateOptions = {}): MockData {
	const d = GENERATE_DEFAULTS;
	const rng = createRng(options.seed ?? d.seed);
	const movieCount = clamp(options.movies, d.movies, GENERATE_LIMITS.movies);
	// movies have to live somewhere
	const locationCount = clamp(options.locations, d.locations, GENERATE_LIMITS.locations, movieCount ? 1 : 0);
	const depth = clamp(options.depth, d.depth, GENERATE_LIMITS.depth, 1);
	const userCount = clamp(options.users, d.users, GENERATE_LIMITS.users);
	const edgeCases = options.edgeCases ?? d.edgeCases;

	const data = emptyData();

	// The first `depth` locations form one chain, so the requested depth is always reached
	const open: Storage[] = [];
	for (let i = 0; i < locationCount; i++) {
		let parent: Storage | undefined;
		if (i > 0 && i < depth) parent = data.storage[i - 1];
		else if (i >= depth && open.length && rng.chance(0.8)) parent = rng.pick(open);
		const level = parent ? parent.path.length + 1 : 0;
		const type = TYPES[Math.min(level, TYPES.length - 1)];
		const node: Storage = {
			id: makeId('storage', i + 1),
			// numbered globally, so siblings never share a name
			name: `${type[0].toUpperCase()}${type.slice(1)} ${i + 1}`,
			type,
			parent_id: parent?.id ?? null,
			path: parent ? [...parent.path, parent.id] : [],
			metadata: rng.chance(0.3) ? { capacity: rng.int(10, 200) } : {}
		};
		data.storage.push(node);
		if (level + 1 < depth) open.push(node);
	}

	// With edge cases on, every fifth location stays empty
	const holders = data.storage.filter((_, i) => !edgeCases || i % 5 !== 4);

	for (let i = 0; i < movieCount; i++) {
		const movie: Movie = {
			id: makeId('movies', i + 1),
			title: `The ${rng.pick(ADJECTIVES)} ${rng.pick(NOUNS)}`,
			year: rng.int(1930, 2025),
			format: rng.pick(FORMATS),
			storage_id: rng.pick(holders).id,
			runtime: rng.int(70, 210),
			genre_ids: [...new Set([rng.pick(data.genres).id, rng.pick(data.genres).id])],
			cover_image: posterUrl(`/mock-g${i + 1}.jpg`)
		};
		// Some are real titles without artwork, so enrich has something to fill in
		if (i % 4 === 2) {
			const real = CATALOGUE[Math.floor(i / 4) % CATALOGUE.length];
			const { id: tmdb_id, title, year, runtime, genre_ids } = real;
			Object.assign(movie, { tmdb_id, title, year, runtime, genre_ids: [...genre_ids] });
			delete movie.cover_image;
		}
		if (edgeCases) {
			// Fixed positions so even a small set contains each case
			const slot = i % 25;
			if (slot === 0) movie.title = i % 50 === 0 ? LONG_TITLE : UNBROKEN_TITLE;
			if (slot === 1) delete movie.cover_image;
			if (slot === 2) delete movie.runtime;
			if (slot === 3) delete movie.genre_ids;
			if (slot === 5) movie.title = data.movies[i - 1].title;
		}
		data.movies.push(movie);
	}

	const roles: UserRole[] = ['read', 'read', 'write', 'admin'];
	for (let i = 0; i < userCount; i++) {
		const state = rng.next();
		const username = `user${i + 1}`;
		data.users.push({
			id: makeId('users', data.users.length + 1),
			username,
			email: `${username}@example.com`,
			role: rng.pick(roles),
			is_approved: state > 0.3,
			is_rejected: state < 0.1,
			password: DEV_PASSWORD
		});
	}

	return data;
}
