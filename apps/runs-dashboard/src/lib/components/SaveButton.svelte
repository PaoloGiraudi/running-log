<script lang="ts">
	import { Button } from '@human-kit/ui/button';

	/** Own component so `submitting` stays out of the sheet's template
	 * effect, which also re-applies every input's `value` from props. */
	let { submitting }: { submitting: boolean } = $props();
</script>

<Button.Root type="submit" class="primary btn-primary" pending={submitting}>
	{submitting ? 'Saving' : 'Save'}
</Button.Root>
