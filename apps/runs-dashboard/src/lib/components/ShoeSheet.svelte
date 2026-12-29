<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '@human-kit/ui/button';
	import { Checkbox } from '@human-kit/ui/checkbox';
	import { Input } from '@human-kit/ui/input';
	import { TextArea } from '@human-kit/ui/textarea';
	import Sheet from './Sheet.svelte';
	import SaveButton from './SaveButton.svelte';

	/** Raw row fields the form prefills; `id` is the hidden edit key. */
	interface ShoeFormValues {
		id: number;
		brand: string;
		model: string;
		nickname: string | null;
		purchased_on: string | null;
		retired_on: string | null;
		is_default: number;
		target_km: number | null;
		notes: string | null;
	}

	interface ShoeFormOptions {
		maxField: number;
		defaultTargetKm: number;
		mock: boolean;
	}

	let {
		mode,
		shoe = null,
		formOptions,
		error,
	}: {
		/** 'add' joins a new pair to the rotation, 'edit' corrects `shoe`. */
		mode: 'add' | 'edit';
		shoe?: ShoeFormValues | null;
		formOptions: ShoeFormOptions;
		error?: string;
	} = $props();

	let submitting = $state(false);
	const uid = $props.id();

	const isEdit = $derived(mode === 'edit');

	let brand = $state('');
	let model = $state('');
	let nickname = $state('');
	let purchasedOn = $state('');
	let retiredOn = $state('');
	let isDefault = $state(false);
	let targetKm = $state<number | undefined>(undefined);
	let notes = $state('');

	function reset() {
		brand = shoe?.brand ?? '';
		model = shoe?.model ?? '';
		nickname = shoe?.nickname ?? '';
		purchasedOn = shoe?.purchased_on ?? '';
		retiredOn = shoe?.retired_on ?? '';
		isDefault = shoe?.is_default === 1;
		targetKm = shoe?.target_km ?? undefined;
		notes = shoe?.notes ?? '';
		submitting = false;
	}

	reset();
</script>

<Sheet
	trigger={isEdit ? 'Edit' : 'Add shoes'}
	title={isEdit ? 'Edit shoes' : 'Add shoes'}
	compact={isEdit}
	onopen={reset}
	onclose={reset}
>
	{#snippet children(close)}
		<form
			method="POST"
			action={isEdit ? '?/edit' : '?/add'}
			class="sheet-form"
			use:enhance={({ cancel }) => {
				// A second submit while the first is in flight would insert a
				// duplicate shoe: the button is disabled a tick too late.
				if (submitting) {
					cancel();
					return;
				}
				submitting = true;
				return async ({ result, update }) => {
					// The write already happened, so success closes before the
					// redirect's navigation runs: a slow or failed refresh must
					// never strand the modal open over a saved form. A failure
					// stays open with the error inline and the typed values.
					if (result.type === 'redirect' || result.type === 'success') close();
					try {
						await update({ reset: false });
					} finally {
						submitting = false;
					}
				};
			}}
		>
			{#if formOptions.mock}
				<p class="mock-note">
					Mock data: edits live in memory and reset when the dev server restarts
				</p>
			{/if}

			{#if error}
				<p class="error" role="alert">{error}</p>
			{/if}

			{#if isEdit}
				<input type="hidden" name="id" value={shoe?.id ?? ''} />
			{/if}

			<div class="field-grid">
				<div class="field">
					<label for="{uid}-brand">Brand</label>
					<Input
						id="{uid}-brand"
						name="brand"
						required
						maxlength={formOptions.maxField}
						bind:value={brand}
						placeholder="Example Brand"
					/>
				</div>

				<div class="field">
					<label for="{uid}-model">Model</label>
					<Input
						id="{uid}-model"
						name="model"
						required
						maxlength={formOptions.maxField}
						bind:value={model}
						placeholder="Daily Trainer"
					/>
				</div>

				<div class="field">
					<label for="{uid}-nickname">Nickname</label>
					<Input
						id="{uid}-nickname"
						name="nickname"
						maxlength={formOptions.maxField}
						bind:value={nickname}
						placeholder="optional"
					/>
				</div>

				<div class="field">
					<label for="{uid}-purchased">Purchased on</label>
					<Input id="{uid}-purchased" name="purchased_on" type="date" bind:value={purchasedOn} />
				</div>

				<div class="field">
					<label for="{uid}-target">
						Target km (empty = default {formOptions.defaultTargetKm})
					</label>
					<Input
						id="{uid}-target"
						name="target_km"
						type="number"
						min="50"
						max="5000"
						step="1"
						placeholder="Default ({formOptions.defaultTargetKm})"
						bind:value={targetKm}
					/>
				</div>

				{#if isEdit}
					<div class="field">
						<label for="{uid}-retired">Retired on (empty = in use)</label>
						<Input id="{uid}-retired" name="retired_on" type="date" bind:value={retiredOn} />
					</div>
				{/if}
			</div>

			{#if !isEdit || !retiredOn}
				<div class="field">
					<Checkbox.Root class="check" name="is_default" value="1" bind:checked={isDefault}>
						<Checkbox.Indicator class="check-box" aria-hidden="true" forceMount>
							✓
						</Checkbox.Indicator>
						<span>Default shoe for new runs</span>
					</Checkbox.Root>
				</div>
			{/if}

			<div class="field">
				<label for="{uid}-notes">Notes</label>
				<TextArea
					id="{uid}-notes"
					name="notes"
					rows={3}
					placeholder="how it fits, wear, quirks"
					bind:value={notes}
				/>
			</div>

			<footer class="form-foot">
				<Button.Root type="button" class="cancel" onclick={close}>Cancel</Button.Root>
				<SaveButton {submitting} />
			</footer>
		</form>
	{/snippet}
</Sheet>
