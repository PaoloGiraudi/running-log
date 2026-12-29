<script lang="ts">
	import '#lib/styles/tokens.css';
	import '#lib/styles/app.css';
	import { page } from '$app/state';
	import { onNavigate, refreshAll } from '$app/navigation';
	import { Button } from '@human-kit/ui/button';
	import { todayLocal } from '#lib/tz.js';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { children, data }: { children: Snippet; data: LayoutData } = $props();

	const section = $derived.by(() => {
		const path = page.url.pathname;
		if (path === '/') return 'Overview';
		if (path.startsWith('/runs')) return 'Runs';
		if (path.startsWith('/shoes')) return 'Shoes';
		if (path.startsWith('/pbs')) return 'PBs';
		if (path.startsWith('/settings')) return 'Settings';
		return 'Runs';
	});

	const title = $derived(`${section} · ${data.name}`);

	onNavigate((navigation) => {
		if (!document.startViewTransition) return;
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		// A navigation that lands under an open drawer (browser back, a link
		// still reachable behind it) must not replay the page fade.
		if (document.querySelector('[data-drawer-content]')) return;

		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});

	const links: [string, string][] = [
		['/', 'Overview'],
		['/runs', 'Runs'],
		['/shoes', 'Shoes'],
		['/pbs', 'PBs'],
	];

	function isActive(href: string): boolean {
		const p = page.url.pathname;
		return href === '/' ? p === '/' : p.startsWith(href);
	}

	// Older service workers cached pages, so a cached dashboard could still
	// render after logout. Drop all caches and registrations to remove private
	// responses left by those versions before leaving. Navigate directly instead
	// of submitting a form because CSP `form-action 'self'` blocks form
	// submissions whose redirect lands on the cross-origin Cloudflare Access
	// logout endpoint.
	async function clearLocalSession() {
		try {
			if ('caches' in window) {
				const keys = await caches.keys();
				await Promise.all(keys.map((key) => caches.delete(key)));
			}
			if ('serviceWorker' in navigator) {
				const registrations = await navigator.serviceWorker.getRegistrations();
				await Promise.all(registrations.map((registration) => registration.unregister()));
			}
		} catch {
			// Logging out must not depend on storage being available.
		} finally {
			window.location.assign(data.logoutUrl ?? '/');
		}
	}

	// The period views are computed from "today" in the account's timezone.
	// When the tab comes back after the local date has rolled over, re-run the
	// loads so it shows the new day (and any runs synced meanwhile) without a
	// manual reload. The periodic check covers a device that slept through
	// midnight.
	$effect(() => {
		const tz = data.tz;
		let lastDate = todayLocal(tz);
		const sync = () => {
			if (document.visibilityState !== 'visible') return;
			const next = todayLocal(tz);
			if (next !== lastDate) {
				lastDate = next;
				void refreshAll();
			}
		};
		document.addEventListener('visibilitychange', sync);
		window.addEventListener('focus', sync);
		const id = setInterval(sync, 60_000);
		return () => {
			document.removeEventListener('visibilitychange', sync);
			window.removeEventListener('focus', sync);
			clearInterval(id);
		};
	});

	$effect(() => {
		if (!('serviceWorker' in navigator)) return;
		const serviceWorker = navigator.serviceWorker;
		let hadController = serviceWorker.controller !== null;
		const reloadOnControllerChange = () => {
			if (!hadController) {
				hadController = true;
				return;
			}
			window.location.reload();
		};

		serviceWorker.addEventListener('controllerchange', reloadOnControllerChange);
		return () => {
			serviceWorker.removeEventListener('controllerchange', reloadOnControllerChange);
		};
	});
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<div class="atmosphere" aria-hidden="true"></div>

<header class="top">
	<a class="brand" href="/">
		<span class="mark" aria-hidden="true"></span>
		<span>{data.name}</span>
		<span class="brand-tail">/ runs</span>
	</a>
	<nav>
		{#each links as [href, label] (href)}
			<a {href} class:active={isActive(href)}>{label}</a>
		{/each}
		<a href="/settings" class:active={isActive('/settings')}>Settings</a>
		<Button.Root type="button" class="logout" onclick={clearLocalSession}>Logout</Button.Root>
	</nav>
</header>

<main>
	{@render children()}
</main>

<style>
	main {
		position: relative;
		z-index: 1;
	}

	.top {
		position: sticky;
		top: 0;
		z-index: 40;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-4);
		flex-wrap: wrap;
		min-height: var(--topbar-h);
		padding: calc(var(--sp-2) + env(safe-area-inset-top)) clamp(1rem, 3.5vw, 2.25rem) var(--sp-2);
		border-bottom: var(--border-w) solid var(--border);
		background: var(--surface-solid);
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-2);
		font-family: var(--font-display);
		font-size: 1.12rem;
		font-weight: var(--weight-regular);
		letter-spacing: var(--tracking-tight);
		color: var(--fg);
	}

	.brand:hover {
		text-decoration: none;
	}

	.mark {
		width: var(--sp-2);
		height: var(--sp-2);
		border-radius: 50%;
		background: var(--accent);
	}

	.brand-tail {
		color: var(--fg-faint);
	}

	nav {
		display: flex;
		align-items: center;
		gap: var(--sp-0);
		font-size: var(--fs-sm);
	}

	nav a,
	:global(.logout) {
		padding: var(--sp-1) var(--sp-3);
		border-radius: var(--radius-pill);
		color: var(--fg-muted);
		transition:
			background var(--t-fast),
			color var(--t-fast);
	}

	nav a:hover,
	:global(.logout:hover) {
		color: var(--fg);
		text-decoration: none;
		background: var(--surface-hover-strong);
	}

	nav a.active {
		color: var(--accent);
		background: var(--accent-soft);
	}

	:global(.logout) {
		border: none;
		background: none;
		font-size: var(--fs-sm);
		color: var(--fg-faint);
	}

	@media (max-width: 560px) {
		.top {
			justify-content: center;
			padding-block: var(--sp-2);
		}

		nav {
			gap: 0;
			justify-content: center;
			flex-wrap: wrap;
		}

		nav a,
		:global(.logout) {
			padding-inline: var(--sp-2);
		}
	}
</style>
