/** MSW request handlers: HTTP in, MockBackend calls out. */
import { delay, http, HttpResponse, type HttpHandler } from 'msw';
import { BASE_URL } from '$lib/api/client';
import { HttpError, type Body } from './backend';
import { backend, loadSettings, persist } from './store';
import type { ApiArea, ErrorStatus } from './types';

const FORCED_DETAIL: Record<ErrorStatus, string> = {
	401: 'Could not validate credentials',
	403: 'Requires admin role',
	404: 'Not Found',
	422: 'Simulated validation error (mock)',
	500: 'Simulated 500 error (mock)'
};

interface Context {
	params: Record<string, string>;
	query: URLSearchParams;
	token: string | null;
	body: () => Promise<Body>;
}

type Method = 'get' | 'post' | 'put' | 'delete';
type Handler = (ctx: Context) => unknown;

function errorResponse(status: number, detail: unknown) {
	return HttpResponse.json({ detail } as Record<string, unknown>, { status });
}

/** `base` is where the app sends API calls: BASE_URL, or its own origin if that's empty. */
export function createHandlers(base = BASE_URL || globalThis.location?.origin): HttpHandler[] {
	const route = (method: Method, path: string, area: ApiArea, handle: Handler, status = 200) =>
		http[method](`${base}/api${path}`, async ({ request, params }) => {
			const settings = loadSettings();
			if (settings.latencyMs > 0) await delay(settings.latencyMs);
			if (settings.offline) return HttpResponse.error();
			const write = method !== 'get';
			if (
				settings.error &&
				(settings.errorArea === 'all' || settings.errorArea === area) &&
				(!settings.errorWritesOnly || write)
			) {
				const detail =
					settings.error === 422
						? [{ type: 'value_error', loc: ['body'], msg: FORCED_DETAIL[422] }]
						: FORCED_DETAIL[settings.error];
				return errorResponse(settings.error, detail);
			}
			try {
				const result = await handle({
					params: params as Record<string, string>,
					query: new URL(request.url).searchParams,
					token: request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
					body: () =>
						request.json().then(
							(b) => (b ?? {}) as Body,
							() => ({})
						)
				});
				if (write) persist();
				return status === 204
					? new HttpResponse(null, { status })
					: HttpResponse.json(result as Record<string, unknown>, { status });
			} catch (err) {
				if (err instanceof HttpError) return errorResponse(err.status, err.detail);
				console.error(err);
				return errorResponse(500, err instanceof Error ? err.message : 'Mock failure');
			}
		});

	/** Content routes: read role to view, write role to change. */
	const content = (
		method: Method,
		path: string,
		area: ApiArea,
		handle: Handler,
		status?: number
	) =>
		route(
			method,
			path,
			area,
			(ctx) => {
				backend.authorize(ctx.token, method === 'get' ? 'read' : 'write');
				return handle(ctx);
			},
			status
		);

	const admin = (ctx: Context) => backend.authorize(ctx.token, 'admin');
	const q = (ctx: Context) => Object.fromEntries(ctx.query);

	return [
		route('post', '/auth/register', 'auth', async (c) => backend.register(await c.body()), 201),
		route('post', '/auth/login', 'auth', async (c) => backend.login(await c.body())),
		route('post', '/auth/logout', 'auth', (c) => backend.logout(c.token)),
		route('get', '/auth/me', 'auth', (c) => backend.me(c.token)),
		route('post', '/auth/refresh', 'auth', (c) => backend.refresh(c.token)),

		route('get', '/users', 'users', (c) => {
			admin(c);
			return backend.listUsers(c.query.get('pending'));
		}),
		route('post', '/users/:id/approve', 'users', (c) => {
			admin(c);
			return backend.approveUser(c.params.id);
		}),
		route('post', '/users/:id/reject', 'users', (c) => backend.rejectUser(admin(c), c.params.id)),
		route('put', '/users/:id/role', 'users', async (c) =>
			backend.setRole(admin(c), c.params.id, await c.body())
		),
		route('delete', '/users/:id', 'users', (c) => backend.deleteUser(admin(c), c.params.id), 204),

		content('get', '/genres/', 'genres', () => backend.listGenres()),

		// fixed paths before /movies/:id
		content('get', '/movies/tmdb/search', 'movies', (c) =>
			backend.searchTmdb(c.query.get('q'), c.query.get('year'))
		),
		content('get', '/movies/tmdb/:tmdbId', 'movies', (c) => backend.getTmdbMovie(c.params.tmdbId)),
		content('get', '/movies/search', 'movies', (c) => backend.searchMovies(q(c))),
		content('get', '/movies/', 'movies', (c) => backend.listMovies(q(c))),
		content('post', '/movies/', 'movies', async (c) => backend.createMovie(await c.body()), 201),
		content('get', '/movies/:id', 'movies', (c) => backend.getMovie(c.params.id)),
		content('put', '/movies/:id', 'movies', async (c) =>
			backend.updateMovie(c.params.id, await c.body())
		),
		content('delete', '/movies/:id', 'movies', (c) => backend.deleteMovie(c.params.id), 204),
		content('post', '/movies/:id/enrich', 'movies', (c) => backend.enrichMovie(c.params.id)),

		content('get', '/storage', 'storage', (c) => backend.listStorage(q(c))),
		content('post', '/storage', 'storage', async (c) => backend.createStorage(await c.body()), 201),
		content('get', '/storage/:id/clone-names', 'storage', (c) =>
			backend.cloneNames(c.params.id, c.query.get('name'), c.query.get('copies'))
		),
		content(
			'post',
			'/storage/:id/clone',
			'storage',
			async (c) => backend.cloneStorage(c.params.id, await c.body()),
			201
		),
		content('get', '/storage/:id', 'storage', (c) => backend.getStorage(c.params.id)),
		content('put', '/storage/:id', 'storage', async (c) =>
			backend.updateStorage(c.params.id, await c.body())
		),
		content('delete', '/storage/:id', 'storage', (c) => backend.deleteStorage(c.params.id), 204),

		// Anything else under /api is a gap in the mock; don't let it reach a real server
		http.all(`${base}/api/*`, ({ request }) => {
			console.error(`Mock API has no handler for ${request.method} ${request.url}`);
			return errorResponse(404, 'Not Found');
		}),

		// Posters are loaded straight from TMDB; draw placeholders so this works offline
		http.get('https://image.tmdb.org/t/p/:size/:file', ({ request }) => {
			if (loadSettings().offline) return HttpResponse.error();
			return new HttpResponse(posterSvg(new URL(request.url).pathname.split('/').pop()!), {
				headers: { 'Content-Type': 'image/svg+xml' }
			});
		})
	];
}

function posterSvg(file: string): string {
	const title =
		backend.data.movies.find((m) => m.cover_image?.endsWith(`/${file}`))?.title ?? 'Mock poster';
	const hue = [...file].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
	const safe = title.slice(0, 22).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="hsl(${hue} 45% 35%)"/><text x="100" y="150" fill="#fff" font-family="sans-serif" font-size="14" text-anchor="middle">${safe}</text></svg>`;
}
