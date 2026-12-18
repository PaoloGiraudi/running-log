<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<div class="page">
	{@render children()}
</div>

<style>
	/* The standard page column. Pages that need the full viewport (the run
	   detail with its map pane) simply do not use this component. */
	.page {
		width: min(calc(100% - 2 * var(--gutter)), var(--content-max));
		margin-inline: auto;
		padding-block: clamp(1rem, 2.5vw, 1.5rem) var(--sp-7);
	}
</style>
