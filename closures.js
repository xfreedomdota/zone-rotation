// Planned road closures from official notices. tools/closures.py makes closures.json from what's typed into tools/closures/.
// Pure functions, tested in closures.test.mjs. Times in the file are Singapore time, like "2026-12-31T18:00".
import { sgDate, fmt } from './logic.js?v=ee58594d';

const SOON = 2 * 3600000;   // a road that closes within two hours is already drawn, but dashed (a guess). So is one with only some lanes closed
const time = s => /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s) ? new Date(`${s}:00+08:00`) : new Date(NaN);
const words = s => typeof s === 'string' && s.trim() ? s.trim().slice(0, 80) : undefined;
const spot = p => Array.isArray(p) && Math.abs(p[0] - 1.3) < 0.2 && Math.abs(p[1] - 103.85) < 0.3;
const area = v => Array.isArray(v) && spot(v) && spot(v.slice(2)) && v[0] < v[2] && v[1] < v[3] ? v.slice(0, 4) : undefined;   // [south, west, north, east]

// Only what the app can draw gets through, so one bad entry can't break it.
export function cleanClosures(raw) {
  return (Array.isArray(raw?.notices) ? raw.notices : []).flatMap(n => {
    const roads = (Array.isArray(n?.roads) ? n.roads : []).map(r => ({ name: words(r?.name), part: words(r?.part), minor: r?.minor === true, lanes: time(r?.lanes), from: time(r?.from), to: time(r?.to),
      lines: (Array.isArray(r?.lines) ? r.lines : []).filter(l => Array.isArray(l) && l.length > 1 && l.every(p => Array.isArray(p) && spot([p[1], p[0]]))) }))
      .filter(r => r.name && (r.from < r.to || r.lanes < r.to));   // without "from" only some lanes close
    const whole = roads.filter(r => r.from < r.to);
    if (!words(n?.id) || !words(n?.name) || !spot(n?.at) || !whole.length) return [];
    return [{ id: words(n.id), name: words(n.name), why: words(n.why), lat: n.at[0], lng: n.at[1], view: area(n.view), roads, from: new Date(Math.min(...whole.map(r => r.from))), to: new Date(Math.max(...whole.map(r => r.to))) }];
  });
}

// "Esplanade Drive" when all its parts are closed, "Esplanade Drive (towards Fullerton Road)" when it's only that part, or when the notice has no other part.
function names(some, all) {
  const out = [];
  for (const r of some) {
    if (r.minor) continue;
    const parts = new Set(all.filter(x => x.name === r.name).map(x => x.part)), whole = parts.size > 1 && all.every(x => x.name !== r.name || some.includes(x)), text = whole || !r.part ? r.name : `${r.name} (${r.part})`;
    if (!out.includes(text)) out.push(text);
  }
  return out;
}

const span = n => `${fmt(n.from)} to ${fmt(n.to)}`;

// What the map draws, until a road is open again. on: closed now. The others are still open: they close later, or only some lanes are closed.
const drawn = (roads, now) => roads.filter(r => now < r.to).flatMap(r => r.lines.map(line => ({ line, on: r.from <= now })));
export const everyLine = (notice, now) => drawn(notice.roads, now);   // for a notice you tapped: also the roads that close much later

// What's closed today, one entry per notice. `now`, `lanes` (only some lanes) and `next` are the names, `lines` is what the map draws.
export function closuresNow(notices, now) {
  return notices.filter(n => now < n.to && sgDate(n.from) <= sgDate(now)).map(n => {
    const shut = n.roads.filter(r => r.from <= now && now < r.to), later = n.roads.filter(r => r.from > now);
    const at = Math.min(...later.map(r => r.from)), then = later.filter(r => +r.from === at);
    return { id: n.id, name: n.name, why: n.why, lat: n.lat, lng: n.lng, view: n.view, when: span(n), now: names(shut, n.roads), lanes: names(n.roads.filter(r => r.lanes <= now && now < r.to && !shut.includes(r)), n.roads),
      next: then.length ? { at: fmt(new Date(at)), roads: names(then, [...then, ...later.filter(r => +r.from !== at)]) } : null,
      lines: drawn(n.roads.filter(r => r.from - now <= SOON || r.lanes <= now), now) };
  });
}

// For the list of the next days: the notices that start on this day.
export const closuresOn = (notices, day) => notices.filter(n => sgDate(n.from) === day).map(n => ({ id: n.id, name: n.name, why: n.why, lat: n.lat, lng: n.lng, view: n.view, when: span(n) }));
