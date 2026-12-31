// The screen around the map: today's list, the filter, alerts and your location.
// The map itself is map.js. If it can't run, everything here still works.
import * as Z from './logic.js?v=ee58594d';
import * as N from './screen-logic.js?v=ee58594d';
import * as C from './closures.js?v=ee58594d';
import { ICONS } from './labels.js?v=ee58594d';   // the same icons as on the map
import { slider } from './slide.js?v=ee58594d';
import { newest } from './fresh.js?v=ee58594d';

const $ = id => document.getElementById(id), page = document.documentElement;
const CENTRE = { lat: 1.2905, lng: 103.8535 };   // used until we know where you are
const SHOW_MS = 12000, MINUTE = 60000;
const said = new Set();   // alerts already given
let data = { places: {}, events: [], holidays: {} }, loaded = false, places = [];   // loaded: null means it failed
let me = null, fix = null, drawnAt = null, lastFix = 0, rough = false, running = false, showing = false;
const now = () => new Date();
const wait = ms => new Promise(r => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)'), mouse = matchMedia('(hover:hover) and (pointer:fine)');
const WIDE = matchMedia('(min-width:1000px) and (min-height:560px)');   // the PC version. The same line as in index.html

/* ---------- small tools ---------- */

const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = N.tidy(text); if (cls) n.className = cls; return n; };
function icon(d, box = 16) {
  const [svg, path] = ['svg', 'path'].map(t => document.createElementNS('http://www.w3.org/2000/svg', t));
  svg.setAttribute('viewBox', `0 0 ${box} ${box}`); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', d); path.setAttribute('fill-rule', 'evenodd');
  svg.append(path); return svg;
}
// Remembered on this phone (sessionStorage: only in this tab). If storage is blocked it simply works until you reload.
const saved = (key, where = 'localStorage') => { try { return JSON.parse(window[where].getItem(key)); } catch { return null; } };
const save = (key, value, where = 'localStorage') => { try { window[where].setItem(key, JSON.stringify(value)); } catch { /* not remembered */ } };
page.classList.toggle('big', saved('zone-big') === true);   // bigger letters (sizes in mobile.css). Set before the first list is drawn, so nothing jumps
// One line above the list, only when something isn't working. Silence means it is.
let news = ['', false];
const status = (text, bad = false) => { news = [text, bad]; drawStatus(); };
function drawStatus() {
  const [text, bad] = news[1] || !mute ? news : ['Tap once for sound.', true], tidy = N.tidy(text);
  if ($('status').textContent !== tidy) $('status').textContent = tidy;
  $('status').hidden = !tidy; $('status').classList.toggle('bad', bad);
}

// Makes `old` look like `next`, touching only what's different, so a tap, the focus or your place in the list isn't lost.
function morph(old, next) {
  if (old.nodeName !== next.nodeName) return old.replaceWith(next);
  if (old.nodeType === 3) { if (old.data !== next.data) old.data = next.data; return; }
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  old.onclick = next.onclick;
  const a = [...old.childNodes], b = [...next.childNodes];
  b.forEach((n, i) => { a[i] ? morph(a[i], n) : old.append(n); });
  a.slice(b.length).forEach(n => n.remove());
}
function fill(box, nodes) {
  const next = box.cloneNode(false), key = box.contains(document.activeElement) && document.activeElement.dataset.key;
  next.append(...nodes); morph(box, next);
  if (key && document.activeElement?.dataset?.key !== key) box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });   // the focus goes along with its event
}

// While a finger is down, nothing moves under it.
let finger = false, touched = 0;
const idle = ms => Date.now() - touched > ms, held = () => finger && !idle(5000);
const lifted = async () => { while (held()) await wait(100); };
for (const type of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(type, () => { touched = Date.now(); finger = type === 'pointerdown'; }, { capture: true, passive: true });
document.addEventListener('touchstart', () => {}, { passive: true });   // an iPhone only shows a button as pressed when the page listens for touches
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { finger = false; setTimeout(() => { draw(); check(); }); }, true);
for (const type of ['touchend', 'click']) document.addEventListener(type, () => { if (running && mute) openSound(); if (running) keepAwake(); }, true);   // any tap will do

/* ---------- the map ---------- */

let city = null, picked = null;
const hooks = {
  state(s) {
    $('follow').setAttribute('aria-pressed', s.following); $('tilt').setAttribute('aria-pressed', s.tilt);
    if (s.following && picked) { picked = null; draw(); }
  },
  pick: showPick,
  gone(yes) { $('nomap').textContent = 'The map stopped. Close this page and open it again.'; $('nomap').hidden = !yes; },
};
$('follow').onclick = () => city.back();
$('tilt').onclick = () => city.tilt($('tilt').getAttribute('aria-pressed') !== 'true');
matchMedia('(orientation: landscape)').addEventListener('change', () => draw());   // the sheet covers another edge of the map
WIDE.addEventListener('change', () => { sheet.stop(); filtering = !!open; arrange(); draw(); });   // a list you're looking at stays open in the other version

// On a phone the list slides off the map: pull it down, or tap its arrow. An alert still comes up while it's away.
const away = () => page.classList.contains('away');
const sheet = slider({ sheet: $('sheet'), grip: $('grip'), map: () => city, ready: () => running && !WIDE.matches && !page.classList.contains('typing') && (!!city || away()), done: () => remember() });

