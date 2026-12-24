import type { Page } from '@playwright/test';
import { expect, open, test } from './helpers';

const node = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^\\W*${name}$`) });

test('browse the tree and see contents', async ({ page, isMobile }) => {
	test.fixme(isMobile, '#54: the detail panel has no width on a phone');
	await open(page, '/storage', { role: 'reader' });
	await node(page, 'Living Room Cabinet').click();
	await expect(page.getByText('Inception')).toBeVisible();
	await expect(page.getByRole('button', { name: '+ Add' })).toHaveCount(0);
});

test('add, then clone a location', async ({ page }) => {
	await open(page, '/storage', { role: 'writer' });
	await page.getByRole('button', { name: '+ Add' }).click();
	await page.getByLabel(/^Name/).fill('Attic Bin 1');
	await page.getByRole('button', { name: 'Add Location' }).click();
	await expect(node(page, 'Attic Bin 1')).toBeVisible();

	await node(page, 'Attic Bin 1').click();
	await page.getByRole('button', { name: 'Clone Attic Bin 1' }).click();
	await expect(page.getByLabel(/^New name/)).toHaveValue('Attic Bin 2');
	await page.locator('form').getByRole('button', { name: /Clone|Create/ }).click();
	await expect(node(page, 'Attic Bin 2')).toBeVisible();
});

test('an empty collection invites adding a location', async ({ page }) => {
	await open(page, '/storage', { preset: 'empty', role: 'admin' });
	await expect(page.getByText('No storage locations yet')).toBeVisible();
});

test.describe('rules', () => {
	test.use({ allowErrors: true });

	test('duplicate sibling names are refused', async ({ page }) => {
		await open(page, '/storage', { role: 'admin' });
		await page.getByRole('button', { name: '+ Add' }).click();
		await page.getByLabel(/^Name/).fill('basement shelf');
		await page.getByRole('button', { name: 'Add Location' }).click();
		await expect(page.getByText('Storage name already exists')).toBeVisible();
	});

	test('a location with children cannot be deleted', async ({ page }) => {
		await open(page, '/storage', { role: 'admin' });
		await node(page, 'Living Room Cabinet').click();
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
		await expect(page.getByText('Cannot delete storage with children')).toBeVisible();
	});

	test('a load failure is shown', async ({ page }) => {
		await open(page, '/storage', { role: 'admin', error: 500, errorArea: 'storage' });
		await expect(page.getByText('Simulated 500 error')).toBeVisible();
	});
});

test('the tree can be resized and keeps its width', async ({ page, isMobile }) => {
	test.skip(isMobile, '#54: there is no room to resize on a phone');
	await open(page, '/storage', { role: 'reader' });
	const handle = page.getByRole('separator', { name: 'Resize storage tree' });
	const box = (await handle.boundingBox())!;
	await page.mouse.move(box.x + 2, box.y + 100);
	await page.mouse.down();
	await page.mouse.move(box.x + 202, box.y + 100);
	await page.mouse.up();
	await expect(handle).toHaveAttribute('aria-valuenow', '488');
	await handle.press('ArrowLeft');
	await expect(handle).toHaveAttribute('aria-valuenow', '472');
	await page.reload();
	await expect(handle).toHaveAttribute('aria-valuenow', '472');
});
