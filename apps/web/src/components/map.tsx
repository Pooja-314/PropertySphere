'use client';
import { useEffect, useRef } from 'react';
import type { Map as LMap } from 'leaflet';

export interface Pin { id: string; lat: number; lng: number; label: string; href?: string }

/** OpenStreetMap tiles via Leaflet (free, attribution required by the OSM tile usage policy). */
export function PropertyMap({ pins, center, height = 360 }: { pins: Pin[]; center?: [number, number]; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((L) => {
      if (cancelled || !el.current) return;
      map.current?.remove();
      const c = center ?? (pins[0] ? [pins[0].lat, pins[0].lng] : [30.7333, 76.7794]);
      const m = L.map(el.current).setView(c as [number, number], 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
      pins.forEach((p) => L.circleMarker([p.lat, p.lng], { radius: 8, color: '#17624f', fillColor: '#1f7a68', fillOpacity: 0.8 }).addTo(m).bindPopup(p.href ? `<a href="${p.href}">${p.label.replace(/</g, '&lt;')}</a>` : p.label.replace(/</g, '&lt;')));
      if (pins.length > 1) m.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng])), { padding: [30, 30] });
      map.current = m;
    });
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, [pins, center]);
  return <div ref={el} role="region" aria-label="Map of properties" style={{ height }} className="z-0 w-full overflow-hidden rounded-xl border border-stone-200" />;
}