// Two versions, one set of parts. On a PC everything is open next to each other, on a phone it's one thing at a time.
function arrange() {
  const pc = WIDE.matches, one = $('one');
  $('home').inert = !pc && (!running || filtering);
  $('tools').hidden = !city || !pc && !running; $('follow').hidden = !running; $('list').tabIndex = pc ? -1 : 0;   // on a PC its two halves scroll, not the list itself
  $('filter').hidden = !pc && !filtering; $('filter').setAttribute('role', pc ? 'region' : 'dialog'); $('open').setAttribute('aria-expanded', filtering);
  $('types').hidden = !pc && !!open; one.hidden = !open; $('grip').hidden = pc || !running || !city && !away();
  const under = pc && open ? legend.get(open).li : $('filter');   // on a PC a type's list opens under its own row
  if (one.parentElement !== under) { const at = document.activeElement; under.append(one); if (one.contains(at)) at.focus({ preventScroll: true }); }
  for (const [k, r] of legend) if (k !== 'number') pc ? r.b.setAttribute('aria-expanded', open === k) : r.b.removeAttribute('aria-expanded');
}

// The map library is big, so index.html asks for it last: the list and Start don't wait for it. If the line dropped, it's asked for again.
const pageRead = new Promise(ok => { for (const e of ['DOMContentLoaded', 'load']) window.addEventListener(e, ok); if (document.readyState === 'complete') ok(); });
const mapLibrary = () => window.maplibregl ?? new Promise((ok, bad) => {
  const old = document.querySelector('script[integrity]'), again = document.createElement('script');
  again.src = old.src; again.integrity = old.integrity; again.crossOrigin = ''; again.onload = ok; again.onerror = bad; document.head.append(again);
});
const loadPlaces = async () => {
  const r = await fetch('town/places.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status);
  places = N.cleanPlaces(await r.json()); city?.setPlaces(places); draw();
};
// The look: what the town is made of. You pick it in the filter, and it's remembered. The looks are made in lab/briefing, one file each. Standard needs none.
const LOOKS = new Map([['plain', 'Standard'], ['light', 'Hologram'], ['wire', 'Wireframe'], ['dots', 'Laser dots'], ['heat', 'Heat camera'], ['real', 'Photorealistic']]);
const linked = new URLSearchParams(location.search).get('look');   // ?look=light: from the page with all the looks
if (LOOKS.has(linked)) { save('zone-look', linked); history.replaceState(null, '', location.pathname); }
let lookId = LOOKS.has(saved('zone-look')) ? saved('zone-look') : 'plain', look = null, worn = null, inked = [];
const drawLooks = () => { for (const b of $('looks').children) { b.setAttribute('aria-pressed', b.value === lookId); b.removeAttribute('aria-busy'); } };
for (const [id, name] of LOOKS) { const b = el('button', name, 'plain'); b.type = 'button'; b.value = id; b.onclick = () => pickLook(id); $('looks').append(b); }
const fetchLook = async id => id === 'plain' ? null : (await import(`./looks/looks/${id}.js?v=ee58594d`)).default;
async function pickLook(id) {
  const before = lookId; lookId = id; drawLooks(); const b = [...$('looks').children].find(b => b.value === id); b.setAttribute('aria-busy', 'true');
  try {
    const next = await fetchLook(id);
    await city.ready; if (next) await city.town?.getReady(next);   // the old look stays until the new one is ready
    if (lookId !== id) return;   // another one was tapped in the meantime
    save('zone-look', id); look = next; dress(page.classList.contains('night'), false);
  } catch (e) {
    console.warn(`${id}: ${e.message}`); if (lookId !== id) return;
    lookId = before; if (filtering) card('landmark', `${LOOKS.get(id)} can't load right now`, ['Check your internet, then tap it again.']);
  }
  drawLooks();
}
// Puts the look on, by day or at night. Its colours go over the ones in map.css. quiet: without its opening moment.
function dress(night, quiet = true) {
  const key = look && `${look.id} ${night}`; if (!city || key === worn) return;
  for (const k of inked) page.style.removeProperty(k);
  inked = Object.entries(look?.ink?.[night ? 'night' : 'day'] ?? {}).map(([k, v]) => { page.style.setProperty(k, v); return k; });
  worn = key; city.wear(look, quiet);
}
async function openMap() {
  const file = import('./map.js?v=ee58594d'); file.catch(() => {});
  N.keepTrying(loadPlaces);
  await pageRead; await N.keepTrying(mapLibrary);
  try { const { setupMap } = await file; city = await setupMap($('map'), places, hooks); } catch { /* same as no map */ }
  $('nomap').hidden = !!city; arrange();
  if (!city) { $('nomap').textContent = 'The map can\'t load right now. The list and alerts still work.'; page.classList.add('no-map'); page.classList.remove('full', 'away'); }
  city?.setPlaces(places);
  if (fix) city?.me(fix);
  draw();
  $('look').hidden = !city; drawLooks(); if (city && lookId !== 'plain') pickLook(lookId);
}
function goTo(key, spot) {
  $('find').blur();   // puts the phone's keyboard away
  if (open && off.delete(open)) save('zone-off', [...off]);   // picked from a type's list, so that type shows again
  city?.goTo(spot); picked = city && key; draw();
}

/* ---------- the lists ---------- */

const ROAD = { block: 'Road block', works: 'Road works', accident: 'Accident', other: 'Road trouble' };
const dayName = d => Z.at(d, '12:00').toLocaleDateString('en-SG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' });
const isLater = (o, t) => Z.phase(o, t) === 'later';

