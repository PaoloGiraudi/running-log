<script lang="ts">
	import { capitalize, fmtDateShort } from '#lib/format.js';

	interface PbCard {
		id: number;
		label: string;
		time: string;
		achieved_on: string;
		run_id: number | null;
	}

	let { pbs }: { pbs: PbCard[] } = $props();
</script>

{#if pbs.length}
	<div class="pb-grid">
		{#each pbs as pb (pb.id)}
			<article class="pb-card card">
				<span class="distance">{capitalize(pb.label)}</span>
				<span class="pb-time">{pb.time}</span>
				<span class="date">
					{#if pb.run_id}
						<a href="/runs/{pb.run_id}">{fmtDateShort(pb.achieved_on)}</a>
					{:else}
						{fmtDateShort(pb.achieved_on)}
					{/if}
				</span>
			</article>
		{/each}
	</div>
{:else}
	<p class="empty">No personal bests yet</p>
{/if}

<style>
	.pb-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: var(--sp-3);
	}

	.pb-card {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
		padding: var(--sp-4) var(--sp-5);
	}

	.distance {
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	.pb-time {
		font-size: clamp(2rem, 3.5vw, 2.8rem);
		font-weight: var(--weight-light);
		line-height: 0.95;
		letter-spacing: var(--tracking-tighter);
		font-variant-numeric: tabular-nums;
	}

	.date {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.date a {
		color: inherit;
	}

	.date a:hover {
		color: var(--accent);
	}

</style>
