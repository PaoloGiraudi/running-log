<script lang="ts">
	import { Progress } from '@human-kit/ui/progress';
	import { Table } from '@human-kit/ui/table';
	import type { ActionData, PageData } from './$types';
	import EditRunSheet from '#lib/components/EditRunSheet.svelte';
	import RunMap from '#lib/components/RunMap.svelte';
	import { fmtDateLabel } from '#lib/format.js';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const run = $derived(data.run);
	const dateLabel = $derived(fmtDateLabel(run.date));
	const paceValue = $derived(run.pace.replace('/km', ''));
	const hasElevation = $derived(data.splitTable?.gain != null);
	const hasSplits = $derived((data.splitTable?.rows.length ?? 0) > 0);
</script>

<div class="run" class:has-map={data.route}>
	<article class="run-content">
		<header class="run-head">
			<h1>{run.title}</h1>

			<div class="run-tools">
				<span class="run-id">Run #{run.id}</span>
				<EditRunSheet {run} edit={data.edit} error={form?.error} />
			</div>

			<span class="date">{dateLabel} · {run.time}</span>

			<p class="meta">
				{#if run.shoe !== '-'}
					<span>{run.shoe}</span>
				{/if}
				<span>{run.source.replace('_', ' ')}</span>
				{#if run.is_race || run.tags.length > 0}
					<span class="tags">
						{#if run.is_race}<span class="badge race">Race</span>{/if}
						{#each run.tags as tag (tag)}<span class="badge">{tag}</span>{/each}
					</span>
				{/if}
			</p>

			<p class="distance">
				<span class="distance-value">{run.distance_km}</span>
				<span class="distance-unit">km</span>
			</p>

			<dl class="metrics">
				<div class="metric">
					<dt>Time</dt>
					<dd>{run.duration}</dd>
				</div>
				<div class="metric">
					<dt>Avg pace</dt>
					<dd>{paceValue}<span class="metric-unit">/km</span></dd>
				</div>
				{#if data.elevation}
					<div class="metric">
						<dt>Ascent</dt>
						<dd class="elevation">
							<span>↑ {data.elevation.gain}</span>
							<span class="metric-note">↓ {data.elevation.loss}</span>
						</dd>
					</div>
				{/if}
			</dl>
		</header>

		{#if data.intervals}
			<section class="chapter">
				<div class="chapter-head">
					<h2>Intervals</h2>
					<span class="chapter-note">{data.intervals.count} reps · {data.intervals.work} work</span>
				</div>

				<dl class="figures">
					<div class="metric">
						<dt>Reps</dt>
						<dd>{data.intervals.count}</dd>
					</div>
					<div class="metric">
						<dt>Work</dt>
						<dd>{data.intervals.work}</dd>
					</div>
					<div class="metric">
						<dt>Rest</dt>
						<dd>{data.intervals.rest}</dd>
					</div>
					<div class="metric">
						<dt>Rep pace</dt>
						<dd>{data.intervals.pace.replace('/km', '')}</dd>
					</div>
				</dl>

				<div class="table-wrap">
					<Table.Root aria-label="Intervals" keyboardNavigation="row" class="phases data-table">
						<Table.Header>
							<Table.Row>
								<Table.Column id="phase" rowHeader textValue="Phase">
									<Table.ColumnHeaderCell>Phase</Table.ColumnHeaderCell>
								</Table.Column>
								<Table.Column id="time" textValue="Time">
									<Table.ColumnHeaderCell>Time</Table.ColumnHeaderCell>
								</Table.Column>
								<Table.Column id="dist" textValue="Dist">
									<Table.ColumnHeaderCell class="dist">Dist</Table.ColumnHeaderCell>
								</Table.Column>
								<Table.Column id="pace" textValue="Pace">
									<Table.ColumnHeaderCell>Pace</Table.ColumnHeaderCell>
								</Table.Column>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.intervals.rows as row, i (row.label + ':' + i)}
								<Table.Row
									id={`interval-${i}`}
									class={
										row.kind === 'rest'
											? 'rest'
											: row.kind === 'warmup' || row.kind === 'cooldown'
												? 'muted-phase'
												: undefined
									}
								>
									<Table.Cell class="phase-name">{row.label}</Table.Cell>
									<Table.Cell>{row.time}</Table.Cell>
									<Table.Cell class="dist">{row.dist}</Table.Cell>
									<Table.Cell>{row.pace}</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			</section>
		{:else if hasSplits && data.splitTable}
			<section class="chapter">
				<div class="table-wrap">
					<Table.Root aria-label="Splits" keyboardNavigation="row" class="splits data-table">
						<Table.Header>
							<Table.Row>
								<Table.Column id="km" rowHeader textValue="Km">
									<Table.ColumnHeaderCell class="km">Km</Table.ColumnHeaderCell>
								</Table.Column>
								<Table.Column id="time" textValue="Time">
									<Table.ColumnHeaderCell>Time</Table.ColumnHeaderCell>
								</Table.Column>
								<Table.Column id="total" textValue="Total">
									<Table.ColumnHeaderCell class="total">Total</Table.ColumnHeaderCell>
								</Table.Column>
								<Table.Column id="pace" textValue="Pace">
									<Table.ColumnHeaderCell>Pace</Table.ColumnHeaderCell>
								</Table.Column>
								{#if hasElevation}
									<Table.Column id="elevation" textValue="Elevation">
										<Table.ColumnHeaderCell class="elev">Elevation</Table.ColumnHeaderCell>
									</Table.Column>
								{/if}
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.splitTable.rows as split, i (i)}
								<Table.Row
									id={`split-${i}`}
									class={split.fastest ? 'fastest' : split.slowest ? 'slowest' : undefined}
								>
									<Table.Cell class="km">{split.km}</Table.Cell>
									<Table.Cell>{split.time}</Table.Cell>
									<Table.Cell class="total">{split.total}</Table.Cell>
									<Table.Cell class="pace">
										<div class="pace-cell">
											<Progress.Root
												value={split.paceRatio * 100}
												max={100}
												aria-label="Pace comparison"
												class="pace-progress"
											>
												<Progress.Track class="pace-track">
													<Progress.Indicator class="pace-fill" />
												</Progress.Track>
											</Progress.Root>
											<span class="pace-text">{split.pace.replace('/km', '')}</span>
										</div>
									</Table.Cell>
									{#if hasElevation}
										<Table.Cell class="elev">
											<span class="elev-values">
												<span class="elev-gain">↑ {split.gain}</span>
												<span class="elev-loss">↓ {split.loss}</span>
											</span>
										</Table.Cell>
									{/if}
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			</section>
		{/if}

		{#if run.notes}
			<section class="chapter notes">
				<h2>Notes</h2>
				<blockquote>{run.notes}</blockquote>
			</section>
		{/if}

		<nav class="pager" aria-label="run navigation">
			{#if data.prev_id}
				<a class="pager-link" href="/runs/{data.prev_id}">
					<span aria-hidden="true">←</span> Older
				</a>
			{:else}
				<span class="pager-link disabled"><span aria-hidden="true">←</span> Older</span>
			{/if}
			<a class="pager-link center" href="/runs">All runs</a>
			{#if data.next_id}
				<a class="pager-link" href="/runs/{data.next_id}">
					Newer <span aria-hidden="true">→</span>
				</a>
			{:else}
				<span class="pager-link disabled">Newer <span aria-hidden="true">→</span></span>
			{/if}
		</nav>
	</article>

	<RunMap points={data.route} runId={data.run.id} />
</div>

<style>
	.run {
		--run-gutter: clamp(1.25rem, 5vw, 4.5rem);
		--run-gap: clamp(2rem, 4.5vw, 5rem);
		display: grid;
		grid-template-columns: minmax(0, 1.25fr) minmax(22rem, 1fr);
		gap: var(--run-gap);
		align-items: start;
		padding-left: var(--run-gutter);
	}

	.run-content {
		width: 100%;
		max-width: 48rem;
		padding-block: clamp(2rem, 4vw, 3.5rem) var(--sp-7);
	}

	.run-head {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas:
			'title tools'
			'date date'
			'meta meta'
			'distance distance'
			'metrics metrics';
		align-items: start;
	}

	.date {
		grid-area: date;
		margin-top: var(--sp-2);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	.run-tools {
		grid-area: tools;
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		margin-top: var(--sp-2);
	}

	.run-id {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	h1 {
		grid-area: title;
		margin: 0;
		font-size: var(--fs-display);
		font-weight: var(--weight-light);
		letter-spacing: var(--tracking-display);
		line-height: 0.98;
		text-wrap: balance;
	}

	.meta {
		grid-area: meta;
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin-top: var(--sp-3);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	.meta > span + span {
		padding-left: var(--sp-2);
		border-left: var(--border-w) solid var(--border);
	}

	.tags {
		display: inline-flex;
		gap: var(--sp-1);
		flex-wrap: wrap;
	}

	.distance {
		grid-area: distance;
		display: flex;
		align-items: baseline;
		gap: var(--sp-2);
		margin-top: clamp(1.75rem, 4vw, 3rem);
	}

	.distance-value {
		font-size: clamp(4.25rem, 9vw, 7.5rem);
		font-weight: var(--weight-light);
		line-height: 0.78;
		letter-spacing: var(--tracking-tighter);
		font-variant-numeric: lining-nums tabular-nums;
	}

	.distance-unit {
		font-size: var(--fs-lg);
		color: var(--fg-muted);
	}

	.metrics {
		grid-area: metrics;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(6.5rem, 1fr));
		gap: var(--sp-4);
		margin: var(--sp-5) 0 0;
		padding-top: var(--sp-4);
		border-top: var(--border-w) solid var(--border);
	}

	.metrics > .metric + .metric {
		padding-left: var(--sp-4);
		border-left: var(--border-w) solid var(--border);
	}

	.elevation {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--sp-2);
	}

	.chapter {
		margin-top: clamp(3rem, 6vw, 4.5rem);
	}

	.chapter-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-4);
		padding-bottom: var(--sp-3);
	}

	.chapter h2 {
		font-size: var(--fs-sm);
		font-weight: var(--weight-semibold);
		color: var(--fg-muted);
	}

	.chapter-note {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.figures {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: var(--sp-4);
		margin: 0;
		padding: var(--sp-4) 0;
		border-top: var(--border-w) solid var(--border-strong);
		border-bottom: var(--border-w) solid var(--border);
	}

	.table-wrap {
		overflow-x: auto;
		overscroll-behavior-x: contain;
	}

	.table-wrap :global(.splits) {
		min-width: 36rem;
	}

	.table-wrap :global(.phases) {
		min-width: 30rem;
	}

	.table-wrap :global(.splits .km) {
		width: 3.4rem;
		font-weight: var(--weight-medium);
	}

	.table-wrap :global(.splits .total) {
		width: 4.75rem;
		color: var(--fg-faint);
	}

	.table-wrap :global(.splits .elev) {
		width: 8.5rem;
		text-align: right;
		color: var(--fg-faint);
	}

	.elev-values {
		display: inline-flex;
		align-items: baseline;
		justify-content: flex-end;
		gap: var(--sp-2);
	}

	.elev-gain {
		color: var(--fg-muted);
	}

	.elev-loss {
		font-size: var(--fs-xs);
	}

	.table-wrap :global(.splits tbody tr.fastest .km),
	.table-wrap :global(.splits tbody tr.fastest .pace-text) {
		color: var(--accent);
	}

	.table-wrap :global(.splits tbody tr.slowest .pace-text) {
		color: var(--fg-faint);
	}

	.pace-cell {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	:global(.pace-progress) {
		flex: 1;
		min-width: 3rem;
		max-width: 16rem;
	}

	:global(.pace-track) {
		height: 5px;
		border-radius: var(--radius-pill);
		background: var(--tag-bg);
		overflow: hidden;
	}

	:global(.pace-fill) {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--grad-accent);
		opacity: 0.5;
	}

	.table-wrap :global(.splits tbody tr.fastest .pace-fill) {
		opacity: 1;
	}

	.pace-text {
		min-width: 3.5rem;
		text-align: right;
		color: var(--fg-muted);
	}

	.table-wrap :global(.phases th:first-child),
	.table-wrap :global(.phases td:first-child) {
		width: 38%;
	}

	.table-wrap :global(.phases .dist) {
		width: 6rem;
	}

	.table-wrap :global(.phases .phase-name) {
		font-weight: var(--weight-medium);
		color: var(--accent);
	}

	.table-wrap :global(.phases tr.rest) {
		background: linear-gradient(90deg, var(--accent-wash), transparent 70%);
		color: var(--fg-faint);
	}

	.table-wrap :global(.phases tr.rest .phase-name),
	.table-wrap :global(.phases tr.muted-phase .phase-name) {
		font-weight: var(--weight-regular);
		color: var(--fg-muted);
	}

	.notes h2 {
		margin-bottom: var(--sp-3);
	}

	.notes blockquote {
		margin: 0;
		max-width: 36rem;
		font-size: clamp(1.2rem, 2vw, 1.55rem);
		font-weight: var(--weight-light);
		font-style: italic;
		line-height: 1.45;
		text-wrap: pretty;
	}

	.pager {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		margin-top: clamp(3rem, 6vw, 4.5rem);
		padding-top: var(--sp-4);
		border-top: var(--border-w) solid var(--border);
		font-size: var(--fs-sm);
	}

	.pager-link {
		color: var(--fg-muted);
	}

	.pager-link:hover {
		color: var(--accent);
		text-decoration: none;
	}

	.pager-link.center {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.pager-link.disabled {
		opacity: 0.5;
		color: var(--fg-faint);
		cursor: default;
	}

	@media (max-width: 900px) {
		.run {
			display: block;
			padding-left: 0;
		}

		.run.has-map {
			padding-bottom: calc(max(var(--map-peek), var(--map-peek-min)) + var(--sp-6));
		}

		.run-content {
			position: relative;
			z-index: 2;
			background: var(--grad-page);
			padding-block: var(--sp-4) var(--sp-6);
			padding-inline: var(--gutter);
		}

		.run-id {
			display: none;
		}
	}

	@media (max-width: 640px) {
		.date {
			font-size: var(--fs-xs);
		}

		.figures {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
