// Rain in town: NEA's rain gauges and 2-hour forecast, both free on data.gov.sg. Tested in weather.test.mjs.
// Its licence wants the source named and linked on the screen: https://data.gov.sg/open-data-licence
// We ask for the whole island, so where the phone is never leaves the phone.
import { km } from './logic.js?v=a9fa6e32';

const API = 'https://api-open.data.gov.sg/v2/real-time/api/';
const MIN = 60000;
const TOWN = { south: 1.238, north: 1.33, west: 103.768, east: 103.91 };   // the part of Singapore the app draws
const STALE_MIN = 20;    // our choice: a reading arrives 7 to 12 minutes late, so this forgives one that's missing
const REACH_KM = 1.6;    // our choice of how far a gauge speaks for: heavy showers here are only half as alike 1.6 km apart (Zhuang et al., EGU26-4609)
const MAX_MM = 50;       // our choice: more than this in 5 minutes is a broken gauge, not rain

// The rain gauges in town: NEA's number, where it stands, and its street.
// Gauges come and go (Canning Rise only started after 5 November 2026), so check this list again now and then.
const GAUGES = {
  S60: { lat: 1.2504, lng: 103.8275 },     // Artillery Avenue, Sentosa
  S71: { lat: 1.2923, lng: 103.7815 },     // Kent Ridge Road
  S77: { lat: 1.2937, lng: 103.8127 },     // Alexandra Road
  S78: { lat: 1.307, lng: 103.8907 },      // Poole Road
  S79: { lat: 1.3003, lng: 103.8372 },     // Somerset Road
  S90: { lat: 1.3191, lng: 103.8193 },     // Bukit Timah Road
  S92: { lat: 1.2841, lng: 103.7888 },     // South Buona Vista Road
  S108: { lat: 1.2799, lng: 103.8703 },    // Marina Barrage
  S111: { lat: 1.3106, lng: 103.8365 },    // Scotts Road
  S119: { lat: 1.295, lng: 103.8622 },     // Nicoll Highway
  S120: { lat: 1.3087, lng: 103.818 },     // Botanic Garden
  S123: { lat: 1.3214, lng: 103.8577 },    // Towner Road
  S127: { lat: 1.30574, lng: 103.87817 },  // Kallang Practice Track
  S187: { lat: 1.32251, lng: 103.80139 },  // Coronation Road
  S203: { lat: 1.29164, lng: 103.7702 },   // Pasir Panjang Road
  S213: { lat: 1.32427, lng: 103.8097 },   // Coronation Walk
  S214: { lat: 1.29911, lng: 103.88289 },  // Tanjong Rhu
  S215: { lat: 1.31944, lng: 103.88194 },  // Geylang East Central
  S222: { lat: 1.28987, lng: 103.82364 },  // Henderson Road
  S223: { lat: 1.29984, lng: 103.80264 },  // Margaret Drive
  S234: { lat: 1.29426, lng: 103.84856 },  // Canning Rise
  S904: { lat: 1.31622, lng: 103.7837 },   // Holland Grove Road
  S909: { lat: 1.30568, lng: 103.90093 },  // Seraya Road
};

