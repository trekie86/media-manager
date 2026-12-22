/** The fixed default dataset. Mirrors backend/scripts/dev_data.py. */
import type { StorageType } from '$lib/api/storage';
import type { UserRole } from '$lib/api/auth';
import { CATALOGUE, GENRES } from './catalogue';
import { makeId } from './ids';
import type { MockData, MockUser } from './types';

export const DEV_PASSWORD = 'DevPassword1';

const SEED_USERS: [string, string, UserRole, boolean][] = [
	['admin', 'admin@example.com', 'admin', true],
	['writer', 'writer@example.com', 'write', true],
	['reader', 'reader@example.com', 'read', true],
	['pending', 'pending@example.com', 'read', false]
];

const SEED_STORAGE: [string, StorageType, string | null, string][] = [
	['Living Room Cabinet', 'cabinet', null, 'Glass-door cabinet by the TV'],
	['Top Shelf', 'shelf', 'Living Room Cabinet', 'Favorites'],
	['Bin A', 'bin', 'Top Shelf', 'Sci-fi'],
	['Basement Shelf', 'shelf', null, 'Overflow storage'],
	['Bin B', 'bin', 'Basement Shelf', 'Family and animation']
];

/** tmdb_id, format, storage name */
const SEED_MOVIES: [number, 'DVD' | 'Blu-ray', string][] = [
	[603, 'Blu-ray', 'Bin A'],
	[348, 'Blu-ray', 'Bin A'],
	[27205, 'DVD', 'Top Shelf'],
	[578, 'DVD', 'Basement Shelf'],
	[862, 'DVD', 'Bin B'],
	[129, 'Blu-ray', 'Bin B']
];

export function seedUsers(): MockUser[] {
	return SEED_USERS.map(([username, email, role, is_approved], i) => ({
		id: makeId('users', i + 1),
		username,
		email,
		role,
		is_approved,
		is_rejected: false,
		password: DEV_PASSWORD
	}));
}

export function emptyData(): MockData {
	return { version: 1, users: seedUsers(), storage: [], movies: [], genres: [...GENRES] };
}

export function defaultData(): MockData {
	const data = emptyData();

	SEED_STORAGE.forEach(([name, type, parentName, description], i) => {
		const parent = data.storage.find((s) => s.name === parentName);
		data.storage.push({
			id: makeId('storage', i + 1),
			name,
			type,
			description,
			parent_id: parent?.id ?? null,
			path: parent ? [...parent.path, parent.id] : [],
			metadata: {}
		});
	});

	data.movies = SEED_MOVIES.map(([tmdbId, format, storageName], i) => {
		const movie = CATALOGUE.find((m) => m.id === tmdbId)!;
		return {
			id: makeId('movies', i + 1),
			title: movie.title,
			year: movie.year,
			format,
			tmdb_id: tmdbId,
			genre_ids: [...movie.genre_ids],
			runtime: movie.runtime,
			storage_id: data.storage.find((s) => s.name === storageName)!.id
		};
	});

	return data;
}
