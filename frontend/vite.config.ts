import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { msw } from 'msw/vite';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { svelteTesting } from '@testing-library/svelte/vite';
import tailwindcss from '@tailwindcss/vite';
import { isMockOn, MOCK_ENV_VAR } from './src/lib/server/mockGuard.ts';

export default defineConfig(({ mode }) => {
	// Front-end-only mode: the API is mocked in the browser (see src/mock/)
	const apiMock = isMockOn(loadEnv(mode, import.meta.dirname, 'VITE_')[MOCK_ENV_VAR]);

	return {
	define: { __API_MOCK__: JSON.stringify(apiMock) },
	// pre-bundle, or the first mock-mode page load reloads when Vite discovers it
	optimizeDeps: { include: apiMock ? ['msw', 'msw/browser'] : [] },
	plugins: [
		// serves mockServiceWorker.js in dev and adds it to a mock build only
		...(apiMock ? [msw({ mode: 'worker-only' })] : []),
		// Tailwind's CSS pipeline chokes on third-party component styles under vitest and is
		// irrelevant to behaviour tests
		...(mode === 'test' ? [] : [tailwindcss()]),
		sveltekit({
			// Node server build, used by the production Docker image
			adapter: adapter(),
			// Kit 3 removed the built-in $lib; keep the alias until imports move to #lib
			alias: { $lib: 'src/lib' }
		}),
		svelteTesting()
	],
	server: {
		port: 3000
	},
	test: {
		environment: 'jsdom',
		include: ['src/**/*.test.ts'],
		setupFiles: ['src/test/setup.ts'],
		clearMocks: true
	}
	};
});
