<script lang="ts">
	let { title, meta }: { title: string; meta?: string } = $props();
</script>

<header class="page-head">
	<h1>{title}</h1>
	{#if meta}<p class="page-meta">{meta}</p>{/if}
</header>

<style>
	.page-head {
		display: flex;
		align-items: baseline;
		gap: var(--sp-3);
		margin-bottom: var(--sp-5);
	}

	h1 {
		font-size: var(--fs-display);
		font-weight: var(--weight-light);
		letter-spacing: var(--tracking-display);
		line-height: 1;
	}

	.page-meta {
		font-size: var(--fs-sm);
		color: var(--fg-faint);
	}

	@media (max-width: 560px) {
		.page-head {
			flex-direction: column;
			gap: var(--sp-1);
		}
	}
</style>
