import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { goto } from '$app/navigation';
import { ApiError } from '$lib/api/client';
import { loginAs, makeUser } from '../../../../test/helpers';
import Page from './+page.svelte';

vi.mock('$lib/api/users', () => ({
	listUsers: vi.fn(),
	approveUser: vi.fn(),
	rejectUser: vi.fn(),
	setUserRole: vi.fn(),
	deleteUser: vi.fn()
}));
import * as usersApi from '$lib/api/users';

const pending = makeUser({ id: 'p1', username: 'newbie', is_approved: false });
const active = makeUser({ id: 'a1', username: 'alice', role: 'write' });
const me = makeUser({ id: 'm1', username: 'boss', role: 'admin' });
const rejected = makeUser({ id: 'r1', username: 'spammer', is_approved: false, is_rejected: true });

beforeEach(() => {
	loginAs('admin', 'boss');
	vi.mocked(usersApi.listUsers).mockResolvedValue([pending, active, me, rejected]);
});

describe('admin users page', () => {
	it('groups users into pending, active and rejected sections', async () => {
		render(Page);
		await screen.findByText('newbie');
		expect(screen.getByText(/Waiting for approval \(1\)/)).toBeInTheDocument();
		expect(screen.getByText(/Active users \(2\)/)).toBeInTheDocument();
		expect(screen.getByText(/Rejected \(1\)/)).toBeInTheDocument();
	});

	it('approves a pending user and moves them to active', async () => {
		vi.mocked(usersApi.approveUser).mockResolvedValue({ ...pending, is_approved: true });
		render(Page);
		const row = (await screen.findByText('newbie')).closest('li')!;
		await userEvent.click(within(row).getByRole('button', { name: 'Approve' }));
		expect(usersApi.approveUser).toHaveBeenCalledWith('p1');
		await screen.findByText(/Active users \(3\)/);
		expect(screen.getByText(/Waiting for approval \(0\)/)).toBeInTheDocument();
	});

	it('rejects a pending user', async () => {
		vi.mocked(usersApi.rejectUser).mockResolvedValue({
			...pending,
			is_rejected: true
		});
		render(Page);
		const row = (await screen.findByText('newbie')).closest('li')!;
		await userEvent.click(within(row).getByRole('button', { name: 'Reject' }));
		expect(usersApi.rejectUser).toHaveBeenCalledWith('p1');
		await screen.findByText(/Rejected \(2\)/);
	});

	it('removes a user only after confirmation', async () => {
		vi.mocked(usersApi.deleteUser).mockResolvedValue(undefined);
		const confirmSpy = vi.spyOn(window, 'confirm');
		render(Page);
		const row = (await screen.findByText('alice')).closest('li')!;

		confirmSpy.mockReturnValueOnce(false);
		await userEvent.click(within(row).getByRole('button', { name: 'Delete' }));
		expect(usersApi.deleteUser).not.toHaveBeenCalled();

		confirmSpy.mockReturnValueOnce(true);
		await userEvent.click(within(row).getByRole('button', { name: 'Delete' }));
		expect(usersApi.deleteUser).toHaveBeenCalledWith('a1');
		await waitFor(() => expect(screen.queryByText('alice')).not.toBeInTheDocument());
	});

	it('cannot reject, delete or change the role of yourself', async () => {
		render(Page);
		const row = (await screen.findByText('boss')).closest('li')!;
		expect(within(row).getByRole('button', { name: 'Reject' })).toBeDisabled();
		expect(within(row).getByRole('button', { name: 'Delete' })).toBeDisabled();
		expect(within(row).getByRole('combobox')).toBeDisabled();
	});

	it('changes a role', async () => {
		vi.mocked(usersApi.setUserRole).mockResolvedValue({ ...active, role: 'admin' });
		render(Page);
		const select = await screen.findByLabelText('Role for alice');
		await userEvent.selectOptions(select, 'admin');
		expect(usersApi.setUserRole).toHaveBeenCalledWith('a1', 'admin');
	});

	it('redirects non-admins (403) back to movies', async () => {
		vi.mocked(usersApi.listUsers).mockRejectedValue(new ApiError(403, 'Forbidden'));
		render(Page);
		await waitFor(() => expect(goto).toHaveBeenCalledWith('/movies'));
	});
});
