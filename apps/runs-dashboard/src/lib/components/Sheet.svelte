<script lang="ts">
	import { Drawer, type DrawerSide } from '@human-kit/ui/drawer';
	import type { Snippet } from 'svelte';

	/**
	 * The app's modal surface built on @human-kit/ui Drawer: placed on the
	 * right on desktop and at the bottom on phones. The primitive owns the
	 * drag gesture, snap/dismiss motion, modality, focus trap, scroll lock
	 * and keyboard handling; this component supplies the app's chrome.
	 */
	let {
		trigger,
		title,
		compact = false,
		onopen,
		onclose,
		children: content,
	}: {
		trigger: string;
		title: string;
		compact?: boolean;
		/** Caller-side setup when the sheet starts presenting (fresh defaults). */
		onopen?: () => void;
		/** Caller-side cleanup when the sheet closes. */
		onclose?: () => void;
		children: Snippet<[() => void]>;
	} = $props();

	let open = $state(false);
	let side = $state<DrawerSide>('bottom');
	let headEl = $state<HTMLElement | null>(null);

	// The drawer fixes the side per state; swap it at the same breakpoint the
	// CSS uses, so the axis and the dismiss gesture follow.
	$effect(() => {
		const query = window.matchMedia('(max-width: 720px)');
		const sync = () => (side = query.matches ? 'bottom' : 'right');
		sync();
		query.addEventListener('change', sync);
		return () => query.removeEventListener('change', sync);
	});

	// `onclose` runs after the close transition has painted the panel out, so
	// caller cleanup (resetting a form) never flashes inside the sliding sheet.
	let closeTimer: ReturnType<typeof setTimeout> | undefined;

	function handleOpenChange(next: boolean) {
		if (next) {
			clearTimeout(closeTimer);
			closeTimer = undefined;
			onopen?.();
		} else {
			clearTimeout(closeTimer);
			closeTimer = setTimeout(() => {
				closeTimer = undefined;
				// A quick reopen clears the timer; keep this guard for a late
				// close callback so it can never reset a form that is open again.
				if (!open) onclose?.();
			}, 320);
		}
	}

	$effect(() => () => clearTimeout(closeTimer));
</script>

