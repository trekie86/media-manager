import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vitest/config';
import { svelteTesting } from '@testing-library/svelte/vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => ({
	plugins: [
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
}));