// Every list uses the same row. Tapping it flies the map there.
function row({ key, mark, name, info, end, spot, then }) {
  const li = el('li'), b = el('button', '', 'row'), text = el('span', '', 'text'), line = el('span', '', 'info');
  b.type = 'button'; b.dataset.key = key; b.onclick = () => { goTo(key, spot); then?.(); };
  if (key === picked) b.setAttribute('aria-current', 'true');
  if (mark) b.append(star(mark));
  for (const [words, cls] of info) if (words) line.append(el('span', words, cls), ' ');
  text.append(el('b', name), ' ', line); b.append(text);
  if (end) b.append(' ', end);
  li.append(b); return li;
}
const star = kind => { const m = el('span', '', `mark ${kind}`); m.append(icon(ICONS[kind] ?? ICONS.event)); return m; };   // kind: on, later, road or rain
function minutes(place) {
  if (!me) return null;
  const min = Z.driveMin(me, place), far = el('span', '', 'far');
  far.append(el('b', min), ' min'); return far;
}
const distance = km => km === undefined ? null : el('span', N.farText(km), 'dist');
const spotOf = o => { const p = data.places[o.place]; return { lat: p.lat, lng: p.lng, name: o.short ?? o.name, kind: 'event' }; };
function eventRow(o, t) {
  const place = data.places[o.place];
  return row({ key: o.key, mark: Z.ongoing(o, t) ? 'on' : 'later', name: o.name, end: minutes(place), spot: spotOf(o),
    info: [[place.name], [o.start && Z.timeText(o, t), 'when'], [place.note, 'more']] });
}
const roadRow = r => row({ key: `road|${r.id}`, mark: 'road', name: ROAD[r.type], info: [[r.text]], end: distance(r.km), spot: { lat: r.lat, lng: r.lng, name: ROAD[r.type], kind: 'road' } });
// Planned closures from official notices, the same row in today's list, the filter's list and the next days (day: not today).
function closureRow(n, end, day) {
  const [name, place] = n.name.split(', '), spot = { lat: n.lat, lng: n.lng, view: n.view, name: day ? `Roads close ${dayName(day).replace(/^.*, /, '')}` : N.closedName(n), kind: 'road' };
  return row({ key: `${day ? 'week|' : ''}closed|${n.id}`, mark: 'road', name, info: [[place], [n.when, 'when'], [day ? '' : N.closedLine(n), 'more']], end, spot, then: () => showClosure(n, day) });
}
function group(title, rows, tag = 'h2') {
  if (!rows.length) return [];
  const ul = el('ul'); ul.append(...rows);
  return [el(tag, title), ul];
}
function drawToday(list, t) {
  const later = list.filter(o => isLater(o, t)), unknown = list.filter(o => !o.start), on = list.filter(o => Z.ongoing(o, t)), over = list.filter(o => Z.phase(o, t) === 'over');
  // Nearest first once we know where you are, otherwise the first to finish.
  on.sort((a, b) => me ? Z.km(me, data.places[a.place]) - Z.km(me, data.places[b.place]) : (a.end ?? Infinity) - (b.end ?? Infinity));
  const rows = [['On now', on], ['Just ended', over], ['Later today', later], ['Today, no time listed', unknown]].flatMap(([title, some]) => group(title, some.map(o => eventRow(o, t))));
  fill($('today'), rows.length ? rows : [el('p', loaded ? 'Nothing on the list for today.' : loaded === null ? 'The list didn\'t load. Trying again…' : 'Loading today\'s events…', 'empty')]);
}
function drawRoads() {
  const near = (freshRoads() ?? []).map(r => ({ ...r, km: Z.km(me ?? CENTRE, r) })).filter(r => r.km < 5).sort((a, b) => a.km - b.km).slice(0, 6);
  const shut = closures();   // these count wherever you are
  fill($('roads'), group(shut.length ? 'Road trouble' : 'Road trouble near you', [...shut.map(n => closureRow(n, minutes(n))), ...near.map(roadRow)]));
}
let weekFrom = [];
function drawWeek(day) {
  const from = [day, data, loaded, picked, closed];
  if (from.every((x, i) => x === weekFrom[i])) return;   // the slowest list, and it doesn't care where you are
  weekFrom = from;
  const week = Z.occurrences(data.events, Z.addDays(day, 1), 7), long = new Map();
  for (const o of week) if (Z.longRun(o)) long.set(o.id, o);   // listed once, so each day shows only what's different
  const item = (o, when) => row({ key: `week|${o.key}`, name: o.name, info: [[data.places[o.place].name], [when, 'when']], spot: spotOf(o) });
  const until = o => `Until ${Z.at(o.to, '12:00').toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })}`;
  fill($('week'), !loaded ? [] : [el('h2', 'Next 7 days'),
    ...Array.from({ length: 7 }, (_, i) => Z.addDays(day, i + 1)).flatMap((d, i) => {
      const items = [...C.closuresOn(closed, d).map(n => closureRow(n, null, d)), ...week.filter(o => o.day === d && !Z.longRun(o)).map(o => item(o, o.start ? Z.timeText(o, Z.at(o.day, '00:00')) : 'No time listed'))];
      return group([i ? '' : 'Tomorrow', dayName(d), data.holidays[d]].filter(Boolean).join(', '), items.length ? items : [el('li', 'Nothing new listed', 'none')], 'h3');
    }),
    ...group('Long-running events', [...long.values()].map(o => item(o, until(o))))]);
}
function draw() {
  if (held()) return;
  const t = now(), day = Z.sgDate(t), night = Z.isNight(t), list = Z.highlights(data.events, t), shut = closures(), tapped = closed.find(n => picked?.endsWith(`closed|${n.id}`)), date = [document.createTextNode(N.tidy(dayName(day)))];
  drawnAt = me;
  page.classList.toggle('night', night); dress(night);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(page).getPropertyValue('--sheet').trim();
  if (data.holidays[day]) date.push(' ', el('span', data.holidays[day]));
  fill($('date'), date);
  drawRain(); drawToday(list, t); drawRoads(); drawWeek(day); drawFilter(list, t);
  // Closed roads show from two hours before. Tapped in the list: all of them, also those that close much later.
  city?.show({ off, night, at: +t, rain: rain().zones ?? [], closed: [...shut.filter(n => n.id !== tapped?.id).flatMap(n => n.lines), ...(tapped ? C.everyLine(tapped, t) : [])],
    roads: [...shut.filter(n => n.lines.length).map(n => ({ id: n.id, lat: n.lat, lng: n.lng, name: N.closedName(n) })), ...(freshRoads() ?? []).map(r => ({ id: r.id, lat: r.lat, lng: r.lng, name: ROAD[r.type] }))],
    // Only what's going on right now is on the map. The rest is in the list.
    events: list.filter(o => Z.ongoing(o, t)).map(o => { const p = data.places[o.place]; return { id: o.id, place: o.place, name: o.name, short: o.short, lat: p.lat, lng: p.lng, radius: p.radius, min: me ? Z.driveMin(me, p) : null }; }) });
}

