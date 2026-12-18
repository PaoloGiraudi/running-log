<script lang="ts">
	import RouteMap from './RouteMap.svelte';

	interface Point {
		lat: number;
		lon: number;
	}

	let { points, runId }: { points: Point[] | null; runId: number } = $props();
</script>

<aside class="map" class:empty={!points}>
	{#if points}
		{#key runId}
			<RouteMap {points} />
		{/key}
	{:else}
		<div class="empty-state">
			<span class="empty-route" aria-hidden="true"></span>
			<p>no gps trace for this run</p>
			<span class="empty-hint">the session has no stored route</span>
		</div>
	{/if}
</aside>

<style>
	/* The map is a flush pane: no border, no shadow. */
	.map {
		position: sticky;
		top: var(--topbar-h);
		height: calc(100svh - var(--topbar-h));
		min-height: 28rem;
	}

	.map.empty {
		background:
			radial-gradient(80% 80% at 20% 10%, var(--accent-wash) 0%, transparent 60%),
			radial-gradient(70% 70% at 90% 100%, var(--tag-bg) 0%, transparent 60%),
			var(--surface);
	}

	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--sp-2);
		height: 100%;
		padding: var(--sp-6);
		text-align: center;
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	.empty-route {
		width: 5.5rem;
		height: 5.5rem;
		margin-bottom: var(--sp-2);
		border: 2px dashed var(--accent-dim);
		border-radius: 50%;
		opacity: 0.7;
	}

	.empty-hint {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	@media (max-width: 900px) {
		.map {
			position: relative;
			top: auto;
			height: var(--map-peek);
			min-height: var(--map-peek-min);
		}

		.map:not(.empty) {
			position: fixed;
			inset: auto 0 0;
			z-index: 1;
		}
	}
</style>
