<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '@human-kit/ui/button';
	import { Checkbox } from '@human-kit/ui/checkbox';
	import { Collapsible } from '@human-kit/ui/collapsible';
	import { Input } from '@human-kit/ui/input';
	import { Select } from '@human-kit/ui/select';
	import { TextArea } from '@human-kit/ui/textarea';
	import { parseKmInput } from '#lib/format.js';
	import { autoRunTitle } from '#lib/title.js';
	import { localTime, todayLocal } from '#lib/tz.js';
	import Sheet from './Sheet.svelte';
	import SaveButton from './SaveButton.svelte';

	/** Options for the log-run form, mirroring `data.log` on the runs page. */
	interface LogOptions {
		shoes: { id: number; label: string; retired: boolean }[];
		tags: string[];
		maxTitle: number;
		maxNotes: number;
		maxTags: number;
		/** IANA zone of the typed wall time; seeds the date/time defaults and
		 * is shown as a hint. */
		tz: string;
		mock: boolean;
	}

	let {
		log,
		error,
	}: {
		log: LogOptions;
		error?: string | null;
	} = $props();

	let submitting = $state(false);
	// The action's error, shown in the sticky footer. Kept locally so a fresh
	// open never resurrects the previous attempt's message.
	let shownError = $state<string | null>(null);
	let moreOpen = $state(false);

	// The essentials are typed values; the rest carries defaults so "shoe, km,
	// duration, save" works without expanding anything. The date and time are
	// filled by reset() on every open.
	let date = $state('');
	let time = $state('');
	let distance = $state('');
	let duration = $state('');
	let shoe = $state('');
	let title = $state('');
	let titleEdited = $state(false);
	let tags = $state('');
	let notes = $state('');
	let splits = $state('');
	let race = $state(false);
	const uid = $props.id();

	const shoeItems = $derived([
		{ id: '', label: 'No shoes' },
		...log.shoes.map((option) => ({
			id: String(option.id),
			label: `${option.label}${option.retired ? ' (retired)' : ''}`,
		})),
	]);

	// A failure arrives as the page's action data; keep it visible until the
	// sheet is reopened or the next submission starts.
	$effect(() => {
		if (error) {
			shownError = error;
			moreOpen = true;
		}
	});

	// Doubles as the format spec: one `<km> <time>` marker per line, times
	// cumulative at each km marker.
	const SPLITS_PLACEHOLDER = 'optional, one per line:\n1 5:45\n2 11:30\n5 29:00';

	const distanceKm = $derived.by(() => {
		const km = parseKmInput(distance);
		return km != null && km > 0 ? km : null;
	});

	// While the title is untouched it tracks the date and distance, the same
	// naming the ingest Worker applies to recorded runs. Typing takes over;
	// clearing the field hands it back to the auto title.
	$effect(() => {
		const auto = autoRunTitle(date, distanceKm);
		if (!titleEdited) title = auto;
	});

	function onTitleInput() {
		titleEdited = title.trim() !== '' && title !== autoRunTitle(date, distanceKm);
	}

	/** Fresh defaults every time the sheet opens (a tab can sit for hours). */
	function reset() {
		date = todayLocal(log.tz);
		time = localTime(new Date().toISOString(), log.tz);
		distance = '';
		duration = '';
		shoe = '';
		title = '';
		titleEdited = false;
		tags = '';
		notes = '';
		splits = '';
		race = false;
		moreOpen = false;
		submitting = false;
		shownError = null;
	}

	// WebKit treats an empty date/time as invalid even without `required`, and
	// a blocked submit under a closed disclosure is silent. An empty wall time
	// is meaningless for a run anyway, so a cleared field snaps back to the
	// default the server would use. Read the DOM value, not `date`/`time`:
	// the change event can arrive before the bound state has flushed.
	function repairDate(value: string) {
		if (value === '') date = todayLocal(log.tz);
	}

	function repairTime(value: string) {
		if (value === '') time = localTime(new Date().toISOString(), log.tz);
	}
</script>

