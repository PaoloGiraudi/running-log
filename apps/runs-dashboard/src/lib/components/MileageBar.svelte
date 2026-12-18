<script lang="ts">
	import { Progress } from '@human-kit/ui/progress';
	import type { Snippet } from 'svelte';
	import { fmtDateShort } from '#lib/format.js';

	let {
		label,
		km,
		runs,
		targetKm = 700,
		retired = false,
		isDefault = false,
		lastUsed = 'never',
		purchasedOn = null,
		retiredOn = null,
		notes = null,
		actions
	}: {
		label: string;
		km: number;
		runs: number;
		targetKm?: number;
		retired?: boolean;
		isDefault?: boolean;
		lastUsed?: string;
		purchasedOn?: string | null;
		retiredOn?: string | null;
		notes?: string | null;
		actions?: Snippet;
	} = $props();

	const over = $derived(km >= targetKm);
	const usedLabel = $derived(lastUsed === 'never' ? null : fmtDateShort(lastUsed));
	const boughtLabel = $derived(purchasedOn ? fmtDateShort(purchasedOn) : null);
	const retiredLabel = $derived(retiredOn ? fmtDateShort(retiredOn) : null);
	const meta = $derived(
		[
			usedLabel ? `Last used ${usedLabel}` : null,
			retiredLabel ? `Retired ${retiredLabel}` : null,
			boughtLabel ? `Bought ${boughtLabel}` : null
		].filter((part): part is string => part != null)
	);
</script>

<article class="shoe card" class:retired class:over>
	<header class="head">
		<div class="head-main">
			<h3>{label}</h3>
			{#if isDefault}<span class="badge accent">Default</span>{/if}
			{#if retired}<span class="badge race">Retired</span>{/if}
		</div>
		{#if actions}<div class="head-actions">{@render actions()}</div>{/if}
	</header>

	<div class="mileage-row">
		<p class="mileage">
			<span class="km">{km.toFixed(0)}</span>
			<span class="unit">km</span>
			<span class="target">of {targetKm} km</span>
		</p>
		<span class="runs">{runs} {runs === 1 ? 'run' : 'runs'}</span>
	</div>

	<Progress.Root
		value={Math.min(km, targetKm)}
		max={targetKm}
		aria-label="{label} mileage"
		getValueText={() => `${km.toFixed(0)} of ${targetKm} km`}
		class="progress-root"
	>
		<Progress.Track class="track">
			<Progress.Indicator class="fill" />
		</Progress.Track>
	</Progress.Root>

	{#if meta.length}<p class="meta">{meta.join(' · ')}</p>{/if}
	{#if notes}<p class="notes">{notes}</p>{/if}
</article>

<style>
	.shoe {
		display: flex;
		flex-direction: column;
		gap: var(--sp-2);
		padding: var(--sp-4);
	}

	.shoe.retired {
		background: var(--surface-muted);
	}

	.head {
		display: flex;
		align-items: flex-start;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--sp-1) var(--sp-2);
	}

	.head-main {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--sp-1) var(--sp-2);
		min-width: 0;
	}

	.head-actions {
		display: flex;
		align-items: center;
		flex: none;
	}

	h3 {
		font-family: var(--font-display);
		font-size: 1rem;
		font-weight: var(--weight-medium);
		line-height: 1.3;
	}

	.mileage-row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-2);
	}

	.mileage {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 0 var(--sp-0);
	}

	.km {
		font-size: 2rem;
		font-weight: var(--weight-light);
		line-height: 1;
		letter-spacing: var(--tracking-tighter);
		font-variant-numeric: tabular-nums;
	}

	.unit {
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	.target {
		margin-left: var(--sp-0);
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.runs {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
		white-space: nowrap;
	}

	.shoe.retired .km {
		color: var(--fg-muted);
	}

	:global(.progress-root) {
		display: block;
	}

	:global(.track) {
		height: 4px;
		border-radius: var(--radius-pill);
		background: var(--track);
		overflow: hidden;
	}

	:global(.fill) {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--grad-accent);
	}

	.shoe.over :global(.fill) {
		opacity: 0.8;
		background: var(--err);
	}

	.meta {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.notes {
		font-size: var(--fs-xs);
		font-style: italic;
		color: var(--fg-muted);
	}
</style>
