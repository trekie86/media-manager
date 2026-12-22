import { generateData, LONG_TITLE, UNBROKEN_TITLE } from './generate';
import { makeId } from './ids';
import { DEV_PASSWORD, defaultData, emptyData } from './seed';
import type { MockData } from './types';

/** Hand-picked awkward cases on top of a generated deep tree. */
function edgeData(): MockData {
	const data = generateData({ seed: 'edge', movies: 30, locations: 14, depth: 10, users: 6 });
	const home = data.storage[0].id;
	const extra = [
		{ title: LONG_TITLE, year: 1900 },
		{ title: UNBROKEN_TITLE, year: 2100 },
		{ title: 'Nothing But A Title', year: 2000 },
		{ title: 'Amélie — Le Fabuleux Destin d’Amélie Poulain 天使愛美麗 🎬', year: 2001 },
		{ title: '<script>alert("x")</script> & Sons', year: 1999 },
		{ title: 'Every Genre', year: 2005, genre_ids: data.genres.map((g) => g.id), runtime: 0 },
		{ title: 'Twin', year: 1988 },
		{ title: 'Twin', year: 1988 }
	];
	for (const movie of extra) {
		data.movies.push({
			id: makeId('movies', data.movies.length + 1),
			format: 'DVD',
			storage_id: home,
			...movie
		});
	}
	data.storage.push({
		id: makeId('storage', data.storage.length + 1),
		name: 'An Empty Location With A Remarkably Long Name That Goes On And On And On',
		type: 'drawer',
		parent_id: null,
		path: [],
		metadata: { capacity: 1, location: 'The far corner of the attic, behind the holiday boxes' }
	});
	data.users.push(
		{
			id: makeId('users', data.users.length + 1),
			username: 'a_very_long_username_that_keeps_going_and_going_0123456789',
			role: 'read',
			is_approved: true,
			is_rejected: false,
			password: DEV_PASSWORD
		},
		{
			id: makeId('users', data.users.length + 2),
			username: 'rejected',
			email: 'rejected@example.com',
			role: 'read',
			is_approved: false,
			is_rejected: true,
			password: DEV_PASSWORD
		}
	);
	return data;
}

export const PRESETS = {
	default: defaultData,
	empty: emptyData,
	large: () => generateData({ seed: 'large', movies: 3000, locations: 150, depth: 4, users: 25 }),
	edge: edgeData
} satisfies Record<string, () => MockData>;

export type PresetName = keyof typeof PRESETS;
export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];
