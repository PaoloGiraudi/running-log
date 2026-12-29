<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '@human-kit/ui/button';
	import { Checkbox } from '@human-kit/ui/checkbox';
	import { Input } from '@human-kit/ui/input';
	import { Select } from '@human-kit/ui/select';
	import { TextArea } from '@human-kit/ui/textarea';
	import { fmtDuration } from '#lib/format.js';
	import Sheet from './Sheet.svelte';
	import SaveButton from './SaveButton.svelte';

	interface RunEdit {
		id: number;
		date: string;
		time: string;
		raw_title: string;
		raw_distance_km: string;
		raw_distance_m: number;
		raw_duration_s: number;
		shoe_id: number | null;
		notes: string | null;
		is_race: boolean;
		tags: string[];
	}

	interface EditOptions {
		shoes: { id: number; label: string; retired: boolean }[];
		tags: string[];
		maxTitle: number;
		maxNotes: number;
		maxTags: number;
		mock: boolean;
	}

	let {
		run,
		edit,
		error,
	}: {
		run: RunEdit;
		edit: EditOptions;
		error?: string;
	} = $props();

	let submitting = $state(false);
	const uid = $props.id();

	// The form is state, not DOM: every open re-seeds it from the run, so a
	// dismissal discards the edits and a save followed by a reload shows the
	// freshly loaded row.
	let distance = $state('');
	let duration = $state('');
	let date = $state('');
	let time = $state('');
	let title = $state('');
	let shoe = $state('');
	let notes = $state('');
	let tags = $state<string[]>([]);
	let newTags = $state('');
	let race = $state(false);

	const shoeItems = $derived([
		{ id: '', label: 'No shoes' },
		...edit.shoes.map((option) => ({
			id: String(option.id),
			label: `${option.label}${option.retired ? ' (retired)' : ''}`,
		})),
	]);

	function reset() {
		distance = run.raw_distance_km;
		duration = fmtDuration(run.raw_duration_s);
		date = run.date;
		time = run.time;
		title = run.raw_title;
		shoe = run.shoe_id === null ? '' : String(run.shoe_id);
		notes = run.notes ?? '';
		tags = [...run.tags];
		newTags = '';
		race = run.is_race;
		submitting = false;
	}

	// WebKit treats a cleared date/time as invalid even without `required`, and
	// a blocked submit is silent. An emptied clock snaps back to the run's own
	// values instead. Read the DOM value, not state: change can arrive before
	// the bound value has flushed.
	function repairDate(value: string) {
		if (value === '') date = run.date;
	}

	function repairTime(value: string) {
		if (value === '') time = run.time;
	}

	function repairDuration(value: string) {
		if (value === '') duration = fmtDuration(run.raw_duration_s);
	}

	function toggleTag(tag: string, checked: boolean) {
		tags = checked ? [...new Set([...tags, tag])] : tags.filter((t) => t !== tag);
	}
</script>