/* ---------- the filter: one row per type, like the legend in a game ---------- */

const TYPES = {   // top to bottom: [name, what its search box says]
  event: ['Events', 'Find an event'], club: ['Clubs', 'Find a club'], nightlife: ['Nightlife', 'Find a nightlife spot'], bar: ['Bars', 'Find a bar'], food: ['Food', 'Find a food place'], mall: ['Malls', 'Find a mall'], hotel: ['Hotels', 'Find a hotel'],
  condo: ['Condos', 'Find a condo'], landmark: ['Landmarks', 'Find a landmark'], caltex: ['Caltex', 'Find a Caltex'], road: ['Road trouble', 'Find a road'], rain: ['Rain', 'Find a zone'], number: ['Block numbers', ''],
};
const off = N.cleanOff(saved('zone-off'), saved('zone-hide')), legend = new Map();
let fly = saved('zone-fly') !== false, open = null, order = [], filtering = false;   // open: the type whose list you're looking at   filtering: the filter covers the list (phone)
for (const [k, [name]] of Object.entries(TYPES)) {
  const li = el('li', '', `type is-${k}`), b = el(k === 'number' ? 'span' : 'button', '', 'kind'), disc = el('span', '', 'disc'), many = el('span', '', 'many'), flip = el('button', '', 'switch');
  const words = el('span'); words.append(el('b', name), ' ', many);
  disc.append(icon(ICONS[k])); b.append(disc, ' ', words);
  if (k !== 'number') { b.type = 'button'; b.append(icon('m9 5 7 7-7 7', 24)); b.onclick = () => openType(k); }
  flip.type = 'button'; flip.append(el('i')); flip.setAttribute('aria-label', `${name} on the map`); flip.onclick = () => change(() => { off.has(k) ? off.delete(k) : off.add(k); });
  li.append(b, flip); $('legend').append(li); legend.set(k, { li, b, many, flip });
}
function change(what) { what(); save('zone-off', [...off]); draw(); }
$('all').onclick = () => change(() => off.clear());
$('none').onclick = () => change(() => N.TYPES.forEach(k => off.add(k)));
$('fly').onclick = () => { fly = !fly; save('zone-fly', fly); draw(); };
$('big').onclick = () => { save('zone-big', page.classList.toggle('big')); draw(); setTimeout(() => $('big').scrollIntoView({ block: 'nearest' }), 100); };   // an alert below the list gets bigger too

