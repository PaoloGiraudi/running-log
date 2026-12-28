<script lang="ts">
	import { Button } from '@human-kit/ui/button';
	import { Input } from '@human-kit/ui/input';
	import type { ActionData, PageData } from './$types';
	import Page from '#lib/components/Page.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import {
		MAX_SHOE_TARGET_KM,
		MIN_SHOE_TARGET_KM
	} from '#lib/shoes.js';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Page>
	<PageHeader title="Settings" meta="Signed in as {data.email}" />

	<form method="POST" class="form">
		<div class="field">
			<label for="name">Name</label>
			<Input
				id="name"
				name="name"
				maxlength={40}
				autocomplete="nickname"
				required
				value={form?.name ?? data.name}
			/>
			<p class="hint">Shown in the header</p>
		</div>

		<div class="field">
			<label for="tz">Timezone</label>
			<Input
				id="tz"
				name="tz"
				autocomplete="off"
				spellcheck={false}
				required
				value={form?.tz ?? data.tz}
			/>
			<p class="hint">IANA zone - sets week and month boundaries</p>
		</div>

		<div class="field">
			<label for="shoe-target">Shoe target (km)</label>
			<Input
				id="shoe-target"
				name="shoe_target_km"
				type="number"
				min={MIN_SHOE_TARGET_KM}
				max={MAX_SHOE_TARGET_KM}
				step="1"
				required
				value={form?.shoe_target_km ?? data.shoe_target_km}
			/>
			<p class="hint">Default replacement mileage for shoes; each pair can override it</p>
		</div>

		{#if form?.error}
			<p class="error" role="alert">{form.error}</p>
		{/if}

		<Button.Root type="submit" class="submit btn-primary">Save</Button.Root>
	</form>
</Page>

<style>
	.form {
		width: min(32rem, 100%);
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
	}

	.field {
		display: grid;
		gap: var(--sp-2);
	}

	label {
		font-size: var(--fs-sm);
		font-weight: var(--weight-medium);
		color: var(--fg-muted);
	}

	.field :global(input) {
		width: 100%;
	}

	.hint {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	.error {
		font-size: var(--fs-sm);
		color: var(--err);
	}

	:global(.submit) {
		align-self: flex-start;
		padding-inline: var(--sp-5);
	}
</style>
