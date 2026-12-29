<script lang="ts">
	import { fmtDateLabel } from '#lib/format.js';
	import type { RunView } from '#lib/types.js';

	let {
		runs,
		variant = 'full',
	}: {
		runs: RunView[];
		variant?: 'full' | 'compact';
	} = $props();

	function paceValue(pace: string): string {
		return pace.replace('/km', '');
	}

	const compact = $derived(variant === 'compact');
</script>

<ol class="run-list" class:compact>
	{#each runs as r (r.id)}
		<li>
			<a class="run-row" href="/runs/{r.id}">
				<span class="what">
					<span class="title">{r.title}</span>
					{#if r.is_race || r.tags.length > 0}
						<span class="meta">
							{#if r.is_race}<span class="badge race">Race</span>{/if}
							{#each r.tags as t (t)}<span class="badge">{t}</span>{/each}
						</span>
					{/if}
				</span>

				<span class="line">
					<span class="stats">
						<span class="stat distance">
							<span class="value">{r.distance_km}</span>
							<span class="unit">km</span>
						</span>
						<span class="stat duration">
							<span class="value">{r.duration}</span>
						</span>
						<span class="stat pace">
							<span class="value">{paceValue(r.pace)}</span>
						</span>
					</span>
					<span class="when">{fmtDateLabel(r.date)}</span>
				</span>
			</a>
		</li>
	{:else}
		<li class="empty">{compact ? 'No runs yet' : 'No runs match these filters'}</li>
	{/each}
</ol>

<style>
	.run-list {
		margin: 0;
		padding: 0;
		border-top: var(--border-w) solid var(--border-strong);
		list-style: none;
	}

	.run-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5.5rem 4.5rem 6rem 9.5rem;
		align-items: baseline;
		gap: var(--sp-2) var(--sp-5);
		padding: var(--sp-4) var(--sp-2);
		border-bottom: var(--border-w) solid var(--border);
		color: inherit;
		transition: background var(--t-fast);
	}

	.run-row:hover {
		background: var(--surface-hover);
		text-decoration: none;
	}

	.run-row:focus-visible {
		outline: 1px solid var(--accent-dim);
		outline-offset: 2px;
	}

	.line,
	.stats {
		display: contents;
	}

	.when {
		font-size: var(--fs-sm);
		color: var(--fg-faint);
		text-align: right;
		white-space: nowrap;
	}

	.what {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: var(--sp-1) var(--sp-2);
		min-width: 0;
	}

	.title {
		overflow: hidden;
		font-size: 1.05rem;
		color: var(--fg);
		text-overflow: ellipsis;
		white-space: nowrap;
		transition: color var(--t-fast);
	}

	.run-row:hover .title {
		color: var(--accent);
	}

	.meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--sp-2);
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.stat {
		display: inline-flex;
		align-items: baseline;
		justify-content: flex-end;
		gap: var(--sp-0);
		font-size: var(--fs-stat);
		white-space: nowrap;
	}

	.value {
		letter-spacing: var(--tracking-tight);
	}

	.unit {
		font-size: inherit;
		color: var(--fg-faint);
	}

	.empty {
		padding: var(--sp-5) var(--sp-2);
		border-bottom: var(--border-w) solid var(--border);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	.compact .run-row {
		grid-template-columns: minmax(0, 1fr) 4.75rem 4rem 5.5rem 8.5rem;
		gap: var(--sp-2) var(--sp-4);
		padding: var(--sp-3) var(--sp-2);
	}

	.compact .title {
		font-size: 1rem;
	}

	@media (max-width: 720px) {
		.run-row,
		.compact .run-row {
			grid-template-columns: 4.5rem 3.75rem 5rem minmax(0, 1fr);
			gap: var(--sp-2) var(--sp-3);
			padding: var(--sp-3) var(--sp-2);
		}

		.what {
			grid-column: 1 / -1;
		}

		.title,
		.compact .title {
			overflow: visible;
			font-size: 1.15rem;
			white-space: normal;
		}

		.stat {
			justify-content: flex-start;
		}
	}

	@media (max-width: 360px) {
		.run-row,
		.compact .run-row {
			grid-template-columns: 4.5rem 3.75rem 5rem;
		}

		.when {
			grid-column: 1 / -1;
		}
	}
</style>
