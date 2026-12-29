<script lang="ts">
	interface Pt {
		lat: number;
		lon: number;
	}

	let { points, strokeWidth = 1.5 }: { points: Pt[]; strokeWidth?: number } = $props();

	// Normalize the route into a 100x100 box with padding, preserving aspect.
	const path = $derived.by(() => {
		if (points.length < 2) return '';
		const lats = points.map((p) => p.lat);
		const lons = points.map((p) => p.lon);
		const minLat = Math.min(...lats);
		const maxLat = Math.max(...lats);
		const minLon = Math.min(...lons);
		const maxLon = Math.max(...lons);
		// Correct longitude squeeze by latitude (equirectangular approximation).
		const cosLat = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
		const w = Math.max((maxLon - minLon) * cosLat, 1e-9);
		const h = Math.max(maxLat - minLat, 1e-9);
		const pad = 6;
		const scale = (100 - 2 * pad) / Math.max(w, h);
		const ox = pad + (100 - 2 * pad - w * scale) / 2;
		const oy = pad + (100 - 2 * pad - h * scale) / 2;
		return points
			.map((p, i) => {
				const x = ox + (p.lon - minLon) * cosLat * scale;
				const y = 100 - (oy + (p.lat - minLat) * scale); // lat grows upwards
				return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
			})
			.join('');
	});
</script>

{#if path}
	<svg viewBox="0 0 100 100" class="route" role="img" aria-label="route trace">
		<path
			d={path}
			fill="none"
			stroke="var(--accent)"
			stroke-width={strokeWidth}
			stroke-linejoin="round"
			stroke-linecap="round"
			vector-effect="non-scaling-stroke"
		/>
	</svg>
{/if}

<style>
	.route {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
