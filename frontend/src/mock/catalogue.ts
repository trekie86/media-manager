/** Genres and a tiny stand-in for TMDB, so nothing needs the network or an API key. */
import type { Genre } from '$lib/api/genres';

/** TMDB's canonical movie genres, as seeded by backend/app/services/genre.py. */
export const GENRES: Genre[] = [
	[28, 'Action'], [12, 'Adventure'], [16, 'Animation'], [35, 'Comedy'], [80, 'Crime'],
	[99, 'Documentary'], [18, 'Drama'], [10751, 'Family'], [14, 'Fantasy'], [36, 'History'],
	[27, 'Horror'], [10402, 'Music'], [9648, 'Mystery'], [10749, 'Romance'],
	[878, 'Science Fiction'], [10770, 'TV Movie'], [53, 'Thriller'], [10752, 'War'], [37, 'Western']
].map(([id, name]) => ({ id: id as number, name: name as string }));

export interface CatalogueMovie {
	id: number;
	title: string;
	year: number;
	runtime: number;
	genre_ids: number[];
}

export const CATALOGUE: CatalogueMovie[] = (
	[
		[603, 'The Matrix', 1999, 136, [28, 878]],
		[348, 'Alien', 1979, 117, [27, 878]],
		[27205, 'Inception', 2010, 148, [28, 878, 12]],
		[578, 'Jaws', 1975, 124, [53, 12]],
		[862, 'Toy Story', 1995, 81, [16, 35, 10751]],
		[129, 'Spirited Away', 2001, 125, [16, 14, 10751]],
		[604, 'The Matrix Reloaded', 2003, 138, [28, 878, 12]],
		[679, 'Aliens', 1986, 137, [28, 53, 878]],
		[105, 'Back to the Future', 1985, 116, [12, 35, 878]],
		[238, 'The Godfather', 1972, 175, [18, 80]],
		[11, 'Star Wars', 1977, 121, [12, 28, 878]],
		[13, 'Forrest Gump', 1994, 142, [35, 18, 10749]]
	] as const
).map(([id, title, year, runtime, genres]) => ({
	id,
	title,
	year,
	runtime,
	genre_ids: [...genres]
}));

export const posterPath = (tmdbId: number) => `/mock-${tmdbId}.jpg`;
export const posterUrl = (path: string, size = 'w500') => `https://image.tmdb.org/t/p/${size}${path}`;
