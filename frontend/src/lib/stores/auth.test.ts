import { describe, it, expect } from 'vitest';
import { get } from 'svelte/store';
import { auth, canWrite } from './auth';

describe('auth store', () => {
	it('starts unauthenticated', () => {
		expect(auth.isAuthenticated()).toBe(false);
		expect(auth.getToken()).toBeNull();
	});

	it('login stores the token in memory and localStorage', () => {
		auth.login('abc', { username: 'rob', role: 'admin' });
		expect(auth.isAuthenticated()).toBe(true);
		expect(auth.getToken()).toBe('abc');
		expect(localStorage.getItem('mm_token')).toBe('abc');
	});

	it('init restores a saved token without a user', () => {
		localStorage.setItem('mm_token', 'saved');
		auth.init();
		expect(auth.getToken()).toBe('saved');
		expect(get(auth).user).toBeNull();
	});

	it('logout clears token, user and localStorage', () => {
		auth.login('abc', { username: 'rob', role: 'write' });
		auth.logout();
		expect(auth.isAuthenticated()).toBe(false);
		expect(get(auth).user).toBeNull();
		expect(localStorage.getItem('mm_token')).toBeNull();
	});

	describe('canWrite', () => {
		it('is false while the profile is still loading', () => {
			localStorage.setItem('mm_token', 'saved');
			auth.init();
			expect(get(canWrite)).toBe(false);
		});

		it.each([
			['read', false],
			['write', true],
			['admin', true]
		] as const)('role %s -> %s', (role, expected) => {
			auth.login('t', { username: 'u', role });
			expect(get(canWrite)).toBe(expected);
		});

		it('updates when the user is set after init', () => {
			localStorage.setItem('mm_token', 'saved');
			auth.init();
			auth.setUser({ username: 'u', role: 'write' });
			expect(get(canWrite)).toBe(true);
		});
	});
});