<Drawer.VirtualKeyboardProvider>
	<Drawer.Root bind:open {side} onOpenChange={handleOpenChange}>
		{#snippet children({ close })}
			<Drawer.Trigger class={compact ? 'sheet-trigger compact' : 'sheet-trigger'}>
				{trigger}
			</Drawer.Trigger>

			<Drawer.Portal>
				<Drawer.Overlay class="sheet-backdrop" />
				<Drawer.Content class="panel sheet-content" initialFocus={() => headEl}>
					<div class="grip" aria-hidden="true"></div>
					<header class="sheet-head" bind:this={headEl} tabindex="-1">
						<Drawer.Title class="sheet-title">{title}</Drawer.Title>
						<Drawer.Close class="icon-btn sheet-close" aria-label="Close">
							<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
								<path
									d="M4 4l8 8M12 4l-8 8"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-linecap="round"
								/>
							</svg>
						</Drawer.Close>
					</header>

					<Drawer.Body class="panel-body">
						{@render content(close)}
					</Drawer.Body>
				</Drawer.Content>
			</Drawer.Portal>
		{/snippet}
	</Drawer.Root>
</Drawer.VirtualKeyboardProvider>

<style>
	/* All sheet chrome lives here once. The panel and the primitive's parts are
	 * classes handed to components, so their rules are global. The body is
	 * caller markup (snippet), so its rules are global too. */

	:global(.sheet-trigger) {
		display: inline-flex;
		align-items: center;
		min-height: 2.5rem;
		padding: var(--sp-2) var(--sp-4);
		border: var(--border-w) solid var(--border);
		border-radius: var(--radius-pill);
		background: var(--surface);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
	}

	:global(.sheet-trigger:hover),
	:global(.sheet-trigger[data-hovered]) {
		border-color: var(--accent-dim);
		background: var(--surface-solid);
		color: var(--accent);
	}

	:global(.sheet-trigger.compact) {
		min-height: 1.75rem;
		padding: var(--sp-1) var(--sp-3);
		border-color: transparent;
		background: transparent;
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	:global(.sheet-trigger.compact:hover),
	:global(.sheet-trigger.compact[data-hovered]) {
		border-color: transparent;
		background: var(--surface-hover-strong);
		color: var(--accent);
	}

	:global(.sheet-backdrop) {
		background: rgb(0 0 0 / calc(0.72 * (1 - var(--drawer-swipe-progress, 0))));
		backdrop-filter: blur(3px);
		transition: opacity 300ms cubic-bezier(0.2, 0, 0, 1);
	}

	:global(.sheet-backdrop[data-state='closed']),
	:global(.sheet-backdrop[data-starting-style]) {
		opacity: 0;
	}

	:global(.sheet-backdrop[data-swiping]) {
		transition: none;
	}

	:global(.sheet-content.panel) {
		position: relative;
		display: flex;
		flex-direction: column;
		border: 0;
		border-radius: 0;
		background: var(--surface-solid);
		transition: translate 300ms cubic-bezier(0.2, 0, 0, 1);
	}

	:global(.sheet-content[data-side='right']) {
		width: min(36rem, 100vw);
		height: 100%;
		border-left: var(--border-w) solid var(--border-strong);
		box-shadow: var(--shadow-sheet-x);
		translate: calc(var(--drawer-swipe-movement-x, 0px) + var(--drawer-closed, 0px)) 0;
	}

	:global(.sheet-content[data-side='bottom']) {
		width: 100%;
		height: auto;
		max-height: calc(100dvh - 1rem);
		border-top: var(--border-w) solid var(--border-strong);
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		box-shadow: var(--shadow-sheet-y);
		translate: 0 calc(var(--drawer-swipe-movement-y, 0px) + var(--drawer-closed, 0px));
	}

	:global(.sheet-content[data-state='closed']),
	:global(.sheet-content[data-starting-style]) {
		--drawer-closed: 100%;
	}

	:global(.sheet-content[data-swiping]) {
		transition: none;
	}

	.grip {
		display: none;
		flex: none;
	}

	.sheet-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-4);
		flex: none;
		padding: var(--sp-3) var(--sp-4);
		border-bottom: var(--border-w) solid var(--border);
		background: var(--surface-solid);
		outline: none;
	}

	:global(.sheet-head .sheet-title) {
		margin: 0;
		font-family: var(--font-display);
		font-size: var(--fs-lg);
		font-weight: var(--weight-regular);
		letter-spacing: var(--tracking-tight);
		color: var(--fg);
	}

	:global(.sheet-head .sheet-close) {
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

	:global(.sheet-head .sheet-close:hover),
	:global(.sheet-head .sheet-close[data-hovered]) {
		border: 0;
		background: var(--accent-soft);
		color: var(--accent);
	}

	:global(.sheet-content .panel-body) {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	:global(.panel .sheet-form) {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		gap: var(--sp-4);
		padding: var(--sp-4) var(--sp-4) 0;
	}

	/* Checkboxes and radios keep their native size; only fields and buttons get
	 * the 44px touch target. */
	:global(.panel .sheet-form input:not([type='checkbox']):not([type='radio'])),
	:global(.panel .sheet-form textarea) {
		min-height: 2.75rem;
	}

	:global(.panel .sheet-form textarea) {
		min-height: 5.5rem;
	}

	:global(.panel .sheet-form .select-trigger),
	:global(.panel .sheet-form button) {
		min-height: 2.75rem;
	}

	:global(.panel .form-foot) {
		position: sticky;
		bottom: 0;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--sp-2);
		flex-wrap: wrap;
		margin: auto calc(-1 * var(--sp-4)) 0;
		padding: var(--sp-3) var(--sp-4);
		border-top: var(--border-w) solid var(--border);
		background: var(--bg);
	}

	:global(.panel .check) {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-2);
		font-size: var(--fs-sm);
		color: var(--fg-muted);
		cursor: pointer;
	}

	:global(.panel .check-box) {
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

	:global(.panel .check[data-checked] .check-box) {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--on-accent);
	}

	:global(.panel .hint) {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	:global(.panel .cancel) {
		border-color: transparent;
		background: transparent;
		color: var(--fg-muted);
	}

	:global(.panel .cancel:hover),
	:global(.panel .cancel[data-hovered]) {
		border-color: transparent;
		background: var(--surface-hover-strong);
		color: var(--fg);
	}

	:global(.panel .primary) {
		padding-inline: var(--sp-5);
	}

	:global(.panel .field-grid) {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-items: start;
		gap: var(--sp-4);
	}

	:global(.panel .field) {
		display: grid;
		align-content: start;
		align-items: start;
		gap: var(--sp-2);
	}

	:global(.panel .field > label),
	:global(.panel .field [data-select-label]),
	:global(.panel .field-label) {
		font-size: var(--fs-xs);
		font-weight: var(--weight-medium);
		color: var(--fg-faint);
	}

	:global(.panel .select-trigger) {
		width: 100%;
		border-color: var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--fg-muted);
	}

	:global(.panel .mock-note) {
		font-size: var(--fs-xs);
		color: var(--fg-faint);
	}

	:global(.panel .error) {
		font-size: var(--fs-sm);
		color: var(--err);
	}

	@media (max-width: 720px) {
		.grip {
			display: block;
			flex: none;
			width: 2.25rem;
			height: 0.3125rem;
			margin: var(--sp-2) auto 0;
			border-radius: var(--radius-pill);
			background: var(--border-strong);
		}

		.sheet-head {
			padding-top: var(--sp-4);
		}

		/* The footer owns the home-indicator and keyboard insets, so the black
		   bar reaches the bottom edge instead of exposing the panel behind it. */
		:global(.panel .form-foot) {
			padding-bottom: calc(
				var(--sp-3) + max(env(safe-area-inset-bottom, 0px), var(--drawer-keyboard-inset, 0px))
			);
		}

		:global(.panel .field-grid) {
			grid-template-columns: 1fr;
		}
	}
</style>
