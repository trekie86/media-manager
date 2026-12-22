import { expect, open, test } from './helpers';

test('approve, change role, reject and delete accounts', async ({ page }) => {
	await open(page, '/admin/users', { role: 'admin' });
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByText('Waiting for approval (0)')).toBeVisible();

	await page.getByLabel('Role for pending').selectOption('write');
	await expect(page.getByText('pending is now write')).toBeVisible();

	const row = page.getByRole('listitem').filter({ hasText: 'pending@example.com' });
	await row.getByRole('button', { name: 'Reject' }).click();
	await expect(page.getByText('Rejected (1)')).toBeVisible();

	page.on('dialog', (dialog) => dialog.accept());
	await row.getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByText('Rejected (0)')).toBeVisible();
});

for (const role of ['writer', 'reader']) {
	test.describe(`as ${role}`, () => {
		test.use({ allowErrors: true });

		test('the admin page redirects away', async ({ page }) => {
			await open(page, '/admin/users', { role });
			await expect(page.getByRole('heading', { name: 'Movies' })).toBeVisible();
		});
	});
}

test.describe('failures', () => {
	test.use({ allowErrors: true });

	test('a failed load is reported', async ({ page }) => {
		await open(page, '/admin/users', { role: 'admin', error: 500, errorArea: 'users' });
		await expect(page.getByText('Simulated 500 error')).toBeVisible();
	});
});
