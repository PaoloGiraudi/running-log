<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '@human-kit/ui/button';
	import { Checkbox } from '@human-kit/ui/checkbox';
	import { Select } from '@human-kit/ui/select';
	import type { ActionData, PageData } from './$types';
	import LogRunSheet from '#lib/components/LogRunSheet.svelte';
	import Page from '#lib/components/Page.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import RunsTable from '#lib/components/RunsTable.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let filtersForm = $state<HTMLFormElement | null>(null);
	const uid = $props.id();

	let year = $state('');
	let shoe = $state('');
	let source = $state('');
	let tag = $state('');
	let race = $state(false);

	// Keep the controls in step with the URL when the page data changes (a
	// filter submit, back/forward navigation or a cleared filter link).
	$effect(() => {
		year = data.filters.year === null ? '' : String(data.filters.year);
		shoe = data.filters.shoeId === null ? '' : String(data.filters.shoeId);
		source = data.filters.source ?? '';
		tag = data.filters.tag ?? '';
		race = data.filters.race;
	});

	const yearItems = $derived([
		{ id: '', label: 'All years' },
		...data.options.years.map((y) => ({ id: String(y), label: String(y) })),
	]);
	const shoeItems = $derived([
		{ id: '', label: 'All shoes' },
		...data.options.shoes.map((s) => ({ id: String(s.id), label: s.label })),
	]);
	const sourceItems = $derived([
		{ id: '', label: 'All sources' },
		...data.options.sources.map((s) => ({ id: s, label: s.replaceAll('_', ' ') })),
	]);
	const tagItems = $derived([
		{ id: '', label: 'All tags' },
		...data.options.tags.map((t) => ({ id: t.name, label: `${t.name} (${t.runs})` })),
	]);

	async function submitFilters() {
		await tick();
		filtersForm?.requestSubmit();
	}

	const hasFilters = $derived(
		data.filters.year !== null ||
			data.filters.shoeId !== null ||
			data.filters.race ||
			data.filters.tag !== null ||
			data.filters.source !== null,
	);

	function pageHref(page: number): string {
		const p = new URLSearchParams();
		if (data.filters.year) p.set('year', String(data.filters.year));
		if (data.filters.shoeId) p.set('shoe', String(data.filters.shoeId));
		if (data.filters.race) p.set('race', '1');
		if (data.filters.tag) p.set('tag', data.filters.tag);
		if (data.filters.source) p.set('source', data.filters.source);
		if (page > 1) p.set('page', String(page));
		const q = p.toString();
		return q ? `/runs?${q}` : '/runs';
	}
</script>

