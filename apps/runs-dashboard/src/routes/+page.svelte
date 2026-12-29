<script lang="ts">
	import type { PageData } from './$types';
	import BarChart from '#lib/components/BarChart.svelte';
	import IconButton from '#lib/components/IconButton.svelte';
	import Page from '#lib/components/Page.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PbCards from '#lib/components/PbCards.svelte';
	import RunsTable from '#lib/components/RunsTable.svelte';
	import Segmented from '#lib/components/Segmented.svelte';
	import { MONTHS, minOffset, periodBreakdowns, tilesFor } from '#lib/periods.js';
	import { addDays, addMonths, localDate, mondayOf, todayLocal } from '#lib/tz.js';

	let { data }: { data: PageData } = $props();

	type Period = 'week' | 'month' | 'year' | 'all';
	let period = $state<Period>('week');
	// Each navigable period keeps its own offset so switching modes preserves
	// your place. 0 = the current week/month/year; negative = past. The "all"
	// view is never navigable and always reads from offset 0.
	let offsets = $state<{ week: number; month: number; year: number }>({
		week: 0,
		month: 0,
		year: 0,
	});

	const opts = [
		{ value: 'week', label: 'Week' },
		{ value: 'month', label: 'Month' },
		{ value: 'year', label: 'Year' },
		{ value: 'all', label: 'All' },
	];

	const today = $derived(todayLocal(data.tz));
	const firstRunDate = $derived(
		data.runs.length ? localDate(data.runs[0].started_at, data.tz) : today,
	);

	function minOff(p: 'week' | 'month' | 'year'): number {
		return minOffset(p, firstRunDate, today);
	}

	const activeOffset = $derived(period === 'all' ? 0 : offsets[period]);
	const canPrev = $derived(period !== 'all' && activeOffset > minOff(period));
	const canNext = $derived(period !== 'all' && activeOffset < 0);

	function shift(delta: number) {
		if (period === 'all') return;
		const lo = minOff(period);
		offsets[period] = Math.min(0, Math.max(lo, offsets[period] + delta));
	}

	const tiles = $derived(tilesFor(data.runs, data.tz, offsets));
	const breakdown = $derived(periodBreakdowns(data.runs, data.tz, offsets));
	const activeTile = $derived(tiles[period]);
	const activeChart = $derived(breakdown[period]);
	const paceValue = $derived(activeTile.pace.replace('/km', ''));

	const thisMonday = $derived(mondayOf(today));

	function fmtWeekRange(mondayStr: string): string {
		const a = new Date(Date.parse(`${mondayStr}T00:00:00Z`));
		const b = new Date(a.getTime() + 6 * 86400000);
		const sameMonth = a.getUTCMonth() === b.getUTCMonth();
		return sameMonth
			? `${a.getUTCDate()}-${b.getUTCDate()} ${MONTHS[a.getUTCMonth()]} ${b.getUTCFullYear()}`
			: `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} - ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
	}

	const periodLabel = $derived.by(() => {
		if (period === 'all') return 'All time';
		const off = offsets[period];
		if (period === 'week') {
			const range = fmtWeekRange(addDays(thisMonday, 7 * off));
			return off === 0 ? `This week · ${range}` : range;
		}
		if (period === 'month') {
			const ym = addMonths(today.slice(0, 7), off);
			const mi = +ym.slice(5, 7) - 1;
			const label = `${MONTHS[mi]} ${ym.slice(0, 4)}`;
			return off === 0 ? `This month · ${label}` : label;
		}
		const year = String(+today.slice(0, 4) + off);
		return off === 0 ? `This year · ${year}` : year;
	});
</script>

<Page>
	<PageHeader title="Overview" />

	<div class="toolbar">
		<Segmented options={opts} bind:value={period} label="Period" />

		<div class="period-nav">
			<span class="period-label">{periodLabel}</span>
			{#if period !== 'all'}
				<IconButton label="Previous {period}" disabled={!canPrev} onclick={() => shift(-1)}>
					<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
						<path
							d="M10 3 5 8l5 5"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</IconButton>
				<IconButton label="Next {period}" disabled={!canNext} onclick={() => shift(1)}>
					<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
						<path
							d="M6 3l5 5-5 5"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</IconButton>
			{/if}
		</div>
	</div>

	<section class="summary panel">
		<dl class="metrics">
			<div class="metric">
				<dt>Distance</dt>
				<dd>{activeTile.km}<span class="metric-unit">km</span></dd>
			</div>
			<div class="metric">
				<dt>Runs</dt>
				<dd>{activeTile.runs}</dd>
			</div>
			<div class="metric">
				<dt>Time</dt>
				<dd>{activeTile.time}</dd>
			</div>
			<div class="metric">
				<dt>Avg pace</dt>
				<dd>{paceValue}<span class="metric-unit">/km</span></dd>
			</div>
		</dl>

		{#key period + ':' + activeOffset}
			<BarChart data={activeChart} height={220} fmt={(v) => `${v} km`} />
		{/key}
	</section>

	<section class="section">
		<h2 class="section-title">Recent runs</h2>
		<RunsTable runs={data.recent} variant="compact" />
	</section>

	<section class="section">
		<h2 class="section-title">Personal bests</h2>
		<PbCards pbs={data.pbs} />
	</section>
</Page>

<style>
	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--sp-3);
		margin-bottom: var(--sp-4);
	}

	.period-nav {
		display: flex;
		align-items: center;
		gap: var(--sp-1);
		margin-left: auto;
	}

	.period-label {
		margin-right: var(--sp-2);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
		white-space: nowrap;
	}

	.summary {
		padding: var(--sp-4) var(--sp-5) var(--sp-5);
	}

	.metrics {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--sp-4);
		margin: 0 0 var(--sp-4);
		padding-bottom: var(--sp-4);
		border-bottom: var(--border-w) solid var(--border);
	}

	.metrics > .metric + .metric {
		padding-left: var(--sp-4);
		border-left: var(--border-w) solid var(--border);
	}

	@media (max-width: 640px) {
		.period-nav {
			width: 100%;
			margin-left: 0;
		}

		.period-label {
			margin-right: auto;
		}

		.metrics {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--sp-3) var(--sp-4);
		}

		.metrics > .metric + .metric {
			padding-left: 0;
			border-left: 0;
		}
	}
</style>
