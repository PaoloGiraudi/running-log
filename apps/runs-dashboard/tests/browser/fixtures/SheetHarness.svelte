<script lang="ts">
	import { Button } from '@human-kit/ui/button';
	import Sheet from '#lib/components/Sheet.svelte';

	let closeCount = $state(0);
</script>

<Sheet trigger="Open test sheet" title="Test sheet" onclose={() => closeCount++}>
	{#snippet children(close)}
		<Button.Root type="button" onclick={close}>Programmatic close</Button.Root>
	{/snippet}
</Sheet>

<p>Close count: {closeCount}</p>
