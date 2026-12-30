import { expect, open, signIn, test } from './helpers';

for (const [username, seesUsers] of [
	['admin', true],
	['writer', false],
	['reader', false]
] as const) {
	test(`${username} signs in and sees the right navigation`, async ({ page, isMobile }) => {
		await open(page, '/login');
		await signIn(page, username);
		await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();
		if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
		await expect(page.getByRole('link', { name: /Users/ })).toHaveCount(seesUsers ? 1 : 0);
		if (isMobile) await page.getByRole('button', { name: 'Close navigation' }).click();
		await expect(page.getByRole('button', { name: 'Add Movie' })).toHaveCount(
			username === 'reader' ? 0 : 1
		);
	});
}

test('a reload keeps the session and its data', async ({ page }) => {
	await open(page, '/movies', { role: 'reader' });
	await expect(page.getByText('6 titles')).toBeVisible();
	await page.reload();
	await expect(page.getByText('6 titles')).toBeVisible();
});

test('signing out returns to the sign-in page', async ({ page, isMobile }) => {
	await open(page, '/movies', { role: 'admin' });
	if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
	await page.getByRole('button', { name: /admin/ }).click();
	await page.getByRole('button', { name: 'Sign Out' }).click();
	await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
});

test.describe('refused sign-ins', () => {
	test.use({ allowErrors: true });

	test('a pending account is told so', async ({ page }) => {
		await open(page, '/login');
		await signIn(page, 'pending');
		await expect(page.getByText('Account is pending approval')).toBeVisible();
	});

	test('a wrong password is rejected', async ({ page }) => {
		await open(page, '/login');
		await signIn(page, 'admin', 'nope');
		await expect(page.getByText('Invalid username or password')).toBeVisible();
	});

	test('a new account waits for approval', async ({ page }) => {
		await open(page, '/register');
		await page.getByLabel('Username').fill('newbie');
		await page.getByLabel(/^Password/).fill('Passw0rdOk');
		await page.getByLabel('Confirm Password').fill('Passw0rdOk');
		await page.getByRole('button', { name: 'Create Account' }).click();
		await expect(page.getByText('An administrator needs to approve it')).toBeVisible();
		await page.getByRole('link', { name: 'Back to sign in' }).click();
		await signIn(page, 'newbie', 'Passw0rdOk');
		await expect(page.getByText('Account is pending approval')).toBeVisible();
	});
});
