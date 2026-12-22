<script lang="ts">
	import { onMount } from 'svelte';
	import '../app.css';
	import Toast from '$lib/components/Toast.svelte';

	let { children } = $props();

	// Tells mock-mode tests and scripts that the app is interactive
	onMount(() => {
		if (__API_MOCK__) document.body.dataset.ready = 'true';
	});
</script>

{@render children()}
<Toast />
