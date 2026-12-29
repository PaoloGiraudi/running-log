<script lang="ts">
	import { Button } from '@human-kit/ui/button';
	import type { Snippet } from 'svelte';

	let {
		label,
		disabled = false,
		onclick,
		children,
	}: {
		label: string;
		disabled?: boolean;
		onclick: () => void;
		children: Snippet;
	} = $props();
</script>

<Button.Root type="button" class="icon-btn" aria-label={label} {disabled} {onclick}>
	{@render children()}
</Button.Root>

<style>
	:global(.icon-btn) {
		display: grid;
		place-items: center;
		width: var(--icon-btn);
		height: var(--icon-btn);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--fg-faint);
	}

	:global(.icon-btn:hover),
	:global(.icon-btn[data-hovered]) {
		border: 0;
		background: var(--accent-soft);
		color: var(--accent);
	}

	:global(.icon-btn[data-disabled]) {
		opacity: 0.3;
		cursor: default;
	}

	:global(.icon-btn svg) {
		display: block;
	}
</style>
