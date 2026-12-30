<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, tick } from 'svelte';
	import { auth } from '$lib/stores/auth';
	import { logout } from '$lib/api/auth';
	import { getMe } from '$lib/api/auth';
	import { ApiError } from '$lib/api/client';

	let { children } = $props();
	let searchQuery = $state('');
	let userMenuOpen = $state(false);
	let isMobile = $state(false);
	let navigationOpen = $state(false);
	let menuButton: HTMLButtonElement;
	let closeButton: HTMLButtonElement;
	let sidebar: HTMLElement;

	onMount(() => {
		// Match Tailwind's lg breakpoint so the docked and drawer modes agree.
		const query = window.matchMedia('(width < 64rem)');
		function update() {
			isMobile = query.matches;
			navigationOpen = false;
			userMenuOpen = false;
		}
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});

	async function openNavigation() {
		navigationOpen = true;
		await tick();
		closeButton?.focus();
	}

	async function closeNavigation() {
		if (!navigationOpen) return;
		navigationOpen = false;
		userMenuOpen = false;
		await tick();
		menuButton?.focus();
	}

	function handleNavigationKeys(event: KeyboardEvent) {
		if (!isMobile || !navigationOpen) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			void closeNavigation();
		} else if (event.key === 'Tab') {
			const controls = [...sidebar.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
			const first = controls[0];
			const last = controls.at(-1);
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last?.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first?.focus();
			}
		}
	}

	// Restore the token now, not in onMount: pages mount (and call the API) before
	// this layout does. Safe without a window check, as (app) routes don't SSR.
	auth.init();

	onMount(async () => {
		if (!auth.isAuthenticated()) {
			goto('/login');
			return;
		}
		// Load user profile if not already loaded
		if (!$auth.user?.role) {
			try {
				const user = await getMe();
				auth.setUser({ username: user.username, role: user.role });
			} catch (err) {
				// Only the server can end a session. A reload or a dropped network
				// aborts the request, and must not sign the user out.
				if (err instanceof ApiError) {
					auth.logout();
					goto('/login');
				}
			}
		}
	});

	async function handleLogout() {
		try {
			await logout();
		} catch {
			// Ignore logout errors - clear client state regardless
		}
		auth.logout();
		void closeNavigation();
		goto('/login');
	}

	function handleSearch(e: Event) {
		e.preventDefault();
		if (searchQuery.trim()) {
			goto(`/movies?q=${encodeURIComponent(searchQuery.trim())}`);
		}
	}

	const baseNavItems = [
		{ href: '/movies', label: 'Movies', icon: '🎬' },
		{ href: '/storage', label: 'Storage', icon: '📦' }
	];
	const navItems = $derived(
		$auth.user?.role === 'admin'
			? [...baseNavItems, { href: '/admin/users', label: 'Users', icon: '👥' }]
			: baseNavItems
	);
</script>

