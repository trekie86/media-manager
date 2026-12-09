import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-node';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			// Node server build, used by the production Docker image
			adapter: adapter(),
			// Kit 3 removed the built-in $lib; keep the alias until imports move to #lib
			alias: { $lib: 'src/lib' }
		})
	],
	server: {
		port: 3000
	}
});