function drawFilter(list, t) {
  if ($('filter').hidden) return;
  const live = (all, unknown) => all ? all.length || 'none now' : unknown, shut = closures(), trouble = freshRoads();
  const many = { event: new Set(list.map(o => o.id)).size, road: live(trouble || shut.length ? [...shut, ...(trouble ?? [])] : null, 'no live data'), rain: live(rain().zones, 'no rain data'), number: '' };
  for (const [k, r] of legend) {
    r.li.classList.toggle('hid', off.has(k)); r.flip.setAttribute('aria-pressed', !off.has(k));
    if (k in many) { r.many.textContent = many[k]; continue; }
    const mine = places.filter(p => p.kind === k), open = mine.filter(p => N.openNow(p, t)).length;
    r.many.textContent = mine.some(p => p.open) ? `${open} open` : mine.length;
  }
  $('fly').setAttribute('aria-pressed', fly); $('big').setAttribute('aria-pressed', page.classList.contains('big'));
  if (open) drawType();
}
// What a type's list is made of. `rest` is what the search looks through besides the name.
function entries(kind) {
  const t = now();
  if (kind === 'event') return Z.highlights(data.events, t).map(o => ({ ...data.places[o.place], key: o.key, name: o.name, rest: data.places[o.place].name, make: () => eventRow(o, t) }));
  if (kind === 'road') return [...closures().map(n => ({ ...n, key: `closed|${n.id}`, rest: [...n.now, ...(n.next?.roads ?? [])].join(' '), make: km => closureRow(n, distance(km)) })), ...(freshRoads() ?? []).map(r => ({ ...r, key: `road|${r.id}`, name: ROAD[r.type], rest: r.text, make: km => roadRow({ ...r, km }) }))];
  if (kind === 'rain') return (rain().zones ?? []).map(z => ({ ...z, key: `rain|${z.id}`, make: km => row({ key: `rain|${z.id}`, mark: 'rain', name: z.name, info: [[RAIN[z.level]]], end: distance(km), spot: rainSpot(z) }) }));
  return places.filter(p => p.kind === kind).map((p, i) => {
    const { where, closed, hours, open } = N.placeText(p, t), spot = { lat: p.at[1], lng: p.at[0], name: p.short ?? p.name, kind }, key = `${kind}|${i}`;
    return { ...spot, name: p.name, key, rest: where, open, timed: !!p.open, make: km => row({ key, name: p.name, end: distance(km), spot, info: [[where], [closed, 'shut'], [hours, open ? 'when' : 'when not']] }) };
  });
}
function openType(kind) {
  if (open === kind) return closeType();   // on a PC its row is still there, so a second click closes the list
  open = kind; order = [];
  const [name, find] = TYPES[kind];
  $('one-title').textContent = name;
  $('find').value = ''; $('find').placeholder = find; $('find').setAttribute('aria-label', find); $('places').scrollTop = 0;
  arrange(); drawType();
  if (!WIDE.matches) return $('one-title').focus({ preventScroll: true });
  if (mouse.matches) $('find').focus({ preventScroll: true });   // ready to type
  legend.get(kind).li.scrollIntoView({ block: 'nearest' });
}
function drawType() {
  const all = entries(open), typed = $('find').value.trim(), find = N.finder(typed);
  const by = new Map(all.map(p => [p.key, p]));
  // Sorted again only while you're at the top and not touching it, so it never moves while you're reading.
  if (order.length !== all.length || order.some(k => !by.has(k)) || $('places').scrollTop < 8 && idle(10000)) order = N.sorted(all, me).sort((a, b) => (a.open === false) - (b.open === false)).map(p => p.key);   // what's open comes first
  const shown = order.map(k => by.get(k)).filter(p => p && find(p.name, p.rest));
  const none = { road: freshRoads() ? 'No road trouble reported right now.' : 'No live road data right now.', rain: rain().zones ? 'No rain in town right now.' : 'No rain data right now.' };
  $('find').hidden = all.length < 8;
  const many = all.some(p => p.timed) ? `${all.filter(p => p.open).length} of ${all.length} open` : `${all.length}${open === 'event' ? ' today' : ''}`;
  $('count').textContent = typed ? `${shown.length} found` : all.length ? `${many}, ${me ? 'nearest first' : 'A to Z'}` : '';
  fill($('places'), shown.length ? shown.map(p => p.make(me ? Z.km(me, p) : undefined)) : [el('li', typed ? `Nothing here matches "${typed.slice(0, 40)}".` : none[open] ?? 'Nothing on this list right now.', 'empty')]);
}
function closeType() { const k = open; open = null; arrange(); draw(); legend.get(k).b.focus(); }
function showFilter(on) {
  if (!on && open) closeType();
  filtering = on; arrange();
  if (on) { draw(); for (const id of LOOKS.keys()) fetchLook(id).catch(() => {}); }   // gets the looks ready, so a tap changes the map at once
  $(on ? 'filter-title' : 'open').focus({ preventScroll: true });
}
$('open').onclick = () => showFilter(true);
$('back').onclick = closeType;
$('find').oninput = () => { $('places').scrollTop = 0; drawType(); };
// Enter goes to the first one found, which also puts the phone's keyboard away. It doesn't pick it yet.
$('find').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ($('places').querySelector('.row') ?? $('one-title')).focus(); } };
for (const b of document.querySelectorAll('.close')) b.onclick = () => showFilter(false);
document.addEventListener('keydown', e => {   // Escape goes back one step: the box, the type's list, the filter
  const box = $('notes').querySelector('.note');
  if (e.key !== 'Escape' || !box && !open && !filtering) return;
  e.preventDefault(); box ? box.click() : open ? closeType() : showFilter(false);
});
document.addEventListener('keydown', e => {   // up and down go through a list, and from the search box to the first one found
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], at = document.activeElement;
  if (!step || !at.matches('button.row, #find')) return;
  const all = [...at.closest('#one, #list').querySelectorAll('#find, button.row')], next = all[all.indexOf(at) + step];
  if (next) { e.preventDefault(); next.focus(); }
});
// The phone's keyboard covers the lower half, so the sheet moves up while you type.
for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, () => {
  const v = window.visualViewport;
  page.style.setProperty('--seen', `${v.height}px`); page.style.setProperty('--seen-top', `${v.offsetTop}px`);
  page.classList.toggle('typing', document.activeElement === $('find') && page.clientHeight - v.height > 120);
});

