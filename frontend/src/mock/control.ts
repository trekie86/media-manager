/**
 * Scripting interface for testers, tests and agents: `window.__mediaManagerMock`,
 * plus `?mockX=` URL parameters applied before the app starts.
 */
import { auth } from '$lib/stores/auth';
import type { UserRole } from '$lib/api/auth';
import { tokenFor } from './backend';
import { generateData, type GenerateOptions } from './generate';
import { nextId } from './ids';
import { PRESET_NAMES, PRESETS, type PresetName } from './presets';
import { DEV_PASSWORD } from './seed';
import { backend, DEFAULT_SETTINGS, loadSettings, persist, replaceData, saveSettings } from './store';
import type { ApiArea, Collection, ErrorStatus, MockData, MockSettings, MockUser, TmdbMode } from './types';

/** Kept as a literal so it survives minification: the production guard looks for it. */
export const MOCK_SENTINEL = '__MEDIA_MANAGER_API_MOCK__';

type Record_ = { id: string | number } & { [key: string]: unknown };

function records(collection: Collection): Record_[] {
	const list = backend.data[collection];
	if (!list) throw new Error(`Unknown collection "${collection}"`);
	return list as unknown as Record_[];
}

/** Apply a change to a copy of the data, so a bad edit is rejected as a whole. */
function edit(change: (data: MockData) => void): void {
	const draft = structuredClone(backend.data);
	change(draft);
	replaceData(draft);
}

const ROLE_ALIASES: Record<string, { username: string; role: UserRole; approved: boolean }> = {
	admin: { username: 'admin', role: 'admin', approved: true },
	write: { username: 'writer', role: 'write', approved: true },
	writer: { username: 'writer', role: 'write', approved: true },
	read: { username: 'reader', role: 'read', approved: true },
	reader: { username: 'reader', role: 'read', approved: true },
	pending: { username: 'pending', role: 'read', approved: false }
};

/** A user for a role name or username, creating the role's dev account if need be. */
function findUser(who: string): MockUser {
	const users = backend.data.users;
	const alias = ROLE_ALIASES[who];
	if (!alias) {
		const user = users.find((u) => u.username === who);
		if (!user) throw new Error(`No mock user or role called "${who}"`);
		return user;
	}
	const fits = (u: MockUser) =>
		u.role === alias.role && u.is_approved === alias.approved && !u.is_rejected;
	const existing = users.find((u) => u.username === alias.username && fits(u)) ?? users.find(fits);
	if (existing) return existing;
	const taken = users.some((u) => u.username === alias.username);
	const user: MockUser = {
		id: nextId('users', users),
		username: taken ? `${alias.username}-${users.length + 1}` : alias.username,
		role: alias.role,
		is_approved: alias.approved,
		is_rejected: false,
		password: DEV_PASSWORD
	};
	users.push(user);
	persist();
	return user;
}

export const control = {
	sentinel: MOCK_SENTINEL,
	presets: PRESET_NAMES,

	/** A copy of the whole dataset (the import/export format). */
	export: (): MockData => structuredClone(backend.data),
	import: (data: MockData) => replaceData(data),

	loadPreset(name: PresetName) {
		if (!PRESET_NAMES.includes(name)) throw new Error(`Unknown preset "${name}"`);
		replaceData(PRESETS[name]());
	},
	generate: (options: GenerateOptions = {}) => replaceData(generateData(options)),
	/** Default data and default simulation settings. */
	reset() {
		replaceData(PRESETS.default());
		saveSettings(DEFAULT_SETTINGS);
	},

	/** Add a record; an id is assigned if it has none. Returns the id. */
	add(collection: Collection, record: { [key: string]: unknown }): string | number {
		const list = records(collection);
		const id =
			(record.id as string | number | undefined) ??
			(collection === 'genres'
				? Math.max(0, ...list.map((g) => Number(g.id))) + 1
				: nextId(collection, list as { id: string }[]));
		if (list.some((r) => r.id === id)) throw new Error(`${collection} already has id ${id}`);
		edit((data) => (data[collection] as unknown as Record_[]).push({ ...record, id }));
		return id;
	},
	/** Merge `changes` into a record. Skips the backend rules, to set up any state. */
	update(collection: Collection, id: string | number, changes: { [key: string]: unknown }) {
		edit((data) => {
			const record = (data[collection] as unknown as Record_[]).find((r) => String(r.id) === String(id));
			if (!record) throw new Error(`${collection} has no id ${id}`);
			Object.assign(record, changes);
		});
	},
	remove(collection: Collection, id: string | number) {
		edit((data) => {
			const list = data[collection] as unknown as Record_[];
			const at = list.findIndex((r) => String(r.id) === String(id));
			if (at < 0) throw new Error(`${collection} has no id ${id}`);
			list.splice(at, 1);
		});
	},

	/** Sign in as a role (admin, writer, reader, pending) or username. Reload to see it. */
	loginAs(who: string): string {
		const { username } = findUser(who);
		auth.login(tokenFor(username), { username });
		return username;
	},
	logout: () => auth.logout(),

	settings: (): MockSettings => loadSettings(),
	/** Change latency, forced errors, offline or TMDB behaviour; applies to the next request. */
	configure: (changes: Partial<MockSettings>): MockSettings => saveSettings(changes)
};

export type MockControl = typeof control;

const GENERATE_PARAMS = ['mockSeed', 'mockMovies', 'mockLocations', 'mockDepth', 'mockUsers'];

/**
 * Apply `?mockX=` parameters and return the URL without them (null if there were
 * none), so a reload doesn't apply them again.
 */
export function applyUrlParams(href: string): string | null {
	const url = new URL(href);
	const keys = [...url.searchParams.keys()].filter((k) => k.startsWith('mock'));
	if (!keys.length) return null;
	const get = (key: string) => url.searchParams.get(key);
	const number = (key: string) => (get(key) === null ? undefined : Number(get(key)));
	const flag = (key: string) => !['', '0', 'false'].includes(get(key) ?? '');

	if (flag('mockReset')) control.reset();
	const preset = get('mockPreset');
	if (preset) control.loadPreset(preset as PresetName);
	if (GENERATE_PARAMS.some((k) => keys.includes(k))) {
		control.generate({
			seed: get('mockSeed') ?? undefined,
			movies: number('mockMovies'),
			locations: number('mockLocations'),
			depth: number('mockDepth'),
			users: number('mockUsers')
		});
	}

	const settings: Partial<MockSettings> = {};
	if (keys.includes('mockLatency')) settings.latencyMs = number('mockLatency') || 0;
	if (keys.includes('mockOffline')) settings.offline = flag('mockOffline');
	if (keys.includes('mockError')) settings.error = (Number(get('mockError')) || null) as ErrorStatus | null;
	if (keys.includes('mockErrorArea')) settings.errorArea = get('mockErrorArea') as ApiArea | 'all';
	if (keys.includes('mockErrorWrites')) settings.errorWritesOnly = flag('mockErrorWrites');
	if (keys.includes('mockTmdb')) settings.tmdb = get('mockTmdb') as TmdbMode;
	control.configure(settings);

	const role = get('mockRole');
	if (role) control.loginAs(role);

	for (const key of keys) url.searchParams.delete(key);
	return url.href;
}
