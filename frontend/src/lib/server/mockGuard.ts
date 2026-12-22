/**
 * Keeps the API mock (issue #56) out of production. The mock layer must be
 * identifiable by the markers below, so any one of them in a production server
 * means it is unfit to serve.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Turns mock mode on, at build or run time. */
export const MOCK_ENV_VAR = 'VITE_API_MOCK';
/** Mock Service Worker's worker script. */
export const MOCK_WORKER_FILE = 'mockServiceWorker.js';
/** The mock entry module must include this string in a way that survives minification. */
export const MOCK_SENTINEL = '__MEDIA_MANAGER_API_MOCK__';

const OFF_VALUES = ['', '0', 'false'];

export const isMockOn = (value: string | undefined): boolean =>
	value !== undefined && !OFF_VALUES.includes(value.trim().toLowerCase());

/**
 * Returns why the mock is (or may be) present; an empty list means clean.
 * Fails closed: a build directory that can't be inspected is a problem.
 */
export function findMockProblems(
	clientDir: string,
	envValues: (string | undefined)[]
): string[] {
	const problems: string[] = [];

	if (envValues.some(isMockOn)) {
		problems.push(`${MOCK_ENV_VAR} is set`);
	}

	if (!existsSync(clientDir)) {
		problems.push(`cannot verify the build: ${clientDir} does not exist`);
		return problems;
	}

	for (const file of readdirSync(clientDir, { recursive: true, encoding: 'utf8' })) {
		if (file.endsWith(MOCK_WORKER_FILE)) {
			problems.push(`mock service worker in build: ${file}`);
		} else if (file.endsWith('.js') && readFileSync(join(clientDir, file), 'utf8').includes(MOCK_SENTINEL)) {
			problems.push(`mock code in build: ${file}`);
		}
	}

	return problems;
}