/* ---------- live road trouble, from LTA. Thrown away once it's 10 minutes old. ---------- */

let roads = [], roadsAt = 0, roadsNext = 0;
const freshRoads = () => Date.now() - roadsAt < 10 * MINUTE ? roads : null;   // null: we don't know
async function loadRoads() {
  if (Date.now() < roadsNext) return;
  try {
    const r = await fetch('roads.json', { cache: 'no-cache' });
    if (r.status === 404) roadsNext = Date.now() + 15 * MINUTE;   // the road finder isn't running here, so don't ask every minute
    if (!r.ok) return;
    const raw = await r.json(), at = +new Date(raw.checked);
    if (at > Date.now() + 5 * MINUTE) return;   // a time in the future would keep old trouble alive
    roads = Z.cleanRoads(raw); roadsAt = at || 0;
  } catch { /* the old ones stay until they're too old */ }
}

let closed = [];   // planned closures from official notices, see closures.js
const closures = () => C.closuresNow(closed, now());

/* ---------- rain, from NEA. A reading is thrown away once it's 20 minutes old. ---------- */

const RAIN = { light: 'Light rain', moderate: 'Moderate rain', heavy: 'Heavy rain' };
const weatherFile = import('./weather.js?v=ee58594d').catch(() => null);   // the app works without it
let weather = null, zoneAt = null;
// zones: null means we don't know, which isn't the same as dry. The forecast says itself how long it lasts.
const rain = () => !weather ? { zones: null, soon: [] } : { zones: Date.now() - weather.at < 20 * MINUTE ? weather.zones : null, soon: weather.soon.filter(z => +new Date(z.until) > Date.now()) };
const rainSpot = z => ({ lat: z.lat, lng: z.lng, name: z.level === 'heavy' ? 'Heavy rain' : 'Rain', kind: 'rain' });   // called what the map calls it, so its label lights up
async function loadRain() {
  const file = await weatherFile;
  if (!file) return;
  zoneAt = file.zoneAt;
  try { weather = N.cleanRain(await file.loadWeather()) ?? weather; } catch { /* the old one stays until it's too old */ }
}
// Two short lines at the top of the list, and only when there's rain about.
function drawRain() {
  const say = N.rainText(rain(), me, me && zoneAt?.(me.lat, me.lng)?.id), lines = [say.now, say.soon].filter(Boolean);
  if (!lines.length) return fill($('rain'), []);
  const b = el(say.nearest ? 'button' : 'div', '', 'row'), text = el('span', '', 'text');
  if (say.nearest) { b.type = 'button'; b.dataset.key = 'rain'; b.onclick = () => goTo('rain', rainSpot(say.nearest)); if (picked === 'rain') b.setAttribute('aria-current', 'true'); }
  text.append(...lines.map(l => el('span', l))); b.append(star('rain'), text);
  fill($('rain'), [b]);
}

/* ---------- sound ---------- */

const TEST_MS = 2000;
let audio = null, mute = false, checking = null, tested = 0;   // mute: the phone wants a tap before it lets us make a sound
async function beep(tones = [880, 1175]) {
  await checking;
  if (audio?.state !== 'running') return;
  for (const [i, f] of tones.entries()) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.25;
    o.frequency.value = f; g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.23);
  }
}
// Phones only allow sound after a tap. One beep then tells you that it works. No beep: the phone is on silent.
async function openSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  mute = false; audio?.close?.().catch(() => {}); audio = new Audio();
  await Promise.race([audio.resume().catch(() => {}), wait(1000)]);
  mute = audio.state !== 'running'; drawStatus();
  if (mute) return;
  beep([880]); tested = Date.now(); setTimeout(check, TEST_MS);
}
// After a call, or a while behind another app, an iPhone can leave the sound off, even when it says it's on: then its clock stands still.
// Switching it off and on again usually helps. If not, the next tap does.
function checkSound() {
  if (audio) checking = (async () => {
    const wake = audio;
    await Promise.race([wake.suspend().catch(() => {}), wait(300)]); await wait(200);
    wake.resume().catch(() => {});
    for (let i = 0; i < 4; i++) {
      const t = wake.currentTime; await wait(400);
      if (wake !== audio) return;   // you tapped in the meantime
      mute = audio.state !== 'running' || audio.currentTime === t;
      if (!mute) break;
    }
    drawStatus();
  })();
}

