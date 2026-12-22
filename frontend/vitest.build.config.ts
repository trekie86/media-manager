/** Slow tests that run real builds: `pnpm test:build`. */
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['build-tests/**/*.test.ts'],
		testTimeout: 240_000,
		hookTimeout: 240_000,
		fileParallelism: false
	}
});
