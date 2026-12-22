import type { UserResponse } from '$lib/api/auth';
import type { Genre } from '$lib/api/genres';
import type { Movie } from '$lib/api/movies';
import type { Storage } from '$lib/api/storage';

/** Passwords are stored in the clear: this data only ever exists in mock mode. */
export interface MockUser extends UserResponse {
	password: string;
}

/** The whole mock database. This is also the import/export file format. */
export interface MockData {
	version: 1;
	users: MockUser[];
	storage: Storage[];
	movies: Movie[];
	genres: Genre[];
}

export type Collection = 'users' | 'storage' | 'movies' | 'genres';

export type TmdbMode = 'ok' | 'down' | 'rate_limited' | 'bad_key' | 'no_key';
export type ErrorStatus = 401 | 403 | 404 | 422 | 500;
export type ApiArea = 'auth' | 'users' | 'movies' | 'storage' | 'genres';

export interface MockSettings {
	latencyMs: number;
	offline: boolean;
	/** Force every matching request to fail with this status; null = off. */
	error: ErrorStatus | null;
	errorArea: ApiArea | 'all';
	/** Only fail requests that change data (POST / PUT / DELETE). */
	errorWritesOnly: boolean;
	tmdb: TmdbMode;
}
