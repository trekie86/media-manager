import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { loginAs } from '../../../test/helpers';
import Page from './+page.svelte';

vi.mock('$lib/api/storage', async (orig) => ({
	...(await orig<typeof import('$lib/api/storage')>()),
	listStorage: vi.fn().mockResolvedValue([
		{ id: 's1', name: 'Garage Shelf', type: 'shelf', parent_id: null, path: [] }
	])
}));
vi.mock('$lib/api/movies', async (orig) => ({
	...(await orig<typeof import('$lib/api/movies')>()),
	listMovies: vi.fn().mockResolvedValue([])
}));

async function renderWithSelection() {
	render(Page);
	await userEvent.click(await screen.findByText('Garage Shelf'));
}

describe('storage page controls by role', () => {
	it('shows add controls and edit/delete to writers', async () => {
		loginAs('write');
		await renderWithSelection();
		expect(screen.getByRole('button', { name: '+ Add' })).toBeInTheDocument();
		expect(screen.getByTitle('Add child')).toBeInTheDocument();
		expect(screen.getAllByRole('button', { name: 'Edit' }).length).toBeGreaterThan(0);
		expect(screen.getAllByRole('button', { name: 'Delete' }).length).toBeGreaterThan(0);
	});

	it('hides every write control from read-only users', async () => {
		loginAs('read');
		await renderWithSelection();
		expect(screen.getAllByText('Garage Shelf').length).toBeGreaterThan(0);
		expect(screen.queryByRole('button', { name: '+ Add' })).not.toBeInTheDocument();
		expect(screen.queryByTitle('Add child')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Delete')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
	});
});
