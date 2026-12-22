<!-- Tester controls, mounted on <body> in mock mode only. Plain scoped CSS, so
     no panel styles end up in the production stylesheet. -->
<script lang="ts">
	import { control } from './control';
	import { GENERATE_DEFAULTS, GENERATE_LIMITS } from './generate';
	import { PRESET_NAMES, type PresetName } from './presets';
	import type { ApiArea, Collection, ErrorStatus, TmdbMode } from './types';

	let { problem = '' }: { problem?: string } = $props();

	const OPEN_KEY = 'mm_mock_panel_open';
	let open = $state(sessionStorage.getItem(OPEN_KEY) === '1');
	let message = $state('');
	let settings = $state(control.settings());
	const users = control.export().users;
	const currentToken = localStorage.getItem('mm_token');

	let preset = $state<PresetName>('default');
	let gen = $state({ ...GENERATE_DEFAULTS });

	let collection = $state<Collection>('movies');
	let filter = $state('');
	let recordId = $state('');
	let recordText = $state('{}');

	const label = (r: object) => {
		const record = r as { id: string | number; title?: string; name?: string; username?: string };
		return `${record.title ?? record.name ?? record.username} (${String(record.id).slice(-4)})`;
	};

	// reread after every change, which `message` marks
	const matches = $derived.by(() => {
		void message;
		return (control.export()[collection] as object[])
			.filter((r) => label(r).toLowerCase().includes(filter.toLowerCase()))
			.slice(0, 100) as { id: string | number }[];
	});

	function toggle() {
		open = !open;
		sessionStorage.setItem(OPEN_KEY, open ? '1' : '0');
	}

	/** Run an action; reload so the app shows the new data or user. */
	function apply(action: () => unknown, reload = true) {
		try {
			action();
			message = 'Done';
			if (reload) location.reload();
		} catch (err) {
			message = err instanceof Error ? err.message : String(err);
		}
	}

	// takes effect on the next request, no reload needed
	function saveSettings() {
		settings = control.configure($state.snapshot(settings));
	}

	function selectRecord() {
		const found = matches.find((r) => String(r.id) === recordId);
		recordText = JSON.stringify(found ?? {}, null, 2);
	}

	function saveRecord() {
		apply(() => {
			const record = JSON.parse(recordText);
			if (recordId) control.update(collection, recordId, record);
			else control.add(collection, record);
		});
	}

	function download() {
		const url = URL.createObjectURL(
			new Blob([JSON.stringify(control.export(), null, 2)], { type: 'application/json' })
		);
		const link = document.createElement('a');
		link.href = url;
		link.download = 'media-manager-mock-data.json';
		link.click();
		URL.revokeObjectURL(url);
	}

	async function upload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		const text = await file.text();
		input.value = '';
		apply(() => control.import(JSON.parse(text)));
	}
</script>

