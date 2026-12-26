// Finding a school on the map for the system administrator (app/api/admin/bus-school-place, docs/SCHOOL-BUS.md «Where the school is»). What is typed is read in this order:
//   1. coordinates («24.7136, 46.6753») or a long link from Google Maps, Apple Maps or OpenStreetMap: read here, nothing leaves the server (lib/bus-places.ts parsePlaceText);
//   2. otherwise a name («مدرسة الأمل الابتدائية الرياض»), looked up on OpenStreetMap's public search (Nominatim) from the server, Saudi Arabia only, at most one lookup a second.
// Only the words the administrator typed are sent: no child, no account, no school record. The answer is a few places to choose from; the administrator still looks at the map and
// presses save. A lookup that fails or is slow gives an empty list and `unavailable`, and the map, the link and the coordinates keep working.
import {cleanPlaceOf, parsePlaceText} from './bus-places.ts';

export type FoundPlace = {name: string; lat: number; lng: number};
export type PlaceSearch = {from: 'text' | 'search' | 'none'; results: FoundPlace[]; unavailable?: boolean};

export const SEARCH_LIMITS = {minChars: 3, maxChars: 120, results: 6, timeoutMs: 6000, spacingMs: 1100, nameChars: 140} as const;
const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
// The public service asks every program to say who it is.
const AGENT = 'Khotwa-school-management/1.0 (khotwa-ksa.com; administrator place search)';

let lastLookupAt = 0;

type Options = {fetcher?: typeof fetch; nowMs?: () => number; sleep?: (ms: number) => Promise<void>; timeoutMs?: number};

export async function searchPlaces(query: unknown, options: Options = {}): Promise<PlaceSearch> {
  if (typeof query !== 'string') return {from: 'none', results: []};
  const text = query.replace(/\s+/g, ' ').trim().slice(0, SEARCH_LIMITS.maxChars);
  if (text.length < SEARCH_LIMITS.minChars) return {from: 'none', results: []};
  const pasted = parsePlaceText(text);
  if (pasted) return {from: 'text', results: [{name: `${pasted.lat}, ${pasted.lng}`, ...pasted}]};

  const fetcher = options.fetcher ?? fetch;
  const now = options.nowMs ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // One lookup a second at most (the service's rule): a second search that comes sooner waits for its turn.
  const asked = now();
  const turn = Math.max(asked, lastLookupAt + SEARCH_LIMITS.spacingMs);
  lastLookupAt = turn;
  if (turn > asked) await sleep(turn - asked);

  const url = `${ENDPOINT}?${new URLSearchParams({format: 'jsonv2', limit: String(SEARCH_LIMITS.results), countrycodes: 'sa', 'accept-language': 'ar', q: text})}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? SEARCH_LIMITS.timeoutMs);
  try {
    const response = await fetcher(url, {headers: {'User-Agent': AGENT, Accept: 'application/json'}, signal: controller.signal});
    if (!response.ok) return {from: 'search', results: [], unavailable: true};
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return {from: 'search', results: [], unavailable: true};
    const results: FoundPlace[] = [];
    for (const row of rows.slice(0, SEARCH_LIMITS.results * 2)) {
      if (!row || typeof row !== 'object') continue;
      const entry = row as Record<string, unknown>;
      const place = cleanPlaceOf(Number(entry.lat), Number(entry.lon));
      if (!place) continue;
      const name = typeof entry.display_name === 'string' ? entry.display_name.replace(/\s+/g, ' ').trim().slice(0, SEARCH_LIMITS.nameChars) : '';
      if (results.some((item) => item.lat === place.lat && item.lng === place.lng)) continue;
      results.push({name: name || `${place.lat}, ${place.lng}`, ...place});
      if (results.length >= SEARCH_LIMITS.results) break;
    }
    return {from: 'search', results};
  } catch {
    return {from: 'search', results: [], unavailable: true};
  } finally {
    clearTimeout(timer);
  }
}
