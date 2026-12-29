<script lang="ts">
	import 'leaflet/dist/leaflet.css';

	interface Pt {
		lat: number;
		lon: number;
	}

	let { points }: { points: Pt[] } = $props();

	let el: HTMLDivElement | undefined = $state();

	$effect(() => {
		if (!el || !points.length) return;
		let disposed = false;
		let map: import('leaflet').Map | undefined;

		const desktop = window.matchMedia('(min-width: 901px)');

		import('leaflet').then((L) => {
			if (disposed || !el || points.length < 2) return;

			map = L.map(el, {
				zoomControl: false,
				scrollWheelZoom: true,
				touchZoom: true,
				dragging: true,
				doubleClickZoom: true,
				wheelDebounceTime: 60,
				wheelPxPerZoomLevel: 90,
				preferCanvas: true,
			});
			if (desktop.matches) L.control.zoom({ position: 'topright' }).addTo(map);

			L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
				maxZoom: 19,
				attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
			}).addTo(map);

			const latlngs = points.map((p) => [p.lat, p.lon] as [number, number]);

			// The line and its halo come from the theme tokens, so the route
			// stays legible on the dark tiles without a second palette.
			const styles = getComputedStyle(el);
			const token = (name: string, fallback: string) =>
				styles.getPropertyValue(name).trim() || fallback;
			const bg = token('--bg', '#000');
			const accent = token('--accent', '#9ec5e8');
			const accentDim = token('--accent-dim', '#7e9bb8');

			// A dark casing under the line separates the route from the tiles,
			// then the accent line carries the theme through the page.
			L.polyline(latlngs, {
				color: bg,
				weight: 9,
				opacity: 0.85,
				lineCap: 'round',
				lineJoin: 'round',
			}).addTo(map);
			const line = L.polyline(latlngs, {
				color: accent,
				weight: 3.5,
				opacity: 0.95,
				lineCap: 'round',
				lineJoin: 'round',
			}).addTo(map);

			L.circleMarker(latlngs[0], {
				radius: 5.5,
				color: bg,
				weight: 2.5,
				fillColor: accentDim,
				fillOpacity: 1,
			}).addTo(map);
			L.circleMarker(latlngs[latlngs.length - 1], {
				radius: 5.5,
				color: bg,
				weight: 2.5,
				fillColor: accent,
				fillOpacity: 1,
			}).addTo(map);

			map.fitBounds(
				line.getBounds(),
				desktop.matches
					? { paddingTopLeft: [112, 56], paddingBottomRight: [44, 44] }
					: { paddingTopLeft: [38, 104], paddingBottomRight: [34, 34] },
			);

			requestAnimationFrame(() => map?.invalidateSize());
		});

		return () => {
			disposed = true;
			map?.remove();
			map = undefined;
		};
	});
</script>

<div bind:this={el} class="map" aria-label="route map"></div>

<style>
	.map {
		height: 100%;
		width: 100%;
		background: transparent;
	}

	/* Keep Leaflet chrome quiet and glassy on the light map. */
	.map :global(.leaflet-container) {
		background: transparent;
		font-family: var(--font-sans);
	}

	/* Invert the standard OSM palette into a dark map; the route sits in the
	   overlay pane, so its accent line keeps full saturation. */
	.map :global(.leaflet-tile-pane) {
		filter: invert(1) hue-rotate(180deg) brightness(0.78) contrast(1.08) saturate(0.4);
	}

	.map :global(.leaflet-control-attribution) {
		background: var(--bg-hover);
		color: var(--fg-faint);
		font-size: var(--fs-xs);
		border-radius: 8px 0 0;
		padding: var(--sp-1) var(--sp-2);
	}

	.map :global(.leaflet-control-attribution a) {
		color: var(--fg-muted);
	}

	.map :global(.leaflet-bar) {
		border: 1px solid var(--border);
		border-radius: 12px;
		overflow: hidden;
	}

	.map :global(.leaflet-bar a) {
		background: var(--surface-solid);
		color: var(--fg);
		border-color: var(--border);
	}

	.map :global(.leaflet-bar a:hover) {
		background: var(--surface-hover-strong);
		color: var(--accent);
	}
</style>
