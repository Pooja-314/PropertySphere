import { config } from '../lib/config';
import { fetchJson } from './http';

/** OpenStreetMap Nominatim geocoder (public, no key; usage policy requires a UA and low volume). */
export async function geocode(q: string): Promise<{ lat: number; lng: number; displayName: string } | null> {
  const url = `${config.NOMINATIM_URL}/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
  const rows = await fetchJson<Array<{ lat: string; lon: string; display_name: string }>>('nominatim', url, { headers: { 'user-agent': 'PropertySphere/1.0 (demo)' }, timeoutMs: 4000, retries: 1 });
  return rows[0] ? { lat: Number(rows[0].lat), lng: Number(rows[0].lon), displayName: rows[0].display_name } : null;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(a));
}
