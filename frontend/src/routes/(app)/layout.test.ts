import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { goto } from '$app/navigation';
import { auth } from '$lib/stores/auth';
import { ApiError } from '$lib/api/client';
import { loginAs, makeUser } from '../../test/helpers';
import Layout from './+layout.svelte';

vi.mock('$lib/api/auth', () => ({
	getMe: vi.fn(),
	logout: vi.fn().mockResolvedValue(undefined)
}));
import { getMe } from '$lib/api/auth';

const children = createRawSnippet(() => ({ render: () => '<p>content</p>' }));

describe('app layout auth and role handling', () => {
	it('redirects to /login when there is no token', async () => {
		render(Layout, { children });
		await waitFor(() => expect(goto).toHaveBeenCalledWith('/login'));
		expect(getMe).not.toHaveBeenCalled();
	});

	it('loads the profile from a stored token', async () => {
		localStorage.setItem('mm_token', 'saved');
		vi.mocked(getMe).mockResolvedValue(makeUser({ username: 'rob', role: 'write' }));
		render(Layout, { children });
		await screen.findByText('rob');
		expect(auth.isAuthenticated()).toBe(true);
		expect(goto).not.toHaveBeenCalled();
	});

	it('logs out and redirects when the stored token is rejected', async () => {
		localStorage.setItem('mm_token', 'expired');
		vi.mocked(getMe).mockRejectedValue(new ApiError(401, 'Unauthorized'));
		render(Layout, { children });
		await waitFor(() => expect(goto).toHaveBeenCalledWith('/login'));
		expect(auth.isAuthenticated()).toBe(false);
		expect(localStorage.getItem('mm_token')).toBeNull();
	});

	it('keeps the session when the profile request never reaches the server', async () => {
		localStorage.setItem('mm_token', 'saved');
		vi.mocked(getMe).mockRejectedValue(new TypeError('Failed to fetch'));
		render(Layout, { children });
		await waitFor(() => expect(getMe).toHaveBeenCalled());
		expect(auth.getToken()).toBe('saved');
		expect(goto).not.toHaveBeenCalled();
	});

	it('shows the Users nav link to admins only', async () => {
		loginAs('admin');
		const { unmount } = render(Layout, { children });
		expect(await screen.findByRole('link', { name: /Users/ })).toBeInTheDocument();
		unmount();

		auth.logout();
		loginAs('write');
		render(Layout, { children });
		await screen.findByRole('link', { name: /Movies/ });
		expect(screen.queryByRole('link', { name: /Users/ })).not.toBeInTheDocument();
	});
});

describe('mobile navigation', () => {
	it('opens, focuses, closes on Escape and restores focus', async () => {
		const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
			matches: true, media: query, onchange: null,
			addEventListener: () => {}, removeEventListener: () => {},
			addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false
		}));
		try {
			loginAs('admin');
			render(Layout, { children });
			const toggle = screen.getByRole('button', { name: 'Open navigation' });
			expect(toggle).toHaveAttribute('aria-expanded', 'false');
			await fireEvent.click(toggle);
			expect(toggle).toHaveAttribute('aria-expanded', 'true');
			const close = screen.getByRole('button', { name: 'Close navigation' });
			await waitFor(() => expect(close).toHaveFocus());
			await fireEvent.keyDown(close, { key: 'Escape' });
			expect(toggle).toHaveAttribute('aria-expanded', 'false');
			await waitFor(() => expect(toggle).toHaveFocus());
		} finally {
			match.mockRestore();
		}
	});
});
