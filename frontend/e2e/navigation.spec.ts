import { expect, open, test } from './helpers';

for (const width of [320, 375, 768, 1024]) {
	test(`navigation at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		await open(page, '/movies', { role: 'admin' });
		await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();
		const nav = page.getByRole('navigation');
		const main = page.locator('main');
		const drawer = page.locator('#app-navigation');
		const toggle = page.getByRole('button', { name: 'Open navigation' });
		if (width < 1024) {
			await expect(nav).toBeHidden();
			await expect.poll(() => drawer.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
			expect(await main.evaluate(el => el.getBoundingClientRect().width)).toBe(width);
			await toggle.click();
			const close = page.getByRole('button', { name: 'Close navigation' });
			await expect(nav).toBeVisible();
			await expect(close).toBeFocused();
			await expect.poll(() => drawer.evaluate(el => el.getBoundingClientRect().left)).toBe(0);
			await close.press('Shift+Tab');
			await expect(page.getByRole('button', { name: /admin/ })).toBeFocused();
			await page.keyboard.press('Tab');
			await expect(close).toBeFocused();
			await close.press('Escape');
			await expect(toggle).toBeFocused();
			await expect(nav).toBeHidden();
			await toggle.click();
			await page.getByRole('button', { name: 'Dismiss navigation' }).click({ position: { x: width - 10, y: 200 } });
			await expect(nav).toBeHidden();
			await toggle.click();
			await nav.getByRole('link', { name: /Storage/ }).click();
			await expect(page).toHaveURL(/\/storage$/);
			await expect(nav).toBeHidden();
		} else {
			await expect(nav).toBeVisible();
			await expect(toggle).toBeHidden();
			expect(await main.evaluate(el => el.getBoundingClientRect().width)).toBe(width - 240);
		}
	});
}
