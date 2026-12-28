<script lang="ts">
	import { Table } from '@human-kit/ui/table';
	import type { ActionData, PageData } from './$types';
	import Page from '#lib/components/Page.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PbCards from '#lib/components/PbCards.svelte';
	import PbSheet from '#lib/components/PbSheet.svelte';
	import { capitalize, fmtDateShort } from '#lib/format.js';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Page>
	<div class="head-row">
		<PageHeader title="Personal bests" />
		<PbSheet
			mode="add"
			formOptions={data.formOptions}
			error={form?.error}
		/>
	</div>
	<section class="section">
		<h2 class="section-title">Current</h2>
		<PbCards pbs={data.current} />
	</section>

	{#if data.history.length}
		<section class="section">
			<h2 class="section-title">History</h2>
			<div class="history">
				{#each data.history as group (group.distance_m)}
					<article class="group">
						<header class="group-head">
							<h3>{capitalize(group.label)}</h3>
						</header>
						<Table.Root
							aria-label="{capitalize(group.label)} history"
							keyboardNavigation="row"
							class="pb-table data-table"
						>
							<Table.Header>
								<Table.Row>
									<Table.Column id="date" rowHeader textValue="Date">
										<Table.ColumnHeaderCell>Date</Table.ColumnHeaderCell>
									</Table.Column>
									<Table.Column id="time" textValue="Time">
										<Table.ColumnHeaderCell class="num">Time</Table.ColumnHeaderCell>
									</Table.Column>
									<Table.Column id="improvement" textValue="Improvement">
										<Table.ColumnHeaderCell class="num">Improvement</Table.ColumnHeaderCell>
									</Table.Column>
									<Table.Column id="edit" textValue="Edit">
										<Table.ColumnHeaderCell class="actions">
											<span class="sr-only">Edit</span>
										</Table.ColumnHeaderCell>
									</Table.Column>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each group.entries as e (e.id)}
									<Table.Row id={`pb-${e.id}`} class={e.current ? 'current' : undefined}>
										<Table.InteractiveCell>
											{#if e.run_id}
												<a href="/runs/{e.run_id}">{fmtDateShort(e.achieved_on)}</a>
											{:else}
												{fmtDateShort(e.achieved_on)}
											{/if}
										</Table.InteractiveCell>
										<Table.Cell class="num time">
											{e.time}
											{#if e.current}<span class="badge accent">PB</span>{/if}
										</Table.Cell>
										<Table.Cell class="num delta">{e.delta ?? ''}</Table.Cell>
										<Table.InteractiveCell class="actions">
											<PbSheet
												mode="edit"
												pb={{
													id: e.id,
													distance_m: group.distance_m,
													label: group.label,
													time: e.time,
													achieved_on: e.achieved_on,
													notes: e.notes
												}}
												formOptions={data.formOptions}
												error={form?.error}
											/>
										</Table.InteractiveCell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</article>
				{/each}
			</div>
		</section>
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

	.history {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(24rem, 100%), 1fr));
		gap: var(--sp-5) var(--sp-6);
		align-items: start;
	}

	.group-head {
		padding-bottom: var(--sp-2);
	}

	.group-head h3 {
		font-size: var(--fs-sm);
		font-weight: var(--weight-semibold);
		color: var(--fg-muted);
	}

	:global(.pb-table th:first-child) {
		width: 8.5rem;
	}

	:global(.pb-table th:nth-child(2)) {
		width: 6rem;
	}

	:global(.pb-table th:nth-child(3)) {
		width: 8rem;
	}

	:global(.pb-table th.actions) {
		width: 4.5rem;
		text-align: right;
	}

	:global(.pb-table td.actions) {
		text-align: right;
	}

	:global(.pb-table tbody tr.current) {
		background: var(--accent-wash);
	}

	:global(.pb-table .delta) {
		color: var(--accent);
	}

	:global(.pb-table a) {
		color: var(--fg-muted);
	}

	:global(.pb-table a:hover) {
		color: var(--accent);
	}

	@media (max-width: 560px) {
		:global(.pb-table) {
			table-layout: auto;
		}

		:global(.pb-table th:first-child),
		:global(.pb-table th:nth-child(2)),
		:global(.pb-table th:nth-child(3)) {
			width: auto;
		}
	}
</style>
