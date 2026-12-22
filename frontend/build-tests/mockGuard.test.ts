/**
 * Builds the app with and without the mock. The production guard must reject the
 * former, and the latter must contain no trace of it. Leaves a clean build/.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findMockProblems } from '../src/lib/server/mockGuard';

const root = join(import.meta.dirname, '..');
const client = join(root, 'build', 'client');

function build(...args: string[]) {
	// Vitest's own variables would make Vite (and svelteTesting) build a test bundle
	const env = Object.fromEntries(
		Object.entries(process.env).filter(
			([name]) => !/^(VITEST.*|VITE_.*|NODE_ENV|TEST|DEV|PROD|MODE|SSR|BASE_URL)$/.test(name)
		)
	);
	execFileSync('pnpm', ['exec', 'vite', 'build', ...args], {
		cwd: root,
		env,
		stdio: 'pipe',
		shell: process.platform === 'win32'
	});
}

/** Start the built server and return the status of the sign-in page. */
async function status(port: number): Promise<number> {
	const server = spawn('node', ['build'], {
		cwd: root,
		env: { ...process.env, NODE_ENV: 'production', PORT: String(port), VITE_API_MOCK: '' },
		stdio: 'ignore'
	});
	try {
		for (let attempt = 0; attempt < 50; attempt++) {
			const res = await fetch(`http://127.0.0.1:${port}/login`).catch(() => null);
			if (res) return res.status;
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
		throw new Error('server did not start');
	} finally {
		server.kill();
	}
}

const builtFiles = () =>
	readdirSync(join(root, 'build'), { recursive: true, encoding: 'utf8' }).filter((f) =>
		/\.(js|css|html)$/.test(f)
	);

describe('production guard', () => {
	it('rejects a build that includes the mock', async () => {
		build('--mode', 'mock');
		const problems = findMockProblems(client, []);
		expect(problems.join('\n')).toContain('mock service worker in build');
		expect(problems.join('\n')).toContain('mock code in build');
		expect(await status(4391)).toBe(503);
	});

	it('passes a normal build, which has no mock code or data', async () => {
		build();
		expect(findMockProblems(client, [])).toEqual([]);
		const leaked = builtFiles().filter((file) =>
			/DevPassword1|mm_mock_|Glass-door cabinet by the TV|Mock data controls/.test(
				readFileSync(join(root, 'build', file), 'utf8')
			)
		);
		expect(leaked).toEqual([]);
		expect(await status(4392)).toBe(200);
	});
});
