import type { ClientInit } from '@sveltejs/kit/hooks';

// __API_MOCK__ is a build-time constant, so a normal build drops the mock entirely.
export const init: ClientInit = async () => {
	if (__API_MOCK__) {
		const { startMock } = await import('./mock');
		await startMock();
	}
};