<div class="mock" data-mock={control.sentinel}>
	<button
		class="badge"
		class:faulty={problem || settings.error || settings.offline || settings.tmdb !== 'ok'}
		onclick={toggle}
		aria-expanded={open}
		aria-label="Mock data controls"
	>
		MOCK DATA
	</button>

	{#if open}
		<section class="panel" aria-label="Mock data panel">
			<header>
				<strong>Mock mode: no backend, this data is fake</strong>
				<button onclick={toggle} aria-label="Close mock panel">✕</button>
			</header>
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			{#if message}<p role="status">{message}</p>{/if}

			<fieldset>
				<legend>Preset</legend>
				<label>Preset
					<select bind:value={preset}>
						{#each PRESET_NAMES as name}<option>{name}</option>{/each}
					</select>
				</label>
				<button onclick={() => apply(() => control.loadPreset(preset))}>Load preset</button>
				<button onclick={() => apply(() => control.reset())}>Reset to defaults</button>
			</fieldset>

			<fieldset>
				<legend>Generate (replaces the data)</legend>
				<label>Seed <input bind:value={gen.seed} /></label>
				<label>Movies <input type="number" min="0" max={GENERATE_LIMITS.movies} bind:value={gen.movies} /></label>
				<label>Locations <input type="number" min="0" max={GENERATE_LIMITS.locations} bind:value={gen.locations} /></label>
				<label>Depth <input type="number" min="1" max={GENERATE_LIMITS.depth} bind:value={gen.depth} /></label>
				<label>Users <input type="number" min="0" max={GENERATE_LIMITS.users} bind:value={gen.users} /></label>
				<label class="check"><input type="checkbox" bind:checked={gen.edgeCases} /> Edge cases</label>
				<button onclick={() => apply(() => control.generate($state.snapshot(gen)))}>Generate</button>
			</fieldset>

			<fieldset>
				<legend>User and role</legend>
				<div class="row">
					{#each ['admin', 'writer', 'reader', 'pending'] as role}
						<button onclick={() => apply(() => control.loginAs(role))}>{role}</button>
					{/each}
				</div>
				<label>User
					<select
						value={users.find((u) => currentToken?.endsWith(`.${u.username}`))?.username ?? ''}
						onchange={(e) => {
							const who = e.currentTarget.value;
							apply(() => (who ? control.loginAs(who) : control.logout()));
						}}
					>
						<option value="">(signed out)</option>
						{#each users as u}<option value={u.username}>{u.username} ({u.role})</option>{/each}
					</select>
				</label>
			</fieldset>

			<fieldset>
				<legend>Simulate</legend>
				<label>Latency (ms)
					<input type="number" min="0" step="100" bind:value={settings.latencyMs} onchange={saveSettings} />
				</label>
				<label>Error
					<select
						value={String(settings.error ?? '')}
						onchange={(e) => {
							settings.error = (Number(e.currentTarget.value) || null) as ErrorStatus | null;
							saveSettings();
						}}
					>
						<option value="">none</option>
						{#each [401, 403, 404, 422, 500] as status}<option value={String(status)}>{status}</option>{/each}
					</select>
				</label>
				<label>Error on
					<select bind:value={settings.errorArea} onchange={saveSettings}>
						{#each ['all', 'auth', 'users', 'movies', 'storage', 'genres'] satisfies (ApiArea | 'all')[] as area}
							<option>{area}</option>
						{/each}
					</select>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.errorWritesOnly} onchange={saveSettings} /> Writes only
				</label>
				<label>TMDB
					<select bind:value={settings.tmdb} onchange={saveSettings}>
						{#each ['ok', 'down', 'rate_limited', 'bad_key', 'no_key'] satisfies TmdbMode[] as mode}
							<option>{mode}</option>
						{/each}
					</select>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.offline} onchange={saveSettings} /> Network offline
				</label>
			</fieldset>

			<fieldset>
				<legend>Records</legend>
				<label>Collection
					<select bind:value={collection} onchange={() => { recordId = ''; recordText = '{}'; }}>
						{#each ['movies', 'storage', 'users', 'genres'] as name}<option>{name}</option>{/each}
					</select>
				</label>
				<label>Filter <input bind:value={filter} /></label>
				<label>Record
					<select bind:value={recordId} onchange={selectRecord}>
						<option value="">(new record)</option>
						{#each matches as r (r.id)}<option value={String(r.id)}>{label(r)}</option>{/each}
					</select>
				</label>
				<label>Record JSON <textarea rows="8" spellcheck="false" bind:value={recordText}></textarea></label>
				<button onclick={saveRecord}>{recordId ? 'Save record' : 'Add record'}</button>
				{#if recordId}
					<button onclick={() => apply(() => control.remove(collection, recordId))}>Delete record</button>
				{/if}
			</fieldset>

			<fieldset>
				<legend>Whole dataset</legend>
				<button onclick={download}>Export JSON</button>
				<label>Import JSON <input type="file" accept="application/json,.json" onchange={upload} /></label>
			</fieldset>
		</section>
	{/if}
</div>

<style>
	.mock {
		font: 13px/1.4 system-ui, sans-serif;
		color: #111;
	}
	button,
	input,
	select,
	textarea {
		font: inherit;
		color: #111;
		background: #fff;
		border: 1px solid #888;
		border-radius: 4px;
		padding: 3px 8px;
	}
	button {
		cursor: pointer;
		background: #eee;
	}
	.badge {
		position: fixed;
		top: 12px;
		right: 8px;
		z-index: 1000;
		background: #ffd400;
		border: 2px solid #111;
		border-radius: 999px;
		font-weight: 700;
		font-size: 11px;
	}
	@media (max-width: 600px) {
		/* stay above the search box */
		.badge {
			top: 0;
			right: 2px;
			padding: 0 6px;
			font-size: 10px;
		}
	}
	.badge.faulty {
		background: #ff6b6b;
	}
	.panel {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 1001;
		width: min(340px, 100vw);
		box-sizing: border-box;
		overflow-y: auto;
		background: #fffbe6;
		border-left: 3px solid #111;
		padding: 10px;
	}
	header {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	fieldset {
		border: 1px solid #bbb;
		border-radius: 6px;
		margin: 10px 0 0;
		padding: 8px;
		min-width: 0;
	}
	legend {
		font-weight: 700;
	}
	label {
		display: block;
		margin-bottom: 6px;
	}
	label input:not([type='checkbox']),
	label select,
	textarea {
		display: block;
		width: 100%;
		box-sizing: border-box;
	}
	textarea {
		font-family: monospace;
		font-size: 12px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-bottom: 6px;
	}
	.problem {
		color: #a00;
		font-weight: 700;
	}
</style>
