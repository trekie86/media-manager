import { dev } from '$app/env';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { resolve } from 'node:path';
import { findMockProblems, MOCK_ENV_VAR } from '$lib/server/mockGuard';

let problems: string[] = [];

export const init: ServerInit = () => {
	if (dev) return;
	// adapter-node serves build/client relative to the working directory (/app in the image)
	problems = findMockProblems(resolve('build/client'), [
		process.env[MOCK_ENV_VAR],
		import.meta.env[MOCK_ENV_VAR]
	]);
	if (problems.length) {
		console.error(`Refusing to serve: API mock detected.\n- ${problems.join('\n- ')}`);
	}
};

// 503 on every page fails the container HEALTHCHECK (GET /), so the deploy rolls back.
export const handle: Handle = ({ event, resolve }) =>
	problems.length
		? new Response('Service unavailable: API mock detected in a production build', { status: 503 })
		: resolve(event);
