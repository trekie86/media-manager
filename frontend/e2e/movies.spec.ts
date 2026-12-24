import { expect, open, test } from './helpers';

test('search and filters narrow the list', async ({ page }) => {
	await open(page, '/movies', { role: 'reader' });
	await page.getByPlaceholder('Search movies…').fill('matrix');
	await page.getByPlaceholder('Search movies…').press('Enter');
	await expect(page.getByText('1 title', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Clear filters' }).click();
	await expect(page.getByText('6 titles')).toBeVisible();
	await page.locator('select').first().selectOption('DVD');
	await expect(page.getByText('3 titles')).toBeVisible();
});

test('add from TMDB, edit and delete a movie', async ({ page, isMobile }) => {
	test.fixme(isMobile, '#54: the sidebar covers the poster actions on a phone');
	await open(page, '/movies', { role: 'writer' });
	await page.getByRole('button', { name: 'Add Movie' }).click();
	await page.getByPlaceholder('Search TMDB for a title…').fill('godfather');
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await page.getByRole('button', { name: /The Godfather/ }).click();
	await expect(page.getByLabel('Runtime (min)')).toHaveValue('175');
	await page.getByRole('button', { name: 'Add Movie' }).last().click();
	await expect(page.getByText('7 titles')).toBeVisible();

	const card = page.locator('.group', { hasText: 'The Godfather' });
	await card.hover();
	await card.getByTitle('Edit').click();
	await page.getByLabel(/^Title/).fill('The Godfather (restored)');
	await page.getByRole('button', { name: 'Save Changes' }).click();
	await expect(page.getByText('The Godfather (restored)').first()).toBeVisible();

	const edited = page.locator('.group', { hasText: 'restored' });
	await edited.hover();
	await edited.getByTitle('Delete').click();
	await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
	await expect(page.getByText('6 titles')).toBeVisible();
});

test('a movie without a TMDB match can be given one', async ({ page, isMobile }) => {
	test.fixme(isMobile, '#54: the sidebar covers the poster actions on a phone');
	await open(page, '/movies', { role: 'writer' });
	await page.getByRole('button', { name: 'Add Movie' }).click();
	await page.getByLabel(/^Title/).fill('Aliens');
	await page.getByRole('button', { name: 'Add Movie' }).last().click();

	const card = page.locator('.group', { hasText: 'Aliens' });
	await card.hover();
	await card.getByTitle('Find on TMDB').click();
	await page.getByRole('button', { name: /Aliens/ }).last().click();
	await page.getByRole('button', { name: 'Save Changes' }).click();
	await card.hover();
	await expect(card.getByTitle('Fetch TMDB metadata')).toBeVisible();
});

test('an empty collection shows the empty state', async ({ page }) => {
	await open(page, '/movies', { preset: 'empty', role: 'admin' });
	await expect(page.getByText('No movies found')).toBeVisible();
});

test('a large collection loads a full page', async ({ page }) => {
	await open(page, '/movies', { preset: 'large', role: 'admin' });
	await expect(page.getByText('200 titles')).toBeVisible();
});

test('edge-case data renders', async ({ page }) => {
	await open(page, '/movies', { preset: 'edge', role: 'admin' });
	await expect(page.getByText('38 titles')).toBeVisible();
	await expect(page.getByText('<script>alert("x")</script> & Sons').first()).toBeVisible();
});

test.describe('failures', () => {
	test.use({ allowErrors: true });

	for (const status of [403, 404, 500]) {
		test(`a ${status} while loading is shown`, async ({ page }) => {
			await open(page, '/movies', { role: 'admin', error: status, errorArea: 'movies' });
			const message = { 403: 'Requires admin role', 404: 'Not Found', 500: 'Simulated 500 error' };
			await expect(page.getByText(message[status as 403])).toBeVisible();
		});
	}

	test('a failed save keeps the form open with the reason', async ({ page }) => {
		await open(page, '/movies', { role: 'admin', error: 422, errorArea: 'movies', errorWrites: 1 });
		await page.getByRole('button', { name: 'Add Movie' }).click();
		await page.getByLabel(/^Title/).fill('Anything');
		await page.getByRole('button', { name: 'Add Movie' }).last().click();
		await expect(page.getByText('Simulated validation error')).toBeVisible();
	});

	test('an expired session goes back to sign-in', async ({ page }) => {
		await open(page, '/movies', { role: 'admin', error: 401 });
		await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
	});

	test('offline is reported and keeps the session', async ({ page }) => {
		await open(page, '/movies', { role: 'admin', offline: 1 });
		await expect(page.getByText('Failed to load movies')).toBeVisible();
		await page.evaluate(() => window.__mediaManagerMock!.configure({ offline: false }));
		await page.reload();
		await expect(page.getByText('6 titles')).toBeVisible();
	});

	test('a TMDB outage is reported on enrich', async ({ page }) => {
		await open(page, '/movies', { role: 'admin', tmdb: 'down' });
		const card = page.locator('.group', { hasText: 'Jaws' });
		await card.hover();
		await card.getByTitle('Fetch TMDB metadata').click();
		await expect(page.getByText('Could not reach TMDB')).toBeVisible();
	});
});