<Page>
	<div class="head-row">
		<PageHeader title="Runs" meta="{data.total} {data.total === 1 ? 'run' : 'runs'}" />
		<LogRunSheet log={data.log} error={form?.error} />
	</div>

	<form method="GET" class="filters" bind:this={filtersForm}>
		<Select.Root
			id="{uid}-year"
			name="year"
			aria-label="Year"
			items={yearItems}
			bind:value={year}
			onChange={() => submitFilters()}
		>
			<Select.Trigger class="select-trigger">
				{#snippet children({ open })}
					<Select.Value class="select-value" />
					<span class="select-chevron" class:open aria-hidden="true"></span>
				{/snippet}
			</Select.Trigger>
			<Select.Popover class="select-popover">
				<Select.List class="select-list">
					{#each yearItems as item (item.id)}
						<Select.Item id={item.id} class="select-item">
							{item.label}
							<Select.ItemIndicator class="select-indicator" />
						</Select.Item>
					{/each}
				</Select.List>
			</Select.Popover>
		</Select.Root>

		<Select.Root
			id="{uid}-shoe"
			name="shoe"
			aria-label="Shoes"
			items={shoeItems}
			bind:value={shoe}
			onChange={() => submitFilters()}
		>
			<Select.Trigger class="select-trigger">
				{#snippet children({ open })}
					<Select.Value class="select-value" />
					<span class="select-chevron" class:open aria-hidden="true"></span>
				{/snippet}
			</Select.Trigger>
			<Select.Popover class="select-popover">
				<Select.List class="select-list">
					{#each shoeItems as item (item.id)}
						<Select.Item id={item.id} class="select-item">
							{item.label}
							<Select.ItemIndicator class="select-indicator" />
						</Select.Item>
					{/each}
				</Select.List>
			</Select.Popover>
		</Select.Root>

		<Select.Root
			id="{uid}-source"
			name="source"
			aria-label="Source"
			items={sourceItems}
			bind:value={source}
			onChange={() => submitFilters()}
		>
			<Select.Trigger class="select-trigger">
				{#snippet children({ open })}
					<Select.Value class="select-value" />
					<span class="select-chevron" class:open aria-hidden="true"></span>
				{/snippet}
			</Select.Trigger>
			<Select.Popover class="select-popover">
				<Select.List class="select-list">
					{#each sourceItems as item (item.id)}
						<Select.Item id={item.id} class="select-item">
							{item.label}
							<Select.ItemIndicator class="select-indicator" />
						</Select.Item>
					{/each}
				</Select.List>
			</Select.Popover>
		</Select.Root>

		<Select.Root
			id="{uid}-tag"
			name="tag"
			aria-label="Tag"
			items={tagItems}
			bind:value={tag}
			onChange={() => submitFilters()}
		>
			<Select.Trigger class="select-trigger">
				{#snippet children({ open })}
					<Select.Value class="select-value" />
					<span class="select-chevron" class:open aria-hidden="true"></span>
				{/snippet}
			</Select.Trigger>
			<Select.Popover class="select-popover">
				<Select.List class="select-list">
					{#each tagItems as item (item.id)}
						<Select.Item id={item.id} class="select-item">
							{item.label}
							<Select.ItemIndicator class="select-indicator" />
						</Select.Item>
					{/each}
				</Select.List>
			</Select.Popover>
		</Select.Root>

		<Checkbox.Root
			class="race-filter"
			name="race"
			value="1"
			bind:checked={race}
			onCheckedChange={() => submitFilters()}
		>
			<Checkbox.Indicator class="check-box" aria-hidden="true" forceMount>✓</Checkbox.Indicator>
			<span>Races only</span>
		</Checkbox.Root>

		{#if hasFilters}
			<a class="clear" href="/runs">Clear filters</a>
		{/if}
		<noscript><Button.Root type="submit">Apply</Button.Root></noscript>
	</form>

	<RunsTable runs={data.runs} />

	{#if data.pages > 1}
		<nav class="pager" aria-label="pages">
			{#if data.page > 1}
				<a href={pageHref(data.page - 1)}>← Prev</a>
			{:else}
				<span class="disabled">← Prev</span>
			{/if}
			<span class="page-count">Page {data.page} of {data.pages}</span>
			{#if data.page < data.pages}
				<a href={pageHref(data.page + 1)}>Next →</a>
			{:else}
				<span class="disabled">Next →</span>
			{/if}
		</nav>
	{/if}
</Page>

<style>
	.head-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--sp-2) var(--sp-3);
		flex-wrap: wrap;
	}

	.filters {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--sp-2);
		margin-bottom: var(--sp-4);
		font-size: var(--fs-sm);
	}

	.filters :global(.select-trigger) {
		width: auto;
		padding: var(--sp-2) var(--sp-3);
		border-color: var(--border);
		background: var(--surface);
		color: var(--fg-muted);
	}

	.filters :global(.select-trigger:hover),
	.filters :global(.select-trigger[data-hovered]) {
		border-color: var(--accent-dim);
		background: var(--surface-solid);
		color: var(--accent);
	}

	:global(.race-filter) {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-2);
		padding: var(--sp-2) var(--sp-3);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
		cursor: pointer;
		user-select: none;
		transition:
			background var(--t-fast),
			border-color var(--t-fast),
			color var(--t-fast);
	}

	:global(.race-filter:hover),
	:global(.race-filter[data-hovered]) {
		border-color: var(--accent-dim);
		background: var(--surface-solid);
		color: var(--accent);
	}

	:global(.race-filter[data-checked]) {
		border-color: var(--accent-dim);
		background: var(--accent-soft);
		color: var(--accent);
	}

	:global(.check-box) {
		display: inline-grid;
		place-items: center;
		width: 1.1rem;
		height: 1.1rem;
		border: var(--border-w) solid var(--border-strong);
		border-radius: 4px;
		background: var(--surface-strong);
		color: transparent;
		font-size: var(--fs-xs);
		line-height: 1;
	}

	:global(.race-filter[data-checked] .check-box) {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--on-accent);
	}

	.clear {
		margin-left: auto;
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.clear:hover {
		color: var(--accent);
		text-decoration: none;
	}

	.pager {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		margin-top: var(--sp-4);
		font-size: var(--fs-sm);
	}

	.pager a {
		color: var(--fg-muted);
	}

	.pager a:hover {
		color: var(--accent);
		text-decoration: none;
	}

	.page-count {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.disabled {
		opacity: 0.5;
		color: var(--fg-faint);
	}

	@media (max-width: 560px) {
		.clear {
			margin-left: 0;
		}
	}
</style>