<svelte:window onkeydown={handleNavigationKeys} />
<div class="flex h-dvh bg-surface-50 dark:bg-surface-950 overflow-hidden">
	{#if isMobile && navigationOpen}
		<button
			type="button"
			aria-label="Dismiss navigation"
			tabindex="-1"
			class="fixed inset-0 bg-black/50 z-40 lg:hidden"
			onclick={closeNavigation}
		></button>
	{/if}
	<!-- Sidebar -->
	<aside
		id="app-navigation"
		bind:this={sidebar}
		role={isMobile ? 'dialog' : undefined}
		aria-label={isMobile ? 'Navigation' : undefined}
		aria-modal={isMobile && navigationOpen ? true : undefined}
		inert={isMobile && !navigationOpen}
		aria-hidden={isMobile && !navigationOpen ? true : undefined}
		class="w-60 max-w-full flex-shrink-0 bg-surface-100 dark:bg-surface-900 border-r border-surface-200 dark:border-surface-700 flex flex-col
			fixed inset-y-0 left-0 z-50 transition-transform motion-reduce:transition-none
			{navigationOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'} lg:static lg:translate-none lg:pointer-events-auto lg:z-auto lg:transition-none"
	>
		<!-- Logo -->
		<div class="px-5 py-5 border-b border-surface-200 dark:border-surface-700 flex items-center justify-between gap-2">
			<h1 class="text-lg font-bold text-surface-900 dark:text-surface-50">
				🎬 Media Manager
			</h1>
			<button
				type="button"
				bind:this={closeButton}
				aria-label="Close navigation"
				onclick={closeNavigation}
				class="lg:hidden min-w-11 min-h-11 rounded-lg text-lg hover:bg-surface-200 dark:hover:bg-surface-800"
			>✕</button>
		</div>

		<!-- Navigation -->
		<nav class="flex-1 overflow-y-auto px-3 py-4 space-y-1">
			{#each navItems as item}
				<a
					href={item.href}
					onclick={closeNavigation}
					class="flex items-center gap-3 px-3 py-2.5 min-h-11 lg:min-h-0 rounded-lg text-sm font-medium transition-colors
						{page.url.pathname.startsWith(item.href)
							? 'bg-primary-500 text-white'
							: 'text-surface-700 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-800'}"
				>
					<span class="text-base">{item.icon}</span>
					{item.label}
				</a>
			{/each}
		</nav>

		<!-- User section -->
		<div class="px-3 py-4 border-t border-surface-200 dark:border-surface-700">
			<div class="relative">
				<button
					onclick={() => (userMenuOpen = !userMenuOpen)}
					class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-800 transition-colors"
				>
					<div class="w-8 h-8 rounded-full bg-primary-500 flex items-center justify-center text-white font-medium text-sm flex-shrink-0">
						{$auth.user?.username?.[0]?.toUpperCase() ?? '?'}
					</div>
					<span class="truncate">{$auth.user?.username ?? 'Loading…'}</span>
					<span class="ml-auto text-xs">▾</span>
				</button>

				{#if userMenuOpen}
					<div class="absolute bottom-full left-0 right-0 mb-1 bg-white dark:bg-surface-800 rounded-lg shadow-lg border border-surface-200 dark:border-surface-700 py-1 z-50">
						<button
							onclick={handleLogout}
							class="w-full text-left px-4 py-2 text-sm text-error-600 dark:text-error-400 hover:bg-surface-100 dark:hover:bg-surface-700 transition-colors"
						>
							Sign Out
						</button>
					</div>
				{/if}
			</div>
		</div>
	</aside>

	<!-- Main content -->
	<div class="flex-1 min-w-0 flex flex-col overflow-hidden" inert={isMobile && navigationOpen}>
		<!-- Top bar -->
		<header class="flex-shrink-0 h-14 bg-white dark:bg-surface-900 border-b border-surface-200 dark:border-surface-700 flex items-center px-3 gap-2 lg:px-5 lg:gap-4">
			<button
				type="button"
				bind:this={menuButton}
				aria-label="Open navigation"
				aria-controls="app-navigation"
				aria-expanded={navigationOpen}
				onclick={openNavigation}
				class="lg:hidden shrink-0 min-w-11 min-h-11 rounded-lg text-lg hover:bg-surface-100 dark:hover:bg-surface-800"
			>☰</button>
			<form onsubmit={handleSearch} class="flex-1 min-w-0 max-w-md">
				<div class="relative">
					<span class="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400">🔍</span>
					<input
						type="search"
						bind:value={searchQuery}
						placeholder="Search movies…"
						class="w-full pl-9 pr-4 py-1.5 text-sm rounded-lg border border-surface-200 dark:border-surface-600 bg-surface-50 dark:bg-surface-800 text-surface-900 dark:text-surface-50 focus:outline-none focus:ring-2 focus:ring-primary-500"
					/>
				</div>
			</form>
		</header>

		<!-- Page content -->
		<main class="flex-1 overflow-auto">
			{@render children()}
		</main>
	</div>
</div>

<!-- Click outside to close user menu -->
{#if userMenuOpen && !navigationOpen}
	<button type="button" aria-label="Dismiss account menu" tabindex="-1" class="fixed inset-0 z-40" onclick={() => (userMenuOpen = false)}></button>
{/if}