// Our own zones: a name drivers use, its middle, the gauges within reach of that middle, and the NEA forecast area it lies in.
// The middles are nudged a few hundred metres, so that hardly any place in the app falls between two zones.
// NEA gives its forecast areas a name but no borders, so which one fits a zone is our choice too.
const zone = (id, name, lat, lng, gauges, area) => ({ id, name, lat, lng, gauges: gauges.split(' '), area });
const ZONES = [
  zone('orchard', 'Orchard', 1.304, 103.8335, 'S79 S111', 'City'),
  zone('city-hall', 'City Hall & Clarke Quay', 1.2935, 103.8485, 'S234', 'City'),
  zone('little-india', 'Little India', 1.3054, 103.8479, 'S234', 'City'),
  zone('bugis', 'Bugis & Suntec', 1.2975, 103.858, 'S119', 'City'),
  zone('marina-bay', 'Marina Bay', 1.282, 103.864, 'S108', 'City'),
  zone('river-valley', 'River Valley', 1.2935, 103.8343, 'S79 S222', 'City'),
  zone('newton', 'Newton & Novena', 1.3137, 103.8427, 'S111', 'Novena'),
  zone('farrer-park', 'Farrer Park & Balestier', 1.3157, 103.853, 'S123', 'Kallang'),
  zone('kallang', 'Kallang', 1.3035, 103.8765, 'S127 S214', 'Kallang'),
  zone('geylang', 'Geylang & Paya Lebar', 1.315, 103.887, 'S215 S78', 'Geylang'),
  zone('katong', 'Katong & Marine Parade', 1.3045, 103.903, 'S909', 'Marine Parade'),
  zone('tanglin', 'Tanglin', 1.309, 103.8165, 'S120 S90', 'Tanglin'),
  zone('bukit-timah', 'Bukit Timah', 1.3235, 103.8055, 'S187 S213', 'Bukit Timah'),
  zone('holland', 'Holland Village', 1.3129, 103.7971, 'S187 S223', 'Queenstown'),
  zone('buona-vista', 'Buona Vista & Dover', 1.3117, 103.785, 'S904', 'Queenstown'),
  zone('kent-ridge', 'Kent Ridge & one-north', 1.2973, 103.7818, 'S71 S203', 'Queenstown'),
  zone('pasir-panjang', 'Pasir Panjang', 1.28, 103.79, 'S92', 'Queenstown'),
  zone('queenstown', 'Queenstown', 1.296, 103.8065, 'S223 S77', 'Queenstown'),
  zone('tiong-bahru', 'Tiong Bahru', 1.286, 103.8265, 'S222', 'Bukit Merah'),
  zone('sentosa', 'Sentosa', 1.251, 103.826, 'S60', 'Sentosa'),
];
// No gauge close enough to speak for these, so all we have is NEA's forecast. They reach just as far from their middle.
const NO_GAUGE = [
  zone('tanjong-pagar', 'Tanjong Pagar', 1.2766, 103.8458, '', 'City'),
  zone('harbourfront', 'HarbourFront', 1.2653, 103.8223, '', 'Bukit Merah'),
  zone('labrador', 'Labrador & Telok Blangah', 1.2735, 103.805, '', 'Bukit Merah'),
  zone('sentosa-cove', 'Sentosa Cove', 1.2475, 103.8425, '', 'Sentosa'),
  zone('expo', 'Expo', 1.3331, 103.9588, '', 'Tampines'),
];

// A place belongs to the zone with the nearest middle, as long as one of that zone's own gauges is within reach.
const nearest = (zones, p) => zones.reduce((a, b) => km(b, p) < km(a, p) ? b : a);
function zoneOf(p) {
  if (!(p.lat >= TOWN.south && p.lat <= TOWN.north && p.lng >= TOWN.west && p.lng <= TOWN.east)) return null;
  const z = nearest(ZONES, p);
  return z.gauges.some(g => km(GAUGES[g], p) <= REACH_KM) ? z : null;
}
export function zoneAt(lat, lng) {
  const p = { lat, lng }, other = nearest(NO_GAUGE, p), z = zoneOf(p) ?? (km(other, p) <= REACH_KM ? other : null);
  return z ? { id: z.id, name: z.name } : null;
}

// A zone's outline: from its middle in 56 directions to where it ends, found by halving the distance until it's right to a metre.
const outline = z => Array.from({ length: 56 }, (_, i) => {
  const turn = i / 56 * 2 * Math.PI, at = d => ({ lat: z.lat + d * Math.sin(turn) / 110.6, lng: z.lng + d * Math.cos(turn) / 111.3 });
  let inside = 0, outside = 4;
  for (let n = 0; n < 12; n++) { const half = (inside + outside) / 2; if (zoneOf(at(half)) === z) inside = half; else outside = half; }
  const { lat, lng } = at(inside);
  return [lng, lat];
});

