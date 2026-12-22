import { expect, test as base, type Page } from '@playwright/test';
import type { MockControl } from '../src/mock/control';

declare global {
	interface Window {
		__mediaManagerMock?: MockControl;
	}
}

/**
 * Fails a test on an uncaught exception or unexpected console error. Tests that
 * force API failures set `allowErrors`.
 */
export const test = base.extend<{ allowErrors: boolean; consoleErrors: void }>({
	allowErrors: [false, { option: true }],
	consoleErrors: [
		async ({ page, allowErrors }, use) => {
			const errors: string[] = [];
			page.on('pageerror', (e) => errors.push(String(e)));
			page.on('console', (m) => {
				if (m.type() === 'error') errors.push(m.text());
			});
			await use();
			if (!allowErrors) expect(errors).toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };

/** Open a page with `?mockX=` set-up applied, and wait for the mock to be ready. */
export async function open(page: Page, path: string, mock: Record<string, string | number> = {}) {
	const params = new URLSearchParams(
		Object.entries(mock).map(([k, v]) => [`mock${k[0].toUpperCase()}${k.slice(1)}`, String(v)])
	);
	const query = params.size ? `${path.includes('?') ? '&' : '?'}${params}` : '';
	await page.goto(path + query);
	await ready(page);
}

/** Wait until the app has started (after the reload that `?mockX=` causes). */
export async function ready(page: Page) {
	await expect(page.locator('body[data-ready]')).toBeAttached({ timeout: 30_000 });
}

export async function signIn(page: Page, username: string, password = 'DevPassword1') {
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign In' }).click();
}
