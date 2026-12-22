import { expect, open, test } from './helpers';

const panel = 'Mock data controls';

test('presets, generation, role switch and reset from the panel', async ({ page }) => {
	await open(page, '/movies', { role: 'admin' });
	await page.getByRole('button', { name: panel }).click();

	await page.getByLabel('Preset').selectOption('empty');
	await page.getByRole('button', { name: 'Load preset' }).click();
	await expect(page.getByText('No movies found')).toBeVisible();

	// the panel stays open across the reload
	await page.getByLabel('Movies', { exact: true }).fill('12');
	await page.getByLabel('Seed').fill('e2e');
	await page.getByRole('button', { name: 'Generate' }).click();
	await expect(page.getByText('12 titles')).toBeVisible();

	await page.getByRole('button', { name: 'reader', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Add Movie' })).toHaveCount(0);

	await page.getByRole('button', { name: 'Reset to defaults' }).click();
	await expect(page.getByText('6 titles')).toBeVisible();
});

test('export and import round-trip', async ({ page }) => {
	await open(page, '/movies', { preset: 'edge', role: 'admin' });
	await page.getByRole('button', { name: panel }).click();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Export JSON' }).click();
	const file = await (await download).path();

	await page.getByRole('button', { name: 'Reset to defaults' }).click();
	await expect(page.getByText('6 titles')).toBeVisible();
	await page.getByLabel('Import JSON').setInputFiles(file);
	await expect(page.getByText('38 titles')).toBeVisible();
});

test('add a record by hand', async ({ page }) => {
	await open(page, '/movies', { role: 'admin' });
	await page.getByRole('button', { name: panel }).click();
	const storageId = await page.evaluate(() => window.__mediaManagerMock!.export().storage[0].id);
	await page
		.getByLabel('Record JSON')
		.fill(JSON.stringify({ title: 'Injected', year: 2001, format: 'DVD', storage_id: storageId }));
	await page.getByRole('button', { name: 'Add record' }).click();
	await expect(page.getByText('7 titles')).toBeVisible();
});

test('scripts can change behaviour without reloading', async ({ page }) => {
	await open(page, '/movies', { role: 'admin' });
	await expect(page.getByText('6 titles')).toBeVisible();
	await page.evaluate(() => window.__mediaManagerMock!.configure({ latencyMs: 1500 }));
	await page.locator('select').first().selectOption('DVD');
	await expect(page.locator('.animate-pulse').first()).toBeVisible();
	await expect(page.getByText('3 titles')).toBeVisible();
});
