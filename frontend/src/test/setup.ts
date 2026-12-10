import '@testing-library/jest-dom/vitest';
import { vi, afterEach } from 'vitest';
import { auth } from '$lib/stores/auth';

// SvelteKit runtime modules are not available outside the kit; stub them.
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), params: {} }
}));

// jsdom has no matchMedia; svelte/motion (used by svelte-multiselect) needs it.
if (!window.matchMedia) {
	window.matchMedia = (query: string) =>
		({
			matches: false,
			media: query,
			onchange: null,
			addEventListener: () => {},
			removeEventListener: () => {},
			addListener: () => {},
			removeListener: () => {},
			dispatchEvent: () => false
		}) as MediaQueryList;
}

afterEach(() => {
	auth.logout();
	localStorage.clear();
});
