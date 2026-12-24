import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { loginAs } from '../../../test/helpers';
import Page from './+page.svelte';

vi.mock('$lib/api/storage', async (orig) => ({
	...(await orig<typeof import('$lib/api/storage')>()),
	listStorage: vi.fn().mockResolvedValue([
		{
			id: 's1',
			name: 'Garage Shelf',
			description: 'Old tapes',
			type: 'shelf',
			parent_id: null,
			path: []
		}
	]),
	previewCloneNames: vi.fn().mockImplementation(async (_id, opts = {}) => {
		const names = opts.name ? [opts.name] : ['Garage Shelf copy'];
		if (opts.copies > 1) names.push('Garage Shelf copy 2');
		return { names, conflicts: [] };
	}),
	updateStorage: vi.fn().mockResolvedValue({}),
	cloneStorage: vi.fn().mockResolvedValue([
		{ id: 's2', name: 'Garage Shelf copy', type: 'shelf', parent_id: null, path: [] }
	])
}));
import { cloneStorage, updateStorage } from '$lib/api/storage';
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
		expect(screen.getByRole('button', { name: 'Clone' })).toBeInTheDocument();
		expect(screen.getByTitle('Clone')).toBeInTheDocument();
	});

	it('clones with the suggested name and does not copy metadata by default', async () => {
		loginAs('write');
		await renderWithSelection();
		await userEvent.click(screen.getByRole('button', { name: 'Clone' }));
		const name = (await screen.findByLabelText(/New name/)) as HTMLInputElement;
		await waitFor(() => expect(name.value).toBe('Garage Shelf copy'));
		expect(await screen.findByTestId('clone-preview')).toHaveTextContent(
			'Will create: Garage Shelf copy'
		);
		await userEvent.click(
			name.closest('form')!.querySelector('button[type=submit]') as HTMLButtonElement
		);
		await waitFor(() =>
			expect(cloneStorage).toHaveBeenCalledWith('s1', {
				name: 'Garage Shelf copy',
				copies: 1,
				copy_metadata: false
			})
		);
	});

	it('clears a description that is emptied in the edit form', async () => {
		loginAs('write');
		await renderWithSelection();
		await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
		await userEvent.clear(await screen.findByPlaceholderText('Optional description'));
		await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
		await waitFor(() =>
			expect(updateStorage).toHaveBeenCalledWith(
				's1',
				expect.objectContaining({ name: 'Garage Shelf', description: null })
			)
		);
	});

	it('hides every write control from read-only users', async () => {
		loginAs('read');
		await renderWithSelection();
		expect(screen.getAllByText('Garage Shelf').length).toBeGreaterThan(0);
		expect(screen.queryByRole('button', { name: '+ Add' })).not.toBeInTheDocument();
		expect(screen.queryByTitle('Add child')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Delete')).not.toBeInTheDocument();
		expect(screen.queryByTitle('Clone')).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Clone' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
	});
});
