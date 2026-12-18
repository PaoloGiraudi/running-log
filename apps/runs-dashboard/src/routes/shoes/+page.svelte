<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import MileageBar from '#lib/components/MileageBar.svelte';
	import Page from '#lib/components/Page.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ShoeSheet from '#lib/components/ShoeSheet.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const meta = $derived(
		`${data.active.length} active${data.retired.length ? ` · ${data.retired.length} retired` : ''}`
	);
</script>

<Page>
	<div class="head-row">
		<PageHeader title="Shoes" {meta} />
		<ShoeSheet
			mode="add"
			formOptions={data.formOptions}
			error={form?.error}
		/>
	</div>

	<section class="section">
		<h2 class="section-title">Active rotation</h2>
		{#if data.active.length}
			<div class="shoes">
				{#each data.active as s (s.id)}
					<MileageBar
						label={s.label}
						km={s.km}
						runs={s.runs}
						targetKm={s.targetKm}
						isDefault={s.isDefault}
						lastUsed={s.lastUsed}
						purchasedOn={s.purchased_on}
						notes={s.notes}
					>
						{#snippet actions()}
							<ShoeSheet
								mode="edit"
								shoe={s}
								formOptions={data.formOptions}
								error={form?.error}
							/>
						{/snippet}
					</MileageBar>
				{/each}
			</div>
		{:else}
			<p class="empty">No active shoes</p>
		{/if}
	</section>

	{#if data.retired.length}
		<section class="section">
			<h2 class="section-title">Retired</h2>
			<div class="shoes">
				{#each data.retired as s (s.id)}
					<MileageBar
						label={s.label}
						km={s.km}
						runs={s.runs}
						targetKm={s.targetKm}
						retired
						isDefault={s.isDefault}
						lastUsed={s.lastUsed}
						purchasedOn={s.purchased_on}
						retiredOn={s.retired_on}
						notes={s.notes}
					>
						{#snippet actions()}
							<ShoeSheet
								mode="edit"
								shoe={s}
								formOptions={data.formOptions}
								error={form?.error}
							/>
						{/snippet}
					</MileageBar>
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

	.shoes {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr));
		gap: var(--sp-3);
	}
</style>
