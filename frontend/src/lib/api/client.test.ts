import { describe, it, expect, vi, beforeEach } from 'vitest';
import { request, ApiError, formatDetail } from './client';
import { auth } from '$lib/stores/auth';

function mockFetch(status: number, body?: unknown) {
	const fn = vi.fn().mockResolvedValue(
		new Response(body === undefined ? null : JSON.stringify(body), { status })
	);
	vi.stubGlobal('fetch', fn);
	return fn;
}

beforeEach(() => {
	vi.unstubAllGlobals();
});

describe('request', () => {
	it('sends the bearer token from the auth store', async () => {
		auth.login('tok123', { username: 'u', role: 'read' });
		const fetchMock = mockFetch(200, { ok: true });
		await request('/api/x');
		const headers = fetchMock.mock.calls[0][1].headers;
		expect(headers['Authorization']).toBe('Bearer tok123');
	});

	it('sends no Authorization header when logged out', async () => {
		const fetchMock = mockFetch(200, {});
		await request('/api/x');
		expect(fetchMock.mock.calls[0][1].headers['Authorization']).toBeUndefined();
	});

	it('throws ApiError with status and detail on failure', async () => {
		mockFetch(403, { detail: 'Admin only' });
		await expect(request('/api/x')).rejects.toMatchObject({
			name: 'ApiError',
			status: 403,
			message: 'Admin only'
		});
		await expect(request('/api/x')).rejects.toBeInstanceOf(ApiError);
	});

	it('returns undefined for 204', async () => {
		mockFetch(204);
		await expect(request('/api/x')).resolves.toBeUndefined();
	});
});

describe('formatDetail', () => {
	it('passes strings through', () => {
		expect(formatDetail('nope')).toBe('nope');
	});

	it('formats validation issues with field labels', () => {
		const detail = [{ loc: ['body', 'password'], msg: 'Value error, too short' }];
		expect(formatDetail(detail)).toBe('Password: too short');
	});

	it('falls back for unknown shapes', () => {
		expect(formatDetail(undefined)).toBe('Request failed');
	});
});
