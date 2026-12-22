/** Persistence: the mock database and settings live in localStorage. */
import { MockBackend } from './backend';
import { PRESETS } from './presets';
import type { MockData, MockSettings } from './types';

export const DATA_KEY = 'mm_mock_data';
export const SETTINGS_KEY = 'mm_mock_settings';

export const DEFAULT_SETTINGS: MockSettings = {
	latencyMs: 0,
	offline: false,
	error: null,
	errorArea: 'all',
	errorWritesOnly: false,
	tmdb: 'ok'
};

function read<T>(key: string): T | null {
	try {
		return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
	} catch {
		return null;
	}
}

/** Returns why `value` isn't a dataset, or null if it is one. */
export function dataProblem(value: unknown): string | null {
	const data = value as MockData | null;
	if (!data || typeof data !== 'object') return 'Not a JSON object';
	if (data.version !== 1) return 'Unsupported or missing "version" (expected 1)';
	const required = {
		users: ['id', 'username', 'role', 'password'],
		storage: ['id', 'name', 'type', 'path'],
		movies: ['id', 'title', 'year', 'format', 'storage_id'],
		genres: ['id', 'name']
	} as const;
	for (const [collection, fields] of Object.entries(required)) {
		const records = data[collection as keyof typeof required] as unknown;
		if (!Array.isArray(records)) return `"${collection}" must be an array`;
		for (const [i, record] of records.entries()) {
			const missing = fields.find((f) => record?.[f] === undefined);
			if (missing) return `${collection}[${i}] is missing "${missing}"`;
		}
	}
	return null;
}

export function loadSettings(): MockSettings {
	return { ...DEFAULT_SETTINGS, ...read<Partial<MockSettings>>(SETTINGS_KEY) };
}

export function saveSettings(changes: Partial<MockSettings>): MockSettings {
	const settings = { ...loadSettings(), ...changes };
	localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
	return settings;
}

export function loadData(): MockData {
	const saved = read<MockData>(DATA_KEY);
	return saved && !dataProblem(saved) ? saved : PRESETS.default();
}

export const backend = new MockBackend(loadData(), () => loadSettings().tmdb);

export function persist(): void {
	try {
		localStorage.setItem(DATA_KEY, JSON.stringify(backend.data));
	} catch (err) {
		throw new Error('The mock dataset is too large to save in localStorage', { cause: err });
	}
}

export function replaceData(data: MockData): void {
	const problem = dataProblem(data);
	if (problem) throw new Error(problem);
	const previous = backend.data;
	backend.data = structuredClone(data);
	try {
		persist();
	} catch (err) {
		backend.data = previous;
		throw err;
	}
}

// Another tab changed the data: pick it up rather than overwrite it
if (typeof window !== 'undefined') {
	window.addEventListener('storage', (e) => {
		if (e.key === DATA_KEY) backend.data = loadData();
	});
}
