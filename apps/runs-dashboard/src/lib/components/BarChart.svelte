<script lang="ts">
	import { Chart } from '@human-kit/ui/chart';
	import { scaleBand } from '@human-kit/ui/chart/scales/band';
	import type { Bar } from '#lib/types.js';

	interface ChartRow extends Bar {
		id: string;
	}

	let {
		data,
		height = 220,
		fmt = (v: number): string => String(v),
	}: {
		data: Bar[];
		height?: number;
		fmt?: (v: number) => string;
	} = $props();

	const uid = $props.id();

	// The chart's band scale needs one category per row, while a month chart
	// leaves most tick labels empty to avoid overlap. A synthetic row id keeps
	// every bar distinct; xFormat maps it back to the visible tick label.
	const rows = $derived<ChartRow[]>(data.map((d, i) => ({ ...d, id: String(i) })));
	const hasRuns = $derived(data.some((d) => d.value > 0));

	const xFormat = (value: string | number | Date): string => {
		const row = rows[Number(value)];
		return row?.label ?? '';
	};
	const yFormat = (value: string | number | Date): string => fmt(Number(value));
</script>

<div class="chart">
	<Chart.Root
		id="{uid}-chart"
		data={rows}
		x="id"
		y="value"
		key="id"
		xScale={{ type: scaleBand, padding: 0.18 }}
		yScale={{ zero: true, nice: true }}
		{height}
		{xFormat}
		{yFormat}
		class="chart-root"
	>
		<Chart.Title class="sr-only">Distance chart</Chart.Title>
		<Chart.Plot>
			<Chart.Grid />
			<Chart.Axis position="left" />
			<Chart.Axis position="bottom" />
			<Chart.Bar radius={2} />
		</Chart.Plot>
		<Chart.Tooltip>
			{#snippet children({ point, yText })}
				{(point.datum as ChartRow).title ?? `${(point.datum as ChartRow).label} · ${yText}`}
			{/snippet}
		</Chart.Tooltip>
		<Chart.DataTable />
	</Chart.Root>
	{#if !hasRuns}
		<p class="empty-state">No runs in this period</p>
	{/if}
</div>

<style>
	.chart {
		position: relative;
	}

	:global(.chart-root) {
		margin: 0;
		width: 100%;
	}

	.chart :global([data-plot]) {
		display: block;
		width: 100%;
		height: auto;
		overflow: visible;
	}

	.chart :global([data-grid]) {
		color: var(--border);
	}

	.chart :global([data-axis]) {
		color: var(--fg-faint);
		font-size: var(--fs-xs);
	}

	.chart :global([data-axis-line]) {
		stroke: var(--border-strong);
	}

	.chart :global([data-mark]) {
		color: var(--accent-dim);
	}

	.chart :global([data-bar]) {
		opacity: 0.75;
		transition:
			opacity var(--t-fast),
			fill var(--t-fast);
	}

	.chart :global([data-bar][data-focused]),
	.chart :global([data-bar][data-selected]) {
		opacity: 1;
		color: var(--accent);
	}

	.chart :global([data-bar][data-focus-visible]) {
		stroke: var(--accent);
		stroke-width: 1.5;
		outline: none;
	}

	.chart :global([data-tooltip]) {
		padding: var(--sp-1) var(--sp-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface-solid);
		box-shadow: var(--shadow-pop);
		font-size: var(--fs-xs);
		color: var(--fg-muted);
		white-space: nowrap;
		pointer-events: none;
	}

	.chart :global([data-tooltip][data-entering]) {
		animation: tooltip-in 120ms ease-out;
	}

	.chart :global([data-tooltip][data-exiting]) {
		animation: tooltip-out 80ms ease-in;
	}

	@keyframes tooltip-in {
		from {
			opacity: 0;
		}
	}

	@keyframes tooltip-out {
		to {
			opacity: 0;
		}
	}

	.empty-state {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: var(--fs-sm);
		color: var(--fg-muted);
		pointer-events: none;
	}
</style>
