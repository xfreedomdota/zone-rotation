// Pure helpers for the screen around the map. No page, no GPS. Tested in screen-logic.test.mjs.
import { km, fmt } from './logic.js?v=8dd5d106';

export const KINDS = ['club', 'bar', 'food', 'mall', 'hotel', 'condo', 'landmark', 'caltex', 'nightlife'];   // the kinds of place in town/places.json. The town counts them in this order too
export const TYPES = ['event', ...KINDS, 'road', 'rain', 'number'];                    // everything the filter can switch on or off

// Keeps "11 pm", "4 min", "25 Dec" and "48–52" on one line, and never breaks a word at its hyphen.
export const tidy = text => String(text)
  .replace(/(\d)[ \u202f](?=(?:am|pm|min|km|m|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b)/g, '$1\u00a0')
  .replace(/([\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, '$1\u2011')
  .replace(/(\d)\u2013(?=\d)/g, '$1\u2013\u2060');

// Only places the lists and the map can use get through. Unknown extra fields are left alone for the map.
export function cleanPlaces(raw) {
  const words = v => typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : undefined;
  return (Array.isArray(raw) ? raw : [])
    .filter(p => p && KINDS.includes(p.kind) && words(p.name) && Array.isArray(p.at) && p.at.every(Number.isFinite) && Math.abs(p.at[0] - 103.85) < 0.3 && Math.abs(p.at[1] - 1.3) < 0.2)
    .map(p => ({ ...p, name: words(p.name), no: words(String(p.no ?? '')), street: words(p.street), type: words(p.type), closed: words(p.closed), short: words(p.short),   // short: what the map says, "Caltex" for "Caltex Whitley"
      in: words(p.in), open: spans(p.open), rank: [0, 1, 2, 3].includes(p.rank) ? p.rank : 3, high: p.high > 0 ? Math.min(p.high, 400) : 0 }));
}

/* ---------- open or closed ---------- */

// `open` says when a place is open, as minutes of the week: [from, to, from, to, …], counted from Monday 00:00. The last one may end on Monday morning. Without it, it's always open.
// The build tool makes these from tools/places/hours.json. `about` means the hours are an estimate.
const WEEK = 7 * 1440;
const spans = o => Array.isArray(o) && o.length > 1 && o.length % 2 === 0 && o.every((m, i) => Number.isFinite(m) && m >= 0 && m <= 2 * WEEK && (!i || m > o[i - 1])) ? o : undefined;
export const weekMinute = t => (Math.floor(+t / 60000) + 480 + 3 * 1440) % WEEK;   // in Singapore. 1 January 1970, where a computer starts counting, was a Thursday
const until = (open, m) => { for (let i = 0; i < open.length; i += 2) for (const at of [m, m + WEEK]) if (at >= open[i] && at < open[i + 1]) return open[i + 1] - at; return 0; };   // how many minutes it stays open
export const isOpen = (p, m) => !p.open || until(p.open, m) > 0;
// A closing notice, like "until 2 Jan 2027", counts until its date has passed.
const shut = (p, t) => { const last = /^until (\d{1,2} \w{3,9} \d{4})$/i.exec(p.closed ?? ''); return !!p.closed && !(last && +new Date(`${last[1]} 23:59 GMT+0800`) < +t); };
export const openNow = (p, t) => isOpen(p, weekMinute(t)) && !shut(p, t);
// "Until 2 am", "Opens 6 pm", "Opens Tue 6 pm". Nothing for what's always open.
export function hoursText(p, t) {
  if (!p.open) return '';
  const m = weekMinute(t), left = until(p.open, m), about = p.about ? 'about ' : '', clock = add => fmt(new Date(Math.floor(+t / 60000 + add) * 60000));
  if (left) return `Until ${about}${clock(left)}`;
  const wait = Math.min(...p.open.filter((_, i) => i % 2 === 0).map(from => (from - m + 2 * WEEK) % WEEK)), days = Math.floor((m % 1440 + wait) / 1440);
  const day = days === 0 ? '' : days === 1 ? 'tomorrow ' : `${new Date(+t + wait * 60000).toLocaleDateString('en-SG', { weekday: 'short', timeZone: 'Asia/Singapore' })} `;
  return `Opens ${day}${about}${clock(wait)}`;
}

// "Luma 41" stands at number 41: its name says so already, so the number isn't added again.
export const saysNumber = (name, no) => [...name.split(' '), ...name.split(/\D+/)].includes(no);

// The types someone switched off last time. Anything else is on. Nightlife starts switched off: it's there for who looks for it, but it isn't highlighted.
// `before` is what the app remembered until 26 December 2026, when Nightlife didn't exist yet.
export const cleanOff = (raw, before) => new Set((Array.isArray(raw) ? raw : [...(Array.isArray(before) ? before : []), 'nightlife']).filter(k => TYPES.includes(k)));

// Nearest first, or A to Z while we don't know where you are.
export const sorted = (list, me) => me
  ? list.map(p => ({ ...p, km: km(me, p) })).sort((a, b) => a.km - b.km)
  : [...list].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

export const farText = d => d < 0.975 ? `${Math.max(1, Math.round(d * 20)) * 50} m` : d < 9.95 ? `${d.toFixed(1)} km` : `${Math.round(d)} km`;

// The small line under a place: "252 North Bridge Road", or "Raffles Hotel, 1 Beach Road" for a bar in a hotel. A closing notice disappears once its date has passed.
const SORT = { hawker: 'hawker centre', street: 'bar street' };
export function placeText(p, now) {
  const address = p.no ? p.street ? `${p.no} ${p.street}` : `Block ${p.no}` : p.street !== p.name && p.street;
  const where = [p.in, address, SORT[p.type]].filter(Boolean).join(', '), closed = shut(p, now);
  return { where: where && where[0].toUpperCase() + where.slice(1), closed: closed ? `Closed ${p.closed}` : '', hours: closed ? '' : hoursText(p, now), open: openNow(p, now) };
}

// Rain from weather.js. `at` becomes a plain time, and zones the map couldn't draw are dropped.
// zones: null means the rain gauges can't be read right now, which is not the same as dry.
export function cleanRain(raw) {
  const at = +new Date(raw?.at ?? NaN), real = list => (Array.isArray(list) ? list : []).filter(z => z && typeof z.name === 'string' && z.name);
  if (!Number.isFinite(at)) return null;
  return { at, zones: Array.isArray(raw.zones) ? real(raw.zones).filter(z => Number.isFinite(z.lat) && Number.isFinite(z.lng) && Array.isArray(z.shape) && z.shape.length > 2) : null,
    soon: real(raw.soon).filter(z => +new Date(z.until) > at) };
}

const LINE = 40;   // letters that fit on one line of a 390 px phone, next to the rain icon
const HALF = 10;   // about half of the zones in weather.js
const fit = (lines, room = LINE) => lines.find(l => l.length <= room) ?? lines[lines.length - 1];
// The same sentence from long to short: "…Bugis & Suntec, Kallang", "…Bugis, Kallang", "…Bugis and 1 more".
function named(start, zones) {
  const say = (z, name) => name + (z.level === 'heavy' ? ' (heavy)' : ''), short = zones.map(z => say(z, z.name.split(' & ')[0]));
  return [zones.map(z => say(z, z.name)).join(', '), ...short.map((_, i) => short.slice(0, short.length - i).join(', ') + (i ? ` and ${i} more` : ''))].map(names => start + names);
}
function rainNow(zones, here) {
  const mine = zones.find(z => z.id === here), rest = zones.filter(z => z !== mine), most = zones.length > HALF;
  if (!mine) return most ? 'Raining in most of town' : fit([...named('Raining now: ', zones), ...named('Raining: ', zones)]);
  const heavy = mine.level === 'heavy', start = heavy ? 'Heavy rain here' : 'Raining here', full = `${start} in ${mine.name}`, also = heavy ? ', rain in ' : ', also ';   // only here is it sure to be heavy
  if (most) return start + (heavy ? ', rain in most of town' : ' and in most of town');
  return rest.length ? fit([...named(full + also, rest), ...named(start + also, rest), `${start}${heavy ? ', rain' : ' and'} in ${rest.length} more zone${rest.length === 1 ? '' : 's'}`]) : fit([full, start]);
}
// NEA's forecast looks two hours ahead. Under a line that says where it's raining now, "Within 2 hours: Kallang" is enough.
function rainLater(zones, here, wet) {
  const rest = zones.filter(z => z.id !== here), mine = rest.length < zones.length, few = zones.length < 4, start = wet ? 'Within 2 hours: ' : 'Rain within 2 hours: ', own = 'Rain here within 2 hours', room = wet ? LINE : 2 * LINE - 10;
  if (zones.length > HALF) return `${start}${mine ? 'here and ' : ''}most of town`;
  if (!mine) return fit([...(few ? named(start, zones) : []), `${start}${zones.length}${wet ? ' more' : ''} zones`], room);
  return rest.length ? fit([...(few ? named(`${own}, also `, rest) : []), `${own} and in ${rest.length} more zones`, `${own} and in ${rest.length} more`], room) : own;
}
// One line for now and one for the next two hours, your own zone first. If it's dry now, the forecast may use both lines.
export function rainText({ zones, soon }, me, here) {
  const wet = sorted(zones ?? [], me), next = soon.filter(s => !wet.some(z => z.id === s.id));
  return { nearest: wet[0], now: wet.length ? rainNow(wet, here) : '', soon: next.length ? rainLater(next, here, wet.length > 0) : '' };
}

// You let go of the list while pulling it off the map. Does it go? A quick flick decides, otherwise which end is nearer. `at` is how far it's off already, `all` is the whole way,
// `speed` is in pixels per millisecond, and `was` says where it started. It takes a bit less than half of the way to change that.
export const slidesOff = ({ at, all, speed, was }) => Math.abs(speed) > 0.5 ? speed > 0 : at > all * (was ? 0.6 : 0.4);

// Search: every word typed must be somewhere in the text, in any order. Capitals, accents and dots don't matter.
// Short forms people say work too: "mbs" finds Marina Bay Sands.
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function finder(typed) {
  const want = plain(typed).split(' ').filter(Boolean);
  return (name, rest = '') => {
    const has = plain(`${name} ${rest}`), short = plain(name).split(' ').map(w => w[0]).join('');
    return want.every(w => has.includes(w) || w === short);
  };
}

/* ---------- planned road closures, one notice from closuresNow() in closures.js ---------- */

function some(roads) {   // at most three names, without the part in brackets
  const names = [...new Set(roads.map(r => r.replace(/ \([^)]*\)$/, '')))], more = names.length - 3;
  return names.slice(0, 3).join(', ') + (more > 0 ? ` and ${more} more` : '');
}
// "Collyer Quay (towards Marina Boulevard)" is long, so the box says "Collyer Quay (part)". The map shows which part.
const all = roads => [...new Set(roads.map(r => r.replace(/ \([^)]*\)$/, ' (part)')))].join(', ');
// One line for the list, every road for the box, and a name for the map that's true at any time of the day.
export const closedLine = n => n.now.length ? `Now: ${some(n.now)}` : n.next ? `First at ${n.next.at}: ${some(n.next.roads)}` : '';
export const closedAll = n => [n.now.length && `Closed now: ${all(n.now)}.`, n.lanes?.length && `Some lanes closed: ${all(n.lanes)}.`, n.next && `From ${n.next.at}${n.now.length ? ' also' : ''}: ${all(n.next.roads)}.`].filter(Boolean);
export const closedName = n => n.now.length || !n.next ? 'Roads closed' : `Roads close ${n.next.at}`;

/* ---------- a line that drops ---------- */

// Asks until it works: after 10 seconds, then less and less often, or as soon as the phone is back online.
export async function keepTrying(what, ms = 10000) {
  for (;; ms = Math.min(ms * 2, 120000)) {
    try { return await what(); } catch { await new Promise(ok => { setTimeout(ok, ms); globalThis.addEventListener?.('online', ok, { once: true }); }); }
  }
}