/* ---------- alerts: one at a time, two beeps, goes away by itself ---------- */

// The box is a button: a tap puts it away. A line can be a few parts, like the place and the time: each part stays in one piece.
const inParts = parts => { const span = el('span'); for (const part of [parts].flat()) span.append(el('span', part), ' '); return span; };
function note(title, lines, cls, shut, also) {
  const box = el('button', '', `note ${cls}`), text = el('span');
  text.append(el('b', title), ...lines.filter(Boolean).map(inParts)); if (also) text.append(el('span', also, 'also')); box.append(text); box.type = 'button'; box.onclick = shut; return box;
}
// While a box is up the list starts right below it, so no line sticks out half hidden. If you had scrolled, what you were reading stays put.
new ResizeObserver(() => {
  const list = [$('now'), $('list')].find(x => getComputedStyle(x).overflowY === 'auto'), was = list.offsetTop, tall = $('notes').offsetHeight;
  $('sheet').classList.toggle('told', tall > 0); $('sheet').style.setProperty('--box', `${tall}px`);
  $('home').style.setProperty('--told', `${Math.max(0, tall - $('home').firstElementChild.offsetHeight)}px`);
  if (list.scrollTop) list.scrollTop += list.offsetTop - was;
}).observe($('notes'));
let flown = 0, toldAt = 0;   // when the map last flew over an event, and when the last box about events came up
async function check() {
  if (!running || !me || showing || held()) return;
  if (Date.now() - tested < TEST_MS) return;   // one thing at a time: first the test beep, then the alerts
  if (Date.now() - lastFix > 2 * MINUTE || rough) return;   // we don't know well enough where you are
  // Events that are close at the same time share one box and one beep, the nearest first.
  const a = Z.nextAlert({ me, now: now(), events: data.events, places: data.places, said, toldAt });
  if (!a) return;
  for (const key of a.keys) said.add(key);
  showing = true; remember();
  const { event } = a;
  if (event) toldAt = +now();
  let shut; const tapped = new Promise(r => { shut = r; });
  $('card').replaceChildren(); $('alert').replaceChildren(note(a.title, a.lines, event ? 'yellow' : '', shut, a.also)); beep();
  // At most one fly-over every 3 minutes. If the map couldn't fly (flat, or the town still loading) it answers at once, and that one doesn't count.
  const began = Date.now(), over = event && fly && !calm.matches && idle(10000) && began - flown > 3 * MINUTE ? city?.swoop({ ...spotOf(event), place: event.place }) : null;
  over?.then(() => { if (Date.now() - began > 1000) flown = began; }, () => {});
  await Promise.race([wait(SHOW_MS), tapped]); await lifted(); $('alert').replaceChildren();
  try { await over; } catch { /* the map had other plans */ }
  showing = false; check();
}
function showClosure(n, day) { card('road', n.name, day ? [`${dayName(day)}, ${n.when}`, n.why] : [n.when, ...N.closedAll(n)], 30000); }   // a long text, so it stays longer
// Tapping a name on the map: the sheet says what it is. Goes away by itself, or when you tap it.
function showPick(it) {
  if ($('alert').firstChild) return;   // an alert goes first
  const t = now(), far = me && `${N.farText(Z.km(me, it))} away`;
  let title = it.text ?? it.name, lines = [far];
  if (it.kind === 'event') {
    const o = Z.highlights(data.events, t).find(e => e.id === it.event?.id); if (!o) return;
    title = o.name; lines = [data.places[o.place].name, o.start ? Z.timeText(o, t) : 'No time listed', me && `About ${Z.driveMin(me, data.places[o.place])} min away`];
  } else if (it.kind === 'road') {
    const n = closures().find(n => n.lat === it.lat && n.lng === it.lng); if (n) return showClosure(n);
    lines.unshift((freshRoads() ?? []).find(r => r.lat === it.lat && r.lng === it.lng)?.text);
  }
  else if (it.kind === 'rain') { const z = rain().zones?.find(z => z.lat === it.lat && z.lng === it.lng); if (z) title = `${RAIN[z.level] ?? 'Rain'} in ${z.name}`; }
  else {   // looked up again, because the map leaves the number out when block numbers are off
    const p = N.placeText(places.find(p => (p.short ?? p.name) === it.text && p.at[0] === it.lng && p.at[1] === it.lat) ?? it, t);
    lines.unshift(p.where, p.closed, p.hours);
  }
  card(it.kind, title, lines);
}
function card(kind, title, lines, ms = SHOW_MS) {
  if ($('alert').firstChild) return;
  const box = note(title, lines, `is-${kind}${kind === 'event' ? ' yellow' : ''}${ms > SHOW_MS ? ' long' : ''}`, () => box.remove()), disc = el('span', '', 'disc');
  disc.append(icon(ICONS[kind] ?? ICONS.landmark)); box.prepend(disc);
  $('card').replaceChildren(box); wait(ms).then(lifted).then(() => box.remove());
}

/* ---------- your location ---------- */

