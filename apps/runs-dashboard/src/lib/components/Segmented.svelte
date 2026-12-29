<script lang="ts">
	import { ToggleGroup } from '@human-kit/ui/toggle-group';

	interface Opt {
		value: string;
		label: string;
	}

	let {
		options,
		value = $bindable(),
		label = 'View',
	}: {
		options: Opt[];
		value: string;
		label?: string;
	} = $props();
</script>

<ToggleGroup.Root
	class="seg"
	selectionMode="single"
	disallowEmptySelection
	aria-label={label}
	value={[value]}
	onChange={(next) => {
		if (next.length > 0) value = String(next[0]);
	}}
>
	{#each options as opt (opt.value)}
		<ToggleGroup.Item value={opt.value} class="seg-item">{opt.label}</ToggleGroup.Item>
	{/each}
</ToggleGroup.Root>

<style>
	:global(.seg) {
		display: inline-flex;
		gap: var(--sp-0);
		padding: var(--sp-0);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface);
	}

	:global(.seg-item) {
		padding: var(--sp-1) var(--sp-3);
		border: none;
		border-radius: var(--radius-pill);
		background: transparent;
		font-size: var(--fs-sm);
		color: var(--fg-muted);
		cursor: pointer;
	}

	:global(.seg-item:hover),
	:global(.seg-item[data-hovered]) {
		border: none;
		background: var(--surface-hover-strong);
		color: var(--fg);
	}

	:global(.seg-item[data-selected]) {
		background: var(--accent-soft);
		color: var(--accent);
	}
</style>