const list = v => Array.isArray(v) ? v : [];
// Not too old, and not from the future (5 minutes is fine: a phone's clock can be a little off).
const fresh = (time, now) => time <= now + 5 * MIN && time >= now - STALE_MIN * MIN;
// The World Meteorological Organization's levels, in mm per hour (WMO-No. 8). The Met Service uses the same three words but gives no numbers.
const level = perHour => perHour < 2.5 ? 'light' : perHour < 10 ? 'moderate' : 'heavy';

export function readWeather(rainfall, forecast, now) {
  // Rain: only our gauges, only believable amounts (mm in 5 minutes), only readings that are still fresh. Newest first.
  const readings = list(rainfall?.data?.readings).map(r => ({ time: Date.parse(r?.timestamp),
    mm: new Map(list(r?.data).filter(g => Object.hasOwn(GAUGES, g?.stationId) && typeof g.value === 'number' && g.value >= 0 && g.value <= MAX_MM).map(g => [g.stationId, g.value])) }))
    .filter(r => fresh(r.time, now) && r.mm.size).sort((a, b) => b.time - a.time);
  // A gauge that's missing from the newest reading keeps the amount from the one before it. A dry reading right after a wet one still
  // counts as light rain (our choice): a drizzle doesn't fill the gauge's 0.2 mm bucket every 5 minutes, and rain shouldn't blink on and off.
  const [last, before] = readings, was = g => before?.mm.get(g) ?? 0, heard = g => last?.mm.has(g) || before?.mm.has(g);
  const fell = g => last?.mm.has(g) ? last.mm.get(g) || Math.min(was(g), 0.2) : was(g);
  const wet = ZONES.map(z => ({ z, mm: Math.max(...z.gauges.map(fell)) })).filter(x => x.mm > 0)
    .map(({ z, mm }) => ({ id: z.id, name: z.name, level: level(mm * 12), mm, lat: z.lat, lng: z.lng, shape: z.shape ??= outline(z) }));
  // A silent gauge isn't a dry one. So with nothing wet, we only call it dry when more than half of the zones were heard from (our choice).
  const sure = wet.length > 0 || ZONES.filter(z => z.gauges.some(heard)).length > ZONES.length / 2;

  // Forecast: it runs for 2 hours, so one that ends within the next 3 is good (our choice). A finished one doesn't count.
  const ends = i => Date.parse(i?.valid_period?.end), item = list(forecast?.data?.items).find(i => ends(i) > now && ends(i) <= now + 180 * MIN);
  const words = new Map(list(item?.forecasts).filter(f => typeof f?.forecast === 'string').map(f => [f.area, f.forecast.slice(0, 40)]));
  const soon = [...ZONES, ...NO_GAUGE].filter(z => /rain|shower/i.test(words.get(z.area) ?? '') && !wet.some(w => w.id === z.id))
    .map(z => ({ id: z.id, name: z.name, text: words.get(z.area), until: ends(item) }));

  // zones: [] means dry, null means we can't tell. Then `at` is the moment of this check.
  return sure || words.size ? { at: sure ? last.time : now, zones: sure ? wet : null, soon } : null;
}

// One try each, 8 seconds at most. The app asks again in 5 minutes anyway.
// (AbortSignal.timeout(8000) would be shorter, but an old iPhone on iOS 15 doesn't have it.)
async function get(path) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 8000);
  try {
    const r = await fetch(API + path, { signal: stop.signal });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

// The newest rain reading, and the one 5 minutes before it.
async function lastTwo(now) {
  const newest = await get('rainfall'), time = Date.parse(newest?.data?.readings?.[0]?.timestamp);
  if (!fresh(time, now)) return newest;
  const before = await get(`rainfall?date=${new Date(time + 8 * 60 * MIN - 5 * MIN).toISOString().slice(0, 19)}`);   // it wants Singapore time
  return { data: { readings: [newest, before].flatMap(a => a?.data?.readings ?? []) } };
}
export async function loadWeather(now = Date.now()) {
  const [rainfall, forecast] = await Promise.all([lastTwo(now), get('two-hr-forecast')]);
  return readWeather(rainfall, forecast, now);
}