const number = x => Number.isFinite(x) ? x : null;
function moved(p) {
  fix = p; me = { lat: p.lat, lng: p.lng }; lastFix = Date.now(); rough = p.accuracy > 500;
  city?.me(p);
  if (!drawnAt || Z.km(drawnAt, me) > 0.05) draw();
  if (!WIDE.matches && p.speed > 4 && idle(30000)) {   // driving again, and nobody touched it for a while: back to what's on now, like the map does
    if (filtering) showFilter(false);
    if ($('list').scrollTop) $('list').scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  }
  check();
}
const gpsOptions = { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 };
function gotGPS({ coords: c }) {
  moved({ lat: c.latitude, lng: c.longitude, heading: number(c.heading), speed: number(c.speed), accuracy: c.accuracy });
  status(rough ? 'Only a rough location right now, so no alerts yet.' : '');
}
function noGPS(e) { status(e.code === 1 ? 'Location is blocked. Allow it in your settings, then start again.' : 'Can\'t find your location. Still trying…', true); }
let watch = null;
function followGPS() {
  if (!navigator.geolocation) return status('No GPS on this device.', true);
  if (Date.now() - lastFix > 2 * MINUTE) status('Finding you…');
  if (watch !== null) navigator.geolocation.clearWatch(watch);   // while another app was in front, the phone may have stopped the old one
  watch = navigator.geolocation.watchPosition(gotGPS, noGPS, gpsOptions);
}

/* ---------- start, and keep going for hours ---------- */

// Keeps the screen on. The phone lets go of it when the app is hidden or the battery is low, so we ask again.
let screenOn = null;
async function keepAwake() {
  if (screenOn && !screenOn.released || document.hidden) return;
  try { screenOn = await navigator.wakeLock.request('screen'); } catch { screenOn = null; }
}
// An iPhone may reload the page by itself when it runs short of memory. In the middle of a drive it then carries on, and knows which alerts you've had.
const remember = () => { if (running) save('zone-on', { at: Date.now(), said: [...said], away: away() }, 'sessionStorage'); };
function carryOn() {
  const was = saved('zone-on', 'sessionStorage'), again = performance.getEntriesByType('navigation')[0]?.type;
  if (!['reload', 'back_forward'].includes(again) || !was || !(Date.now() - was.at < 4 * 60 * MINUTE)) return;
  if (Array.isArray(was.said)) for (const key of was.said) if (typeof key === 'string') said.add(key);
  if (was.away === true) { page.classList.add('full', 'away'); $('grip').setAttribute('aria-expanded', 'false'); }
  start();
}
// Fresh rain, road trouble and events, a fresh position, sound and a screen that stays on: when you come back to the app, or back online.
let freshAt = Date.now();
function wakeUp() {
  if (running) { followGPS(); keepAwake(); checkSound(); }
  if (Date.now() - freshAt > MINUTE) { freshAt = Date.now(); loadRoads().then(draw); loadRain().then(draw); refresh(); }
  draw(); check();
}
const update = () => newest(import.meta.url, 'version.txt', remember);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { update(); wakeUp(); } });
window.addEventListener('online', wakeUp);
function start() {
  if (running) return;
  running = true;
  openSound();
  $('welcome').hidden = true; arrange(); $('date').focus({ preventScroll: true });
  followGPS(); remember(); keepAwake(); draw();
}
// Our own list, plus what the event finder (feed.json) and the club news (clubs.json) found, and the planned road closures. Only our own list has to be there.
async function loadEvents() {
  const read = async f => { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const [list, feed, clubs, shut] = await Promise.all([read('data.json'), ...['feed.json', 'clubs.json', 'closures.json'].map(f => read(f).catch(() => null))]);
  if (shut) closed = C.cleanClosures(shut);
  const base = Z.cleanData(list), withFeed = Z.mergeFeed(base, feed, new Date()), all = Z.mergeFeed(withFeed, clubs, new Date());
  data = { ...all, events: all.events.filter(Z.isEvent) }; loaded = true;
  const checked = [withFeed !== base && feed.checked, all !== withFeed && clubs.checked].filter(Boolean).map(x => new Date(x)).sort((a, b) => b - a);   // only of files that were really used
  $('found').hidden = !checked.length;
  if (checked.length) $('found').textContent = N.tidy(`Last looked for new events ${dayName(Z.sgDate(checked[0]))}, ${Z.fmt(checked[0])}.${withFeed !== base ? ' Some from Ticketmaster.' : ''}`);
}
// If this fails the old list stays, or the list says it didn't load.
const refresh = () => loadEvents().catch(() => { loaded ||= null; }).then(draw);

update();   // is there a newer version online?
arrange(); draw();
refresh(); openMap();
loadRoads().then(draw); loadRain().then(draw);
$('start').onclick = start;
carryOn();
setInterval(() => loadRoads().then(draw), MINUTE);
setInterval(() => loadRain().then(draw), 5 * MINUTE);
setInterval(refresh, 60 * MINUTE);   // the app stays open for hours, so look again for new events
setInterval(() => {
  draw(); check(); remember();
  if (running) keepAwake();
  if (mute || audio && audio.state !== 'running') checkSound();   // a phone call can switch it off
  if (!loaded) refresh();
  if (running && lastFix && Date.now() - lastFix > MINUTE) navigator.geolocation.getCurrentPosition(gotGPS, noGPS, gpsOptions);   // quiet usually just means parked, so ask before saying it's lost
}, 30000);
