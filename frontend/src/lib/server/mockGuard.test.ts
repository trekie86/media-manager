// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findMockProblems, MOCK_SENTINEL, MOCK_WORKER_FILE } from './mockGuard';

let dir: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'mock-guard-'));
	mkdirSync(join(dir, '_app'));
	writeFileSync(join(dir, '_app', 'app.js'), 'console.log("app")');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('findMockProblems', () => {
	it('passes a clean build with the mock off', () => {
		expect(findMockProblems(dir, [undefined, '', 'false', '0'])).toEqual([]);
	});

	it('flags the env var', () => {
		expect(findMockProblems(dir, [undefined, 'true'])).toHaveLength(1);
	});

	it('flags the service worker file', () => {
		writeFileSync(join(dir, MOCK_WORKER_FILE), '');
		expect(findMockProblems(dir, [])).toHaveLength(1);
	});

	it('flags mock code bundled in a nested chunk', () => {
		writeFileSync(join(dir, '_app', 'chunk.js'), `x("${MOCK_SENTINEL}")`);
		expect(findMockProblems(dir, [])).toHaveLength(1);
	});

	it('fails closed when the build directory is missing', () => {
		expect(findMockProblems(join(dir, 'nope'), [])).toHaveLength(1);
	});
});
