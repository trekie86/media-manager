/** Ids look like MongoDB ObjectIds (24 hex characters), which the rules check for. */
const PREFIX = { users: '1', storage: '2', movies: '3' } as const;

export function makeId(collection: keyof typeof PREFIX, n: number): string {
	return PREFIX[collection] + n.toString(16).padStart(23, '0');
}

export const isObjectId = (value: unknown): value is string =>
	typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);

/** The next unused id for a record added at runtime. */
export function nextId(collection: keyof typeof PREFIX, existing: { id: string }[]): string {
	const used = new Set(existing.map((r) => r.id));
	let n = existing.length + 1;
	while (used.has(makeId(collection, n))) n++;
	return makeId(collection, n);
}
