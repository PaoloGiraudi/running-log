<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '@human-kit/ui/button';
	import { Input } from '@human-kit/ui/input';
	import { Select } from '@human-kit/ui/select';
	import { TextArea } from '@human-kit/ui/textarea';
	import Sheet from './Sheet.svelte';
	import SaveButton from './SaveButton.svelte';
	import { STANDARD_PB_DISTANCES } from '#lib/pbs.js';

	/** Raw row fields the form prefills; `id` is the hidden edit key. */
	interface PbFormValues {
		id: number;
		distance_m: number;
		label: string;
		time: string;
		achieved_on: string;
		notes: string | null;
	}

	interface PbFormOptions {
		maxField: number;
		mock: boolean;
	}

	/** Today in the viewer's calendar; the default for a hand-recorded date. */
	function todayIso(): string {
		const now = new Date();
		const month = String(now.getMonth() + 1).padStart(2, '0');
		const day = String(now.getDate()).padStart(2, '0');
		return `${now.getFullYear()}-${month}-${day}`;
	}

	let {
		mode,
		pb = null,
		formOptions,
		error,
	}: {
		/** 'add' records a new PB, 'edit' corrects `pb`. */
		mode: 'add' | 'edit';
		pb?: PbFormValues | null;
		formOptions: PbFormOptions;
		error?: string;
	} = $props();

	let submitting = $state(false);
	const uid = $props.id();

	const isEdit = $derived(mode === 'edit');

	// The select starts on the distance most often recorded and fills the free
	// inputs; picking "Custom..." clears them for hand entry.
	const preset =
		STANDARD_PB_DISTANCES.find((d) => d.distance_m === 5000) ?? STANDARD_PB_DISTANCES[0];
	const defaultDistance = $derived(pb ? pb.distance_m : preset.distance_m);
	const defaultLabel = $derived(pb?.label ?? preset.label);

	const presetItems = [
		...STANDARD_PB_DISTANCES.map((d) => ({ id: String(d.distance_m), label: d.label })),
		{ id: 'custom', label: 'Custom...' },
	];

	let presetValue = $state('');
	let distance = $state<number | undefined>(undefined);
	let label = $state('');
	let time = $state('');
	let achievedOn = $state('');
	let notes = $state('');

	function applyPreset(value: string | number | null | (string | number)[] | undefined) {
		const chosenValue = String(Array.isArray(value) ? value[0] : (value ?? ''));
		presetValue = chosenValue;
		if (chosenValue === 'custom') {
			distance = undefined;
			label = '';
			return;
		}
		const chosen = STANDARD_PB_DISTANCES.find((d) => d.distance_m === Number(chosenValue));
		if (chosen) {
			distance = chosen.distance_m;
			label = chosen.label;
		}
	}

	function reset() {
		presetValue = pb ? String(pb.distance_m) : String(preset.distance_m);
		distance = defaultDistance;
		label = defaultLabel;
		time = pb?.time ?? '';
		achievedOn = pb?.achieved_on ?? todayIso();
		notes = pb?.notes ?? '';
		submitting = false;
	}

	reset();
</script>

<Sheet
	trigger={isEdit ? 'Edit' : 'Record a PB'}
	title={isEdit ? 'Edit PB' : 'Record a PB'}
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
				// duplicate PB: the button is disabled a tick too late.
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
				<input type="hidden" name="id" value={pb?.id ?? ''} />
			{/if}

			<div class="field-grid">
				{#if !isEdit}
					<div class="field">
						<Select.Root
							id="{uid}-preset"
							value={presetValue}
							items={presetItems}
							onChange={applyPreset}
						>
							<Select.Label>Distance</Select.Label>
							<Select.Trigger class="select-trigger">
								{#snippet children({ open })}
									<Select.Value class="select-value" />
									<span class={['select-chevron', { open }]} aria-hidden="true"></span>
								{/snippet}
							</Select.Trigger>
							<Select.Popover class="select-popover">
								<Select.List class="select-list">
									{#each presetItems as item (item.id)}
										<Select.Item id={item.id} class="select-item">
											{item.label}
											<Select.ItemIndicator class="select-indicator" />
										</Select.Item>
									{/each}
								</Select.List>
							</Select.Popover>
						</Select.Root>
					</div>
				{/if}

				<div class="field">
					<label for="{uid}-distance">Distance (m)</label>
					<Input
						id="{uid}-distance"
						name="distance_m"
						type="number"
						min="100"
						required
						bind:value={distance}
					/>
				</div>

				<div class="field">
					<label for="{uid}-label">Label</label>
					<Input
						id="{uid}-label"
						name="label"
						required
						maxlength={formOptions.maxField}
						bind:value={label}
						placeholder="5k, half marathon"
					/>
				</div>

				<div class="field">
					<label for="{uid}-time">Time</label>
					<Input
						id="{uid}-time"
						name="time"
						required
						bind:value={time}
						placeholder="16:57 or 1:02:03"
					/>
				</div>

				<div class="field">
					<label for="{uid}-achieved">Achieved on</label>
					<Input
						id="{uid}-achieved"
						name="achieved_on"
						type="date"
						required
						bind:value={achievedOn}
					/>
				</div>
			</div>

			<div class="field">
				<label for="{uid}-notes">Notes</label>
				<TextArea
					id="{uid}-notes"
					name="notes"
					rows={3}
					placeholder="race, conditions, chip time"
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

<style>
	.select-chevron.open {
		transform: translateY(25%) rotate(225deg);
	}
</style>
