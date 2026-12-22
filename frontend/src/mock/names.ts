/** Port of backend/app/services/storage_names.py (clone name suggestions). */
export const nameKey = (name: string) => name.trim().toLowerCase();

function nextLetters(token: string): string {
	const letters = [...token.toUpperCase()];
	let i = letters.length - 1;
	while (i >= 0 && letters[i] === 'Z') letters[i--] = 'A';
	if (i < 0) letters.unshift('A');
	else letters[i] = String.fromCharCode(letters[i].charCodeAt(0) + 1);
	const result = letters.join('');
	return token === token.toLowerCase() ? result.toLowerCase() : result;
}

export function nextName(input: string): string {
	const name = input.trim();

	const number = /^([\s\S]*?)(\d+)$/.exec(name);
	if (number) {
		const [, prefix, digits] = number;
		return prefix + String(BigInt(digits) + 1n).padStart(digits.length, '0');
	}

	const letters = /^([\s\S]*?(?:[^A-Za-z]|^))([A-Z]{1,2}|[a-z]{1,2})$/.exec(name);
	if (letters) return letters[1] + nextLetters(letters[2]);

	return /^[\s\S]*\S\s+copy$/i.test(name) ? `${name} 2` : `${name} copy`;
}

export function nameSequence(start: string, count: number): string[] {
	const names: string[] = [];
	let current = start.trim();
	for (let i = 0; i < count; i++) {
		names.push(current);
		current = nextName(current);
	}
	return names;
}

export function suggestStartName(source: string, isTaken: (name: string) => boolean): string {
	let candidate = nextName(source);
	for (let i = 0; i < 1000; i++) {
		if (!isTaken(candidate)) return candidate;
		candidate = nextName(candidate);
	}
	throw new Error('Could not find a free name');
}