<Sheet trigger="Log run" title="Log run" onopen={reset}>
	{#snippet children(close)}
		<form
			method="POST"
			action="?/log"
			class="sheet-form"
			use:enhance={({ cancel }) => {
				// A second submit while the first is in flight would insert a
				// duplicate run: the button is disabled a tick too late.
				if (submitting) {
					cancel();
					return;
				}
				submitting = true;
				shownError = null;
				return async ({ result, update }) => {
					// The write already happened, so success closes before the
					// redirect to the new run: a slow or failed refresh must never
					// strand the modal open over a saved form. A failure stays
					// open with the error in the sticky footer and the typed values.
					if (result.type === 'failure') {
						shownError =
							(result.data as { error?: string } | undefined)?.error ?? 'Could not save the run';
						moreOpen = true;
					} else {
						shownError = null;
					}
					if (result.type === 'redirect' || result.type === 'success') close();
					try {
						await update({ reset: false });
					} finally {
						submitting = false;
					}
				};
			}}
		>
			{#if log.mock}
				<p class="mock-note">
					Mock data: edits live in memory and reset when the dev server restarts
				</p>
			{/if}

			<div class="field-grid">
				<div class="field">
					<label for="{uid}-distance">Distance (km)</label>
					<Input
						id="{uid}-distance"
						name="distance"
						required
						inputmode="decimal"
						autocomplete="off"
						placeholder="7.2"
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
					/>
				</div>

				<div class="field">
					<Select.Root id="{uid}-shoe-select" name="shoe" items={shoeItems} bind:value={shoe}>
						<Select.Label>Shoes</Select.Label>
						<Select.Trigger class="select-trigger">
							{#snippet children({ open })}
								<Select.Value class="select-value" />
								<span class="select-chevron" class:open aria-hidden="true"></span>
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

				<div class="field">
					<label for="{uid}-title">Title</label>
					<Input
						id="{uid}-title"
						name="title"
						maxlength={log.maxTitle}
						placeholder="auto from date and distance"
						bind:value={title}
						oninput={onTitleInput}
					/>
				</div>
			</div>

			<Collapsible.Root class="more" bind:open={moreOpen}>
				<Collapsible.Trigger class="more-trigger">
					Date, time and details
					<span class="more-icon" aria-hidden="true"></span>
				</Collapsible.Trigger>
				<Collapsible.Panel class="more-panel" forceMount>
					<div class="more-body">
						<div class="field-grid">
							<div class="field">
								<label for="{uid}-date">Date</label>
								<Input
									id="{uid}-date"
									name="date"
									type="date"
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
									bind:value={time}
									onblur={(event) => repairTime((event.currentTarget as HTMLInputElement).value)}
								/>
								<span class="hint">in your timezone ({log.tz})</span>
							</div>
						</div>

						<div class="field">
							<label for="{uid}-new-tags">New tags</label>
							<Input
								id="{uid}-new-tags"
								name="new_tags"
								list="{uid}-tag-options"
								placeholder="comma separated, e.g. treadmill"
								bind:value={tags}
							/>
							<span class="hint">{log.maxTags} tags max</span>
							<datalist id="{uid}-tag-options">
								{#each log.tags as tag (tag)}
									<option value={tag}></option>
								{/each}
							</datalist>
						</div>

						<div class="field">
							<label for="{uid}-notes">Notes</label>
							<TextArea
								id="{uid}-notes"
								name="notes"
								rows={3}
								maxlength={log.maxNotes}
								placeholder="how it felt, route, conditions"
								bind:value={notes}
							/>
						</div>

						<div class="field">
							<label for="{uid}-splits">Splits</label>
							<TextArea
								id="{uid}-splits"
								name="splits"
								rows={4}
								placeholder={SPLITS_PLACEHOLDER}
								bind:value={splits}
							/>
						</div>

						<Checkbox.Root
							class="check"
							name="race"
							value="1"
							bind:checked={race}
							aria-label="Race"
						>
							<Checkbox.Indicator class="check-box" aria-hidden="true" forceMount>
								✓
							</Checkbox.Indicator>
							<span>Race</span>
						</Checkbox.Root>
					</div>
				</Collapsible.Panel>
			</Collapsible.Root>

			<footer class="form-foot">
				{#if shownError}
					<p class="error foot-error" role="alert">{shownError}</p>
				{/if}
				<Button.Root type="button" class="cancel" onclick={close}>Cancel</Button.Root>
				<SaveButton {submitting} />
			</footer>
		</form>
	{/snippet}
</Sheet>

<style>
	:global(.more) {
		border-top: var(--border-w) solid var(--border);
		padding-top: var(--sp-3);
	}

	:global(.more-trigger) {
		width: 100%;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		font-size: var(--fs-sm);
		color: var(--fg-muted);
		text-align: left;
		cursor: pointer;
	}

	:global(.more-trigger:hover),
	:global(.more-trigger[data-hovered]) {
		border: 0;
		background: transparent;
		color: var(--fg);
	}

	:global(.more-trigger[data-focus-visible]) {
		border-radius: 6px;
		outline: 1px solid var(--accent-dim);
		outline-offset: 2px;
	}

	:global(.more-icon) {
		font-size: var(--fs-md);
		color: var(--fg-faint);
	}

	:global(.more-icon::before) {
		content: '+';
	}

	:global(.more-trigger[data-open] .more-icon::before) {
		content: '−';
	}

	:global(.more-panel[data-open]) {
		padding-top: var(--sp-4);
	}

	.more-body {
		display: grid;
		gap: var(--sp-4);
	}

	.foot-error {
		flex-basis: 100%;
		margin: 0;
	}
</style>
