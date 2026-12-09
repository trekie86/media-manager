import adapter from '@sveltejs/adapter-node';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		// Node server build, used by the production Docker image
		adapter: adapter()
	}
};

export default config;
