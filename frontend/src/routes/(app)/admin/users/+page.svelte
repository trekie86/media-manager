<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { auth } from '$lib/stores/auth';
	import { toast } from '$lib/stores/toast';
	import { ApiError } from '$lib/api/client';
	import type { UserResponse, UserRole } from '$lib/api/auth';
	import { approveUser, deleteUser, listUsers, rejectUser, setUserRole } from '$lib/api/users';

	let users = $state<UserResponse[]>([]);
	let loading = $state(true);
	let busyId = $state<string | null>(null);

	const roles: UserRole[] = ['read', 'write', 'admin'];

	const pending = $derived(users.filter((u) => !u.is_approved && !u.is_rejected));
	const rejected = $derived(users.filter((u) => u.is_rejected));
	const active = $derived(users.filter((u) => u.is_approved && !u.is_rejected));

	onMount(async () => {
		try {
			users = await listUsers();
		} catch (err) {
			if (err instanceof ApiError && err.status === 403) {
				goto('/movies');
				return;
			}
			toast.error(err instanceof ApiError ? err.message : 'Failed to load users');
		} finally {
			loading = false;
		}
	});

	function replace(updated: UserResponse) {
		users = users.map((u) => (u.id === updated.id ? updated : u));
	}

	async function run(user: UserResponse, action: () => Promise<void>, success: string) {
		busyId = user.id;
		try {
			await action();
			toast.success(success);
		} catch (err) {
			toast.error(err instanceof ApiError ? err.message : 'Request failed');
		} finally {
			busyId = null;
		}
	}

	const approve = (u: UserResponse) =>
		run(u, async () => replace(await approveUser(u.id)), `Approved ${u.username}`);

	const reject = (u: UserResponse) =>
		run(u, async () => replace(await rejectUser(u.id)), `Rejected ${u.username}`);

	const changeRole = (u: UserResponse, role: UserRole) =>
		run(u, async () => replace(await setUserRole(u.id, role)), `${u.username} is now ${role}`);

	async function remove(u: UserResponse) {
		if (!confirm(`Permanently delete ${u.username}? This cannot be undone.`)) return;
		await run(
			u,
			async () => {
				await deleteUser(u.id);
				users = users.filter((x) => x.id !== u.id);
			},
			`Deleted ${u.username}`
		);
	}

	const isSelf = (u: UserResponse) => u.username === $auth.user?.username;

	const btn = 'px-3 py-1 rounded-lg text-sm font-medium disabled:opacity-50 transition-colors';
</script>

<div class="p-6 max-w-5xl mx-auto space-y-8">
	<h2 class="text-2xl font-bold text-surface-900 dark:text-surface-50">Users</h2>

	{#if loading}
		<p class="text-surface-500">Loading…</p>
	{:else}
		<section>
			<h3 class="text-lg font-semibold mb-3 text-surface-800 dark:text-surface-100">
				Waiting for approval ({pending.length})
			</h3>
			{#if pending.length === 0}
				<p class="text-sm text-surface-500">No pending requests.</p>
			{:else}
				<ul class="divide-y divide-surface-200 dark:divide-surface-700 rounded-xl bg-white dark:bg-surface-800 shadow">
					{#each pending as u (u.id)}
						<li class="flex items-center gap-3 px-4 py-3">
							<div class="flex-1 min-w-0">
								<div class="font-medium truncate">{u.username}</div>
								<div class="text-sm text-surface-500 truncate">{u.email ?? 'no email'}</div>
							</div>
							<button
								class="{btn} bg-primary-500 hover:bg-primary-600 text-white"
								disabled={busyId === u.id}
								onclick={() => approve(u)}>Approve</button
							>
							<button
								class="{btn} bg-surface-200 dark:bg-surface-700 hover:bg-surface-300 dark:hover:bg-surface-600"
								disabled={busyId === u.id}
								onclick={() => reject(u)}>Reject</button
							>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section>
			<h3 class="text-lg font-semibold mb-3 text-surface-800 dark:text-surface-100">
				Active users ({active.length})
			</h3>
			<ul class="divide-y divide-surface-200 dark:divide-surface-700 rounded-xl bg-white dark:bg-surface-800 shadow">
				{#each active as u (u.id)}
					<li class="flex items-center gap-3 px-4 py-3">
						<div class="flex-1 min-w-0">
							<div class="font-medium truncate">
								{u.username}
								{#if isSelf(u)}<span class="text-xs text-surface-500">(you)</span>{/if}
							</div>
							<div class="text-sm text-surface-500 truncate">{u.email ?? 'no email'}</div>
						</div>
						<select
							class="px-2 py-1 rounded-lg border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-700 text-sm"
							value={u.role}
							disabled={isSelf(u) || busyId === u.id}
							aria-label="Role for {u.username}"
							onchange={(e) => changeRole(u, e.currentTarget.value as UserRole)}
						>
							{#each roles as r}
								<option value={r}>{r}</option>
							{/each}
						</select>
						<button
							class="{btn} bg-surface-200 dark:bg-surface-700 hover:bg-surface-300 dark:hover:bg-surface-600"
							disabled={isSelf(u) || busyId === u.id}
							onclick={() => reject(u)}>Reject</button
						>
						<button
							class="{btn} text-error-600 dark:text-error-400 hover:bg-surface-100 dark:hover:bg-surface-700"
							disabled={isSelf(u) || busyId === u.id}
							onclick={() => remove(u)}>Delete</button
						>
					</li>
				{/each}
			</ul>
		</section>

		<section>
			<h3 class="text-lg font-semibold mb-1 text-surface-800 dark:text-surface-100">
				Rejected ({rejected.length})
			</h3>
			<p class="text-sm text-surface-500 mb-3">
				Rejected usernames and emails are refused on any new registration. Delete a record to clear it.
			</p>
			{#if rejected.length > 0}
				<ul class="divide-y divide-surface-200 dark:divide-surface-700 rounded-xl bg-white dark:bg-surface-800 shadow">
					{#each rejected as u (u.id)}
						<li class="flex items-center gap-3 px-4 py-3">
							<div class="flex-1 min-w-0">
								<div class="font-medium truncate">{u.username}</div>
								<div class="text-sm text-surface-500 truncate">{u.email ?? 'no email'}</div>
							</div>
							<button
								class="{btn} bg-primary-500 hover:bg-primary-600 text-white"
								disabled={busyId === u.id}
								onclick={() => approve(u)}>Approve</button
							>
							<button
								class="{btn} text-error-600 dark:text-error-400 hover:bg-surface-100 dark:hover:bg-surface-700"
								disabled={busyId === u.id}
								onclick={() => remove(u)}>Delete</button
							>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</div>