<Sheet trigger="Edit" title="Edit run" onopen={reset}>
	{#snippet children(close)}
		<form
			method="POST"
			action="?/edit"
			class="sheet-form"
			use:enhance={() => {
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
			{#if edit.mock}
				<p class="mock-note">
					Mock data: edits live in memory and reset when the dev server restarts
				</p>
			{/if}

			{#if error}
				<p class="error" role="alert">{error}</p>
			{/if}

			<input type="hidden" name="original_distance_m" value={run.raw_distance_m} />
			<div class="field-grid">
				<div class="field">
					<label for="{uid}-distance">Distance (km)</label>
					<Input
						id="{uid}-distance"
						name="distance"
						required
						autocomplete="off"
						inputmode="decimal"
						bind:value={distance}
					/>
				</div>

				<div class="field">
					<label for="{uid}-duration">Duration</label>
					<Input
						id="{uid}-duration"
						name="duration"
						required
						autocomplete="off"
						placeholder="35:10 or 1:02:03"
						bind:value={duration}
						onblur={(event) => repairDuration((event.currentTarget as HTMLInputElement).value)}
					/>
				</div>

				<div class="field">
					<label for="{uid}-date">Date</label>
					<Input
						id="{uid}-date"
						name="date"
						type="date"
						required
						bind:value={date}
						onblur={(event) => repairDate((event.currentTarget as HTMLInputElement).value)}
					/>
				</div>

				<div class="field">
					<label for="{uid}-time">Start time</label>
					<Input
						id="{uid}-time"
						name="time"
						type="time"
						required
						bind:value={time}
						onblur={(event) => repairTime((event.currentTarget as HTMLInputElement).value)}
					/>
				</div>

				<div class="field">
					<label for="{uid}-title-input">Title</label>
					<Input
						id="{uid}-title-input"
						name="title"
						maxlength={edit.maxTitle}
						placeholder="(untitled)"
						bind:value={title}
					/>
				</div>

				<div class="field">
					<Select.Root id="{uid}-shoe-select" name="shoe" items={shoeItems} bind:value={shoe}>
						<Select.Label>Shoes</Select.Label>
						<Select.Trigger class="select-trigger">
							{#snippet children({ open })}
								<Select.Value class="select-value" />
								<span class={['select-chevron', { open }]} aria-hidden="true"></span>
							{/snippet}
						</Select.Trigger>
						<Select.Popover class="select-popover">
							<Select.List class="select-list">
								{#each shoeItems as option (option.id)}
									<Select.Item id={option.id} class="select-item">
										{option.label}
										<Select.ItemIndicator class="select-indicator" />
									</Select.Item>
								{/each}
							</Select.List>
						</Select.Popover>
					</Select.Root>
				</div>
			</div>

			{#if edit.tags.length > 0}
				<div class="field">
					<span class="field-label">Tags</span>
					<div class="tag-picker">
						{#each edit.tags as tag (tag)}
							<Checkbox.Root
								class="tag-pill"
								name="tags"
								value={tag}
								checked={tags.includes(tag)}
								onCheckedChange={(next) => toggleTag(tag, next)}
							>
								<Checkbox.Indicator class="tag-check" aria-hidden="true">✓</Checkbox.Indicator>
								{tag}
							</Checkbox.Root>
						{/each}
					</div>
				</div>
			{/if}

			<div class="field">
				<label for="{uid}-new-tags">New tags</label>
				<Input
					id="{uid}-new-tags"
					name="new_tags"
					placeholder="comma separated, e.g. race, treadmill"
					bind:value={newTags}
				/>
			</div>

			<div class="field">
				<label for="{uid}-notes">Notes</label>
				<TextArea
					id="{uid}-notes"
					name="notes"
					rows={3}
					maxlength={edit.maxNotes}
					placeholder="how it felt, route, conditions"
					bind:value={notes}
				/>
			</div>

			<footer class="form-foot">
				<Checkbox.Root class="check" name="race" value="1" bind:checked={race} aria-label="Race">
					<Checkbox.Indicator class="check-box" aria-hidden="true" forceMount>✓</Checkbox.Indicator>
					<span>Race</span>
				</Checkbox.Root>
				<span class="hint">Max {edit.maxTags} tags</span>
				<Button.Root type="button" class="cancel" onclick={close}>Cancel</Button.Root>
				<SaveButton {submitting} />
			</footer>
		</form>
	{/snippet}
</Sheet>

<style>
	.hint {
		margin-right: auto;
	}

	.tag-picker {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}

	/* Chips, not checkboxes: the whole pill toggles, the headless checkbox is
	 * focusable and selected tags read as filled. */
	:global(.tag-pill) {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-1);
		min-height: 2rem;
		padding: 0 var(--sp-3);
		border: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius-pill);
		background: var(--surface);
		font-size: var(--fs-sm);
		line-height: 1;
		color: var(--fg-muted);
		cursor: pointer;
		user-select: none;
		transition:
			border-color var(--t-fast),
			background var(--t-fast),
			color var(--t-fast);
	}

	:global(.tag-pill:hover),
	:global(.tag-pill[data-hovered]) {
		border-color: var(--accent-dim);
		background: var(--surface-solid);
		color: var(--fg);
	}

	:global(.tag-pill[data-checked]) {
		border-color: var(--accent-dim);
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: var(--weight-medium);
	}

	:global(.tag-pill[data-focus-visible]) {
		outline: 2px solid var(--accent-dim);
		outline-offset: 2px;
	}

	:global(.tag-check) {
		display: inline;
		font-size: var(--fs-xs);
	}
</style>
