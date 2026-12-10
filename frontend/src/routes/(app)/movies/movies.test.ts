import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import { loginAs } from '../../../test/helpers';
import Page from './+page.svelte';

vi.mock('$lib/api/movies', async (orig) => ({
	...(await orig<typeof import('$lib/api/movies')>()),
	listMovies: vi.fn().mockResolvedValue([
		{
			id: 'm1',
			title: 'The Matrix',
			year: 1999,
			format: 'DVD',
			storage_id: 's1',
			tmdb_id: 603
		}
	]),
	searchMovies: vi.fn().mockResolvedValue([])
}));
vi.mock('$lib/api/storage', async (orig) => ({
	...(await orig<typeof import('$lib/api/storage')>()),
	listStorage: vi.fn().mockResolvedValue([])
}));
vi.mock('$lib/api/genres', () => ({ listGenres: vi.fn().mockResolvedValue([]) }));

describe('movies page controls by role', () => {
	it('shows add/edit/delete/enrich controls to writers', async () => {
		loginAs('write');
		render(Page);
		await screen.findByText('The Matrix');
		expect(screen.getByRole('button', { name: /Add Movie/ })).toBeInTheDocument();
		expect(screen.getByTitle('Edit')).toBeInTheDocument();
		expect(screen.getByTitle('Delete')).toBeInTheDocument();
		expect(screen.getByTitle('Fetch TMDB metadata')).toBeInTheDocument();
	});

	it('shows them to admins', async () => {
		loginAs('admin');
		render(Page);
		await screen.findByText('The Matrix');
		expect(screen.getByRole('button', { name: /Add Movie/ })).toBeInTheDocument();
	});

	it('hides every write control from read-only users', async () => {
		loginAs('read');
		render(Page);
		await screen.findByText('The Matrix');
		expect(screen.queryByRole('button', { name: /Add Movie/ })).not.toBeInTheDocument();
		expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Delete')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Fetch TMDB metadata')).not.toBeInTheDocument();
	});

	it('hides write controls while the profile is still loading', async () => {
		render(Page);
		await screen.findByText('The Matrix');
		expect(screen.queryByRole('button', { name: /Add Movie/ })).not.toBeInTheDocument();
		expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
	});
});
