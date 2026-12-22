/** Mock mode entry point. Only imported when VITE_API_MOCK is on (hooks.client.ts). */
import { setupWorker } from 'msw/browser';
import { mount } from 'svelte';
import { applyUrlParams, control } from './control';
import { createHandlers } from './handlers';
import MockPanel from './MockPanel.svelte';

declare global {
	interface Window {
		__mediaManagerMock?: typeof control;
	}
}

export async function startMock(): Promise<void> {
	let problem = '';
	try {
		if (!('serviceWorker' in navigator)) {
			throw new Error('Service workers need http://localhost or HTTPS');
		}
		await setupWorker(...createHandlers()).start({ onUnhandledFrame: 'bypass', quiet: true });
		const cleaned = applyUrlParams(location.href);
		if (cleaned) {
			// load the clean URL (rewriting history here would upset SvelteKit's router)
			location.replace(cleaned);
			await new Promise(() => {});
		}
	} catch (err) {
		console.error('Mock API problem', err);
		problem = err instanceof Error ? err.message : String(err);
	}
	window.__mediaManagerMock = control;
	mount(MockPanel, { target: document.body, props: { problem } });
}
