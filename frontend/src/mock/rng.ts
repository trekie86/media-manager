/** Small seeded PRNG (mulberry32), so a seed always reproduces the same data. */
export function createRng(seed: string | number) {
	// FNV-1a turns any seed text into the 32-bit state
	let state = 0x811c9dc5;
	for (const ch of String(seed)) state = Math.imul(state ^ ch.codePointAt(0)!, 0x01000193);

	function next(): number {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
	const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)];
	const chance = (p: number) => next() < p;
	return { next, int, pick, chance };
}
