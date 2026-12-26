// Names on the map, drawn on a clear sheet over it. Every place gets a label with its type's icon and colour.
// Names never cover each other: the most important go first, and what doesn't fit shows only its icon.
import { saysNumber } from './screen-logic.js?v=172907ea';

export const ICONS = {   // drawn in a 16 by 16 box
  event: 'M8 1l2 5h5l-4 3 2 6-5-4-5 4 2-6-4-3h5z', club: 'M6 2v8.3A2.8 2.8 0 1 0 8 13V5l5-1.200V1z', bar: 'M2 2h12L9 8v5h3v2H4v-2h3V8z',
  food: 'M4 1h1v5h1V1h1v5h1V1h1v6a2.500 2.500 0 0 1-1.700 2.300V15H5.700V9.300A2.500 2.500 0 0 1 4 7zM10.500 1c2 0 3 2.500 3 5.500 0 1.800-.6 2.800-1.400 3.200V15h-1.600z',
  mall: 'M5 5V4a3 3 0 0 1 6 0v1h3l-1 10H3L2 5zm1.500 0h3V4a1.500 1.500 0 0 0-3 0z', hotel: 'M1 3h2v5h2V5h6a4 4 0 0 1 4 4v4h-2v-2H3v2H1z',
  condo: 'M3 1h7v3h3v11H9v-3H7v3H3zm2 2v2h1V3zm2.500 0v2h1V3zM5 7v2h1V7zm2.500 0v2h1V7z', road: 'M8 1l7.500 14H.5zM7 6v4h2V6zm0 5.500v2h2v-2z',
  landmark: 'M3 1h2v1h9l-3 3 3 3H5v7H3z', rain: 'M4.500 9.500a3 3 0 0 1 0-6A4.200 4.200 0 0 1 12.600 4.500a2.550 2.550 0 0 1-.1 5zM5 11h1.600l-1.200 4H3.800zM8.200 11h1.600l-1.200 4H7zM11.400 11H13l-1.200 4h-1.600z',
  caltex: 'M2 2a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5.500h.5A2 2 0 0 1 11.500 9.500v2.300a.8.8 0 0 0 1.600 0V7.500A1.500 1.500 0 0 1 12 6V4.300L10.500 2.800l1-1 2.800 2.800c.2.200.3.400.3.700v6.500a2.300 2.300 0 0 1-4.600 0V9.500a.5.5 0 0 0-.5-.5H9v5h1v1H1v-1h1zM3.500 2.500v3.500h4V2.500z',
  number: 'M5 1h2l-.5 4h3l.5-4h2l-.5 4H15v2h-3.800l-.3 2H14v2h-3.300l-.5 4h-2l.5-4h-3l-.5 4h-2l.5-4H1V9h3l.3-2H2V5h2.500zm1.300 6L6 9h3l.3-2z',
};
const FIRST = { picked: 0, event: 1, road: 2, rain: 2, caltex: 2, club: 3, mall: 4, hotel: 4, landmark: 4, food: 5, bar: 5, condo: 7 };   // who gets room first
const FACE = 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", sans-serif';
export const EXPRESSWAYS = ['AYE', 'BKE', 'CTE', 'ECP', 'KJE', 'KPE', 'MCE', 'PIE', 'SLE', 'TPE'];
export const smallest = zoom => zoom > 15.2 ? 3 : zoom > 14.3 ? 1 : zoom > 13.4 ? 0 : -1;   // which streets have a name from how far: 3 = the smallest too, -1 = only expressways
const TIP = 6, PAD = 5;   // the point under a label, and the room around it for its shadow
const RINGS = [[200, '200 m'], [500, '500 m'], [1000, '1 km'], [2000, '2 km'], [4000, '4 km']];

// Whether a line runs through a box.
export function through([x, y, u, v], b) {
  let from = 0, to = 1;
  for (const [at, way, low, high] of [[x, u - x, b.x, b.x + b.w], [y, v - y, b.y, b.y + b.h]]) {
    if (!way) { if (at < low || at > high) return false; continue; }
    const p = (low - at) / way, q = (high - at) / way;
    from = Math.max(from, Math.min(p, q)); to = Math.min(to, Math.max(p, q));
  }
  return from <= to;
}

// Where a name fits on a road that comes with the map: in the middle of a straight piece, about every 60 metres. For our own town, tools/streets.py has done this already.
// One step is 25 centimetres. Gives [x, y, which way, straight for so many metres to both sides].
export function fits(line, sign) {
  const EVERY = 20, LOOSE = 24, p = [line[0]], out = [], gap = sign ? 48 : 12; let left = EVERY;   // a look every 5 metres. Up to 6 metres off still counts as straight
  for (let i = 1; i < line.length; i++) {
    let [x, y] = line[i - 1]; const [X, Y] = line[i]; let far = Math.hypot(X - x, Y - y);
    while (far >= left) { x += (X - x) * left / far; y += (Y - y) * left / far; far -= left; left = EVERY; p.push([x, y]); }
    left -= far;
  }
  for (let i = Math.min(gap, p.length) >> 1; i < p.length; i += gap) {
    const a = p[Math.max(0, i - 4)], b = p[Math.min(p.length - 1, i + 4)], long = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / long, dy = (b[1] - a[1]) / long, [x, y] = p[i];
    let n = 0;
    while ([p[i - n - 1], p[i + n + 1]].every(q => q && Math.abs((q[0] - x) * dy - (q[1] - y) * dx) < LOOSE)) n++;
    if (long && (sign || n > 2)) out.push([x, y, (Math.atan2(dy, dx) + Math.PI) % Math.PI, n * 5]);
  }
  return out;
}

// A box with round corners. (roundRect() does the same, but an old iPhone on iOS 15 doesn't have it.)
export function rounded(path, x, y, w, h, r) {
  path.moveTo(x + r, y);
  path.arcTo(x + w, y, x + w, y + h, r); path.arcTo(x + w, y + h, x, y + h, r); path.arcTo(x, y + h, x, y, r); path.arcTo(x, y, x + w, y, r);
  path.closePath();
}

export class Labels {
  items = []; shown = new Map(); chips = []; sizes = new Map(); sprites = new Map(); paths = {}; me = null; numbers = true; driving = true; outside = new Set();
  cover = { left: 0, right: 0, bottom: 0 }; buttons = [];   // what lies over the map. Names stay clear of it
  streets = null; rest = null; areas = []; rings = false; marks = new Map(); lines = []; dots = [];   // where each street's name fits: in our town, from town/streets.json, and outside it. And the names of areas like Orchard or Bugis
  wants = new Map(); left = new Map(); still = matchMedia('(prefers-reduced-motion: reduce)');
  constructor(box, map, town) {
    this.map = map; this.town = town;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'names'; this.canvas.setAttribute('aria-hidden', 'true');
    map.getCanvasContainer().after(this.canvas); this.c = this.canvas.getContext('2d');
    for (const [k, d] of Object.entries(ICONS)) this.paths[k] = new Path2D(d);
    map.on('render', () => { this.drawn = performance.now(); this.draw(); });
  }
  colors(ink) { this.ink = ink; this.rings = ink('--rings') === '1'; this.tidy(Infinity); this.later = 0; }
  set(items) { this.items = items; this.later = 0; this.map.triggerRepaint(); }
  // Four numbers for each spot: across, down, which way the road runs with how far it's straight, and the name with how important the street is. See tools/streets.py.
  know({ names, starts, spots }) {
    this.streets = { names, at: new Uint16Array(Uint8Array.from(atob(spots), c => c.charCodeAt(0)).buffer), signs: names.map(name => EXPRESSWAYS.includes(name)), id: s => s, near: far => this.town.visible(starts, far) };
    this.later = 0; this.map.triggerRepaint();
  }
  // The same for roads outside our town: [{ text, rank, line }], from the map itself. There a name may lie over a plain building: which ones stand in front, only the map knows, and asking it is slow.
  beyond(roads) {
    if (!roads.length && !this.rest) return;
    const names = [...new Set(roads.map(r => r.text))].slice(0, 4096), number = new Map(names.map((name, i) => [name, i])), [wide, high] = this.town.townSize, at = [];
    for (const { text, rank, line } of roads) if (number.has(text)) for (const [x, y, way, straight] of fits(line, EXPRESSWAYS.includes(text)))
      if (x < 0 || y < 0 || x > wide || y > high) at.push(Math.round(x), Math.round(y), Math.round(way / Math.PI * 256) % 256 << 8 | Math.min(255, straight), rank << 12 | number.get(text));
    this.rest = at.length ? { names, at, signs: names.map(name => EXPRESSWAYS.includes(name)), id: s => `out ${at[s * 4]} ${at[s * 4 + 1]}`, near: () => [[0, at.length / 4]] } : null;
    this.later = 0; this.map.triggerRepaint();
  }

  // How big a label will be. Worked out once per name, without drawing it: most of the 2,400 places never get close enough to be drawn.
  measure(it, small) {
    const strong = it.kind === 'event' || !!it.picked, key = `${it.kind}|${it.text}|${it.no ?? ''}|${small}|${strong}`;
    let m = this.sizes.get(key);
    if (m) return m;
    const font = `${strong ? 700 : 600} ${strong ? 14 : it.kind === 'condo' ? 12 : 13}px ${FACE}`, disc = small || it.kind === 'event' ? 20 : 19, high = small ? 22 : strong ? 28 : 25;
    this.c.font = font;
    const name = small ? 0 : this.c.measureText(it.text).width, no = !small && it.no && !saysNumber(it.text, it.no) ? this.c.measureText(it.no).width + 6 : 0;
    this.sizes.set(key, m = { font, disc, name, no, w: small ? 22 : Math.ceil(3 + disc + 5 + name + no + 9), h: high });
    return m;
  }
  // Each label is drawn once and then reused.
  sprite(it, small, aside) {
    const key = `${it.kind}|${it.on}|${it.text}|${it.no ?? ''}|${small ? 1 : 0}|${it.picked ? 1 : 0}|${aside ? 1 : 0}`;
    let s = this.sprites.get(key);
    if (s) return s;
    const { ink, dpr } = this, { font, disc, name, no, w, h } = this.measure(it, small), c = document.createElement('canvas').getContext('2d'), event = it.kind === 'event', type = ink(`--${it.kind === 'road' ? 'trouble' : it.kind}`);
    c.canvas.width = (w + PAD * 2) * dpr; c.canvas.height = (h + TIP + PAD * 2) * dpr; c.scale(dpr, dpr); c.translate(PAD, PAD);
    const solid = event && it.on, back = solid ? ink('--event') : it.picked ? ink('--pill-ink') : ink('--pill');
    const shape = new Path2D(); rounded(shape, 0, 0, w, h, h / 2); if (!aside) { shape.moveTo(w / 2 - 5, h - 0.5); shape.lineTo(w / 2, h + TIP - 1); shape.lineTo(w / 2 + 5, h - 0.5); }
    c.shadowColor = 'rgba(10,20,30,.35)'; c.shadowBlur = 4 * dpr; c.shadowOffsetY = 1 * dpr; c.fillStyle = back; c.fill(shape); c.shadowColor = 'transparent';
    c.lineWidth = event && !it.on ? 2 : 1; c.strokeStyle = event ? (it.on ? 'rgba(18,32,43,.35)' : ink('--event')) : ink('--pill-line');
    if (event && !it.on) c.setLineDash([4, 3]);
    const line = new Path2D(); rounded(line, 0.5, 0.5, w - 1, h - 1, (h - 1) / 2); c.stroke(line); c.setLineDash([]);
    const x = small ? 11 : 3 + disc / 2, y = h / 2, text = solid ? ink('--on-event') : it.picked ? ink('--pill') : ink('--pill-ink');
    c.fillStyle = solid ? ink('--on-event') : event ? ink('--event') : type; c.beginPath(); c.arc(x, y, disc / 2, 0, 7); c.fill();
    c.save(); c.translate(x - disc * 0.3, y - disc * 0.3); c.scale(disc * 0.6 / 16, disc * 0.6 / 16); c.fillStyle = solid ? ink('--event') : event ? ink('--on-event') : ink('--on-type'); c.fill(this.paths[it.kind] ?? this.paths.landmark, 'evenodd'); c.restore();
    if (!small) {
      c.font = font; c.textBaseline = 'middle'; c.fillStyle = text; c.fillText(it.text, 3 + disc + 5, y + 0.5);
      if (no) { c.globalAlpha = 0.72; c.fillText(it.no, 3 + disc + 5 + name + 6, y + 0.5); }
    }
    s = { image: c.canvas, w: w + PAD * 2, h: h + TIP + PAD * 2, box: { w, h } };
    this.sprites.set(key, s);
    return s;
  }
  // The name of a street, or the sign of an expressway. Like the other labels: measured once, and drawn once it shows.
  long({ text, rank, sign }) {
    const key = `street|${text}`; let m = this.sizes.get(key);
    if (m) return m;
    const font = `700 ${sign || rank > 1 ? 12 : 13.5}px ${FACE}`;
    this.c.font = font; const wide = this.c.measureText(text).width;
    this.sizes.set(key, m = { font, wide: sign ? Math.ceil(wide) + 14 : wide });
    return m;
  }
  road(it) {
    const key = `street|${it.text}`; let s = this.sprites.get(key);
    if (s) return s;
    const { ink, dpr } = this, { font, wide } = this.long(it), c = document.createElement('canvas').getContext('2d'), w = Math.ceil(wide) + (it.sign ? 0 : 6), h = 20;
    c.canvas.width = w * dpr; c.canvas.height = h * dpr; c.scale(dpr, dpr); c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    if (it.sign) { rounded(c, 1, 1, w - 2, h - 2, 5); c.fillStyle = '#4b5661'; c.fill(); c.strokeStyle = '#ffffffb0'; c.lineWidth = 1.2; c.stroke(); }
    else { c.lineWidth = 3.4; c.strokeStyle = ink('--name-halo'); c.strokeText(it.text, w / 2, h / 2 + 0.5); }
    c.fillStyle = it.sign ? '#fff' : ink('--name'); c.fillText(it.text, w / 2, h / 2 + 0.5);
    this.sprites.set(key, s = { image: c.canvas, w, h });
    return s;
  }
  // On an iPhone each drawn label takes about 0.2 MB, so the ones you've left behind are thrown away. An emptied canvas gives its memory back at once.
  tidy(t) { for (const [key, s] of this.sprites) if (t - s.used > 5000) { s.image.width = 0; this.sprites.delete(key); } }

  // Where a label points: the roof of its building. When the roof is above the screen, it slides down the building to where you can still see it.
  seat(it, w, h) {
    const { town } = this, [x, y, deep] = town.project(it.x, it.y, town.rise(it.high, it.x, it.y), w, h), low = 40;
    return [x, y < low && it.high > 12 ? Math.min(low, town.project(it.x, it.y, 0, w, h)[1]) : y, deep];
  }
  // Half the width of a place's building, on the screen.
  half(it, deep) { return (it.half ?? 0) * 2 ** this.map.getZoom() / 78271.517 * this.town.focus / deep; }
  // How far a label may move sideways to stay on the screen: as far as its building is wide.
  slide(it, x, deep, wide, w, must) {
    const { left, right } = this.cover, most = Math.max(must ? wide / 2 - 12 : 0, this.half(it, deep) * 0.85);
    return Math.max(-most, Math.min(most, Math.max(left + 8 + wide / 2 - x, 0) + Math.min(w - right - 8 - wide / 2 - x, 0)));
  }

  // Decides who shows, a few times a second. In between, names just move along with the map.
  // Names must stay calm while you drive: what's already there keeps its place unless something much more important needs it,
  // and something new only comes in when there's clearly room for it, twice in a row.
  place(w, h, t) {
    const { town, map } = this, m = town.m, focus = town.focus, { left, right, bottom } = this.cover, taken = [], list = [], next = new Map();
    // A spot can also be kept for a name that isn't there yet (maybe). A block number that's already on the map only leaves for what you can see.
    const hits = (b, gap = 0, seen = false) => taken.some(t => !(seen && t.maybe) && b.x - gap < t.x + t.w && t.x < b.x + b.w + gap && b.y - gap < t.y + t.h && t.y < b.y + b.h + gap);
    const on = id => { const s = this.shown.get(id); return s && !s.going ? s : null; }, wants = new Map(), again = (id, times = 2) => { const n = (this.wants.get(id) ?? 0) + 1; wants.set(id, n); return n >= times; };
    const zoom = map.getZoom(), near = zoom > 14.8, island = zoom < 12;   // island: all of Singapore on one screen. Then there are only symbols, no names
    let passed = 1e9;   // lower on the screen than this: behind you. Only while the map follows you
    if (this.me) { const [x, y] = town.project(this.me.x, this.me.y, 0, w, h); taken.push({ x: x - 17, y: y - 15, w: 34, h: 30 }); if (this.driving) passed = y + 24; }
    this.pointAway(w, h);
    for (const k of this.chips) taken.push({ x: k.x - 36, y: k.y - 15, w: 72, h: 30 });
    taken.push(...this.buttons);   // room for the round buttons
    for (const it of this.items) {
      const deep = m[3] * it.x + m[7] * it.y + m[15];
      const was = on(it.id), rank = it.rank ?? 2;
      // The famous places show from far, small ones only once you're close.
      if (deep < focus * 0.25 || deep > focus * (it.kind === 'event' || it.kind === 'rain' || it.picked ? 9 : near ? [2.7, 2.7, 2.2, 1.65][rank] : 3.4) * (was ? 1.12 : 1)) continue;
      const [x, y] = this.seat(it, w, h);
      if (x < -200 || y < -10 || x > w + 200 || y > h - bottom + 40) continue;
      if (!near && !['event', 'road', 'rain'].includes(it.kind) && !it.picked && rank > (zoom > 13.6 ? 2 : island ? 0 : 1)) continue;
      if (it.kind === 'condo' && zoom < 15.4) continue;
      list.push({ it, x, y, deep, order: (it.picked ? 0 : it.type === 'street' ? 3.5 : FIRST[it.kind] ?? 6) * 10 + rank * 7 + Math.min(9, 5 * Math.abs(deep / focus - 1)) - (!was ? 0 : was.small ? 6 : 24) });
    }
    list.sort((a, b) => a.order - b.order);
    const room = near ? w * h / 9500 : w * h / 13000; const done = []; let names = 0, icons = 0;
    this.pins(this.shown, w, h);   // the lines on the map now
    const roads = this.streets ? this.along(w, h, taken, hits, next, on, again, passed, t) : null; let early = () => { this.distances(w, h, taken, hits, next, on, again); if (roads) { this.around(w, h, taken, hits, next, on, again); roads(true); } };
    for (const { it, x, y, deep, order } of list) {
      if (early && order >= 30) { early(); early = null; }   // events and trouble on the road come first, then areas and main roads
      if (it.kind === 'event' && !it.picked && this.outside.has(it.place)) continue;   // an arrow at the edge is for those
      if (done.some(d => d.text === it.text && Math.hypot(d.x - it.x, d.y - it.y) < 600)) continue;   // on two lists, like a mall with clubs: one name is enough
      const must = it.kind === 'event' && !island || it.picked, { w: wide, h: high } = this.measure(it, false), before = this.shown.get(it.id), was = on(it.id), had = was && !was.small, named = had && !(it.picked && was.aside), last = named ? was : null;   // what you tapped goes back above its building once there's room
      const tall = it.high > 12 ? town.project(it.x, it.y, 0, w, h)[1] - y : 0;   // on a tower there's also room further down its side
      const seat = (lift, side) => ({ x: x + side + this.slide(it, x + side, deep, wide, w, must) - wide / 2 - 2, y: y - lift - TIP - high - 2, w: wide + 4, h: high + TIP + 2 });
      const edge = named ? -3 : must ? 3 : 9;
      const seen = b => b.x > left + edge && b.x + b.w < w - right - edge && b.y >= edge && b.y + b.h <= h - bottom - edge;
      // Straight above first, then beside it on the same roof, then higher up, then at the foot of a low, wide building. An event may also stand aside or below, with a line back to where it is.
      const roof = this.half(it, deep) * 0.6;
      const sides = roof > 14 ? [[0, roof], [0, -roof], [16, roof], [16, -roof]] : [];
      // A name that has to make way goes high at once: one big step is calmer than three small ones.
      const tries = [...(named ? [...sides.slice(0, 2), [54, 0], [34, 0], [16, 0], [0, 0]] : [[0, 0], [16, 0], ...sides, [34, 0], [54, 0]]), ...(must ? [0.45, 0, 0.95].flatMap(far => [16, 34, -52, -80, 54, -108, 80, 106, -136, 132].flatMap(l => [[l, -wide * far], [l, wide * far]])) : []), ...[-26, -52].filter(l => -l < tall * 0.8).map(l => [l, 0]), ...(roof > 14 && tall > 8 && it.high < 45 ? [[-tall, 0], [-tall, roof], [-tall, -roof]] : [])];
      const fits = (lift, side, gap) => { const box = seat(lift, side); return seen(box) && !hits(box, gap) ? { lift, side, small: false, box, aside: must && (side !== 0 || lift < 0 && -lift > tall) } : null; };
      const may = must || !island && names < room && (named || y < passed) && (!was?.small || t - was.since > 1600);
      let spot = may && last ? fits(last.lift, last.side, -4) : null;   // it stays where it is if it can
      // A name that has to move takes a place with some extra room, so it doesn't have to move again right away.
      // The name of a place you've passed doesn't move any more: it leaves, and doesn't come back.
      for (const gap of !may || spot || named && !must && y > passed ? [] : named ? [8, -2] : [must ? 0 : 4]) { for (const [lift, side] of tries) if ((spot = fits(lift, side, gap))) break; if (spot) break; }
      if (!spot && it.picked && seen(seat(0, 0))) spot = { lift: 0, side: 0, small: false, box: seat(0, 0) };   // what you just tapped always shows its name
      if (!spot && it.kind !== 'condo' && (must || icons < (island ? 40 : 26))) {   // no room for the name: only the icon. An event always gets at least that
        const b = { x: x - 11, y: y - 28, w: 22, h: 28 }, rim = was ? -2 : 6;
        if (b.x > left + rim && b.y > rim && b.x + b.w < w - right - rim && b.y + b.h < h - bottom - rim && (must || !hits(b, was ? -3 : 3))) spot = { lift: 0, side: 0, small: true, box: b };
      }
      if (!spot) continue;
      taken.push(spot.box);
      const change = !was || was.small !== spot.small;
      if (change && !must && !(named && spot.small) && (t - (this.left.get(it.id) ?? -1e9) < 1600 || !again(it.id))) {   // not yet: its place is kept, and an icon stays an icon for now
        spot.box.maybe = true;
        if (!was) continue;
        taken.push({ x: x - 11, y: y - 28, w: 22, h: 28 });
        spot = { lift: 0, side: 0, small: true, box: spot.box };
      }
      if (spot.small) icons++; else { names++; done.push(it); }
      const { box, lift, aside } = spot, mid = box.x + box.w / 2 - x, pin = spot.small || !aside && lift <= 6 ? null : aside ? [0, Math.max(box.x + 16 - x, Math.min(box.x + box.w - 16 - x, 0)), box.y + box.h / 2 - y] : [mid * 0.6, mid, -lift];
      next.set(it.id, { it, ...spot, pin, fade: before ? before.fade : 0, since: change && was?.small !== spot.small ? t : was?.since ?? t, up: had && !spot.small ? before.up : null, over: before?.over });
    }
    early?.(); this.pins(next, w, h); roads?.(false);
    if (this.numbers && town.v && zoom > 15.3) this.count(w, h, taken, hits, next, on, again, t);
    for (const [id, old] of this.shown) if (!next.has(id)) { if (!old.going) this.left.set(id, t); if (old.fade > 0.05) next.set(id, { ...old, going: true }); }
    for (const [id, when] of this.left) if (t - when > 2000) this.left.delete(id);
    this.shown = next; this.wants = wants;
    if (wants.size && !this.soon) this.soon = setTimeout(() => { this.soon = 0; this.draw(); }, 260);   // also when nothing moves
  }
  // The lines from places to their names, and the yellow dots of events whose name stands aside. Block numbers, street names and distances keep clear of them.
  pins(names, w, h) {
    this.lines = []; this.dots = [];
    for (const { it, pin, aside, going } of names.values()) if (pin && !going) {
      const [x, y] = this.seat(it, w, h);
      this.lines.push([x + pin[0], y, x + pin[1], y + pin[2]]); if (aside) this.dots.push({ x: x - 7, y: y - 7, w: 14, h: 14 });
    }
  }
  // How a street lies on the screen at a spot: where, how it's turned, and how many pixels one metre of it takes. A name never stands on its head.
  lie(x, y, way, w, h, before) {
    const { town } = this, dx = Math.cos(way), dy = Math.sin(way), [px, py] = town.project(x, y, 0, w, h), [qx, qy] = town.project(x + dx * 16, y + dy * 16, 0, w, h);   // 4 metres on
    let turn = Math.atan2(qy - py, qx - px);
    if (before != null && Math.cos(turn - before) < 0) turn += Math.PI;   // the same way up as before, also when the road stands straight up on the screen
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(turn) > Math.PI / 2 + (before == null ? 0 : 0.2)) turn -= Math.sign(turn) * Math.PI;
    return { px, py, turn, tight: 1 - 0.18 * Math.abs(Math.sin(turn)), metre: Math.hypot(qx - px, qy - py) / 4 };   // tight: along a road that runs away from you the letters are a bit narrower, as if they lay on it
  }
  // Names of areas, like Orchard or Bugis. Only when you look from far away.
  around(w, h, taken, hits, next, on, again) {
    const { left, right, bottom } = this.cover;
    if (this.map.getZoom() > 14.6) return;
    for (const { id, text, x, y } of this.areas) {
      const it = { id, kind: 'street', text, rank: 0, x, y, high: 0, way: null }, was = on(id), [px, py, deep] = this.town.project(x, y, 0, w, h), { wide } = this.long(it), b = { x: px - wide / 2 - 2, y: py - 9, w: wide + 4, h: 18 }, rim = was ? 0 : 7;
      if (deep < 0 || b.x < left + rim || b.y < rim || b.x + b.w > w - right - rim || b.y + b.h > h - bottom - rim || hits(b, was ? -3 : 6)) continue;
      taken.push(b);
      if (was || again(id)) next.set(id, { it, fade: this.shown.get(id)?.fade ?? 0 });
    }
  }
  // In a design with distance rings, each one tells once how far it is: ahead of you, a bit to the side, where there's room for it. It stays at that spot of its ring as long as you can read it there.
  distances(w, h, taken, hits, next, on, again) {
    const { me, town, marks } = this, { left, right, bottom } = this.cover;
    if (!this.rings || !me) return;
    const ahead = Math.round(this.map.getBearing() / 10) * 10;
    for (const [metres, text] of RINGS) for (const way of [marks.get(metres), ...[-30, 30, -50, 50, -10, 10, -70, 70, -90, 90].map(side => ahead + side)]) {
      if (way == null) continue;
      const id = `${text} ${way}`, was = on(id), { wide } = this.long({ text, rank: 2 }), ring = [Math.sin(way * Math.PI / 180) * metres * 4, -Math.cos(way * Math.PI / 180) * metres * 4], x = me.x + ring[0], y = me.y + ring[1];
      const [px, py, deep] = town.project(x, y, 0, w, h), b = { x: px - wide / 2 - 2, y: py - 8, w: wide + 4, h: 16 }, rim = was ? 0 : 6;
      if (deep < 0 || b.x < left + rim || b.y < rim || b.x + b.w > w - right - rim || b.y + b.h > h - bottom - rim || hits(b, was ? -3 : 5) || this.lines.some(l => through(l, b))) continue;
      taken.push(b); marks.set(metres, way);
      if (was || again(id)) next.set(id, { it: { id, kind: 'street', text, rank: 2, x, y, ring, high: 0, way: null }, fade: this.shown.get(id)?.fade ?? 0 });
      break;
    }
  }
  // The rings go over the buildings, like on a radar screen, and move with you.
  circles(w, h) {
    const { c, me, town } = this;
    for (const { it } of this.shown.values()) if (it.ring) { it.x = me.x + it.ring[0]; it.y = me.y + it.ring[1]; }
    c.globalAlpha = 0.7; c.strokeStyle = this.ink('--name'); c.lineWidth = 1.7; c.beginPath();
    for (const [metres] of RINGS) for (let i = 0, pen = false; i <= 120; i++) {
      const a = i * Math.PI / 60, [x, y, deep] = town.project(me.x + Math.sin(a) * metres * 4, me.y - Math.cos(a) * metres * 4, 0, w, h), seen = deep > town.focus * 0.1;   // not what's behind the camera
      if (seen) pen ? c.lineTo(x, y) : c.moveTo(x, y);
      pen = seen;
    }
    c.stroke(); c.globalCompositeOperation = 'destination-out';   // a gap for each distance, so the ring doesn't run through it
    for (const { it, fade } of this.shown.values()) if (it.ring) { const [x, y] = this.seat(it, w, h), { wide } = this.long(it); c.globalAlpha = fade; c.fillRect(x - wide / 2 - 1, y - 8, wide + 2, 16); }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }
  // Street names lie along their road, on a straight piece where you can read all of the name: no building in front, no other name over it, not across the edge.
  // They come in two turns: the main roads before the places, the small streets with what's left. So this gives back a function that takes a turn.
  along(w, h, taken, hits, next, on, again, passed, t) {
    const { town } = this, { left, right, bottom } = this.cover, { m, focus } = town, [cx, cy] = town.at, zoom = this.map.getZoom(), wide = 1600 * 2 ** (16.5 - zoom), metre = 2 ** zoom / 78271.517, least = smallest(zoom), list = [], mine = [];
    const there = [...this.shown.values()].filter(s => s.hit && !s.going).map(s => s.hit);   // the places' names on the map now
    for (const roads of [this.streets, this.rest]) if (roads) for (const [from, to] of roads.near(focus * 1.9)) for (let s = from; s < to; s++) {
      const { at, signs } = roads, x = at[s * 4], y = at[s * 4 + 1], deep = (m[3] * x + m[7] * y + m[15]) / focus;
      if (deep < 0.45 || deep > 1.85) continue;
      const rank = at[s * 4 + 3] >> 12;
      if ((rank > least || (at[s * 4 + 2] & 255) * metre / deep < 19) && !signs[at[s * 4 + 3] & 4095]) continue;   // 19: too short for even the shortest name
      const id = roads.id(s), was = on(id);
      list.push({ roads, s, id, was, rank, order: rank * 0.35 + Math.hypot(x - cx, y - cy) / wide - (was ? 1.2 : 0) });
    }
    list.sort((a, b) => a.order - b.order);
    return main => {
      if (!main && least < 3) return;   // from far there are only main roads
      let room = Math.round(w * h / (main ? 70000 : 24000)) - mine.length, looks = 100;
      for (const { roads, s, id, was, rank } of list) {
        if (room <= 0 || looks <= 0) break;
        if (main && rank > 1 || next.has(id) || !was && t - (this.left.get(id) ?? -1e9) < 1600) continue;
        const { names, at, signs } = roads, text = names[at[s * 4 + 3] & 4095], sign = signs[at[s * 4 + 3] & 4095], way = (at[s * 4 + 2] >> 8) / 256 * Math.PI, straight = at[s * 4 + 2] & 255, dx = Math.cos(way), dy = Math.sin(way);
        for (const far of was ? [was.it.far] : sign ? [0] : [0, -20, 20]) {   // metres along the road
          const x = at[s * 4] + dx * far * 4, y = at[s * 4 + 1] + dy * far * 4, { px, py, turn, tight, metre } = this.lie(x, y, way, w, h, was?.turn), wide = this.long({ text, rank, sign }).wide * (sign ? 1 : tight), need = wide / 2 / metre;   // half of the name, in metres
          if (px < left || py < 0 || px > w - right || py > h - bottom || !was && py > passed || mine.some(d => d.it.text === text && Math.hypot(d.px - px, d.py - py) < 420)) break;
          if (!sign && need > (straight - Math.abs(far)) * (was ? 1.25 : 1.08)) continue;
          // Small boxes in a row, so a name that lies at an angle takes only the room it needs.
          const n = sign ? 1 : Math.max(2, Math.ceil(wide / 13)), c = Math.cos(turn), e = Math.sin(turn), [bw, bh] = sign ? [wide, 18] : [13, 13], rim = was ? 0 : 7, row = [];
          for (let i = 0; i < n; i++) { const f = n < 2 ? 0 : (i / (n - 1) - 0.5) * (wide - 13); row.push({ x: px + c * f - bw / 2, y: py + e * f - bh / 2, w: bw, h: bh }); }
          if (row.some(b => b.x < left + rim || b.y < rim || b.x + b.w > w - right - rim || b.y + b.h > (was ? h - bottom : Math.min(h - bottom - 7, passed - 84)) || hits(b, was ? -3 : 6) || this.lines.some(l => through(l, b)))) continue;   // a new one stays well ahead of you, or it would be gone again in a moment
          if (!was && main && row.some(b => there.some(t => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h))) continue;   // a new name doesn't push away what's there
          looks--;
          const miss = (sign ? [0] : [-1, -0.5, 0, 0.5, 1]).some(f => town.hidden(x + dx * need * 4 * f, y + dy * need * 4 * f, 1)) ? (was?.miss ?? 0) + 1 : 0;
          if (miss > (was ? 6 : 0)) continue;   // a tower passing in front for a second doesn't make it blink
          taken.push(...row);
          if (!was && !again(id, 4)) { for (const b of row) b.maybe = true; break; }   // free for a second, so not just in a gap between two towers. Its place is kept until then
          const put = { it: { id, kind: 'street', text, rank, sign, x, y, high: 0, way, far }, fade: this.shown.get(id)?.fade ?? 0, miss, turn, px, py };
          mine.push(put); next.set(id, put); room--;
          break;
        }
      }
    };
  }
  // Block numbers go on the roof of their own building, only where the roof can be seen and is wide enough.
  count(w, h, taken, hits, next, on, again, t) {
    const { town } = this, { left, right, bottom } = this.cover, { label, kind, numbers } = town, scale = 0.25 * 2 ** this.map.getZoom() / 78271.517, list = [];
    const named = new Set([...next.values()].filter(s => s.it.no && !s.small).map(s => `${s.it.no}|${Math.round(s.it.x / 160)}|${Math.round(s.it.y / 160)}`));
    for (const [from, to] of town.seen ?? []) for (let s = from; s < to; s++) {
      const no = numbers[s];
      if (!no) continue;
      const x = label[s * 3], y = label[s * 3 + 1], deep = town.m[3] * x + town.m[7] * y + town.m[15];
      if (deep < town.focus * 0.45 || deep > town.focus * 2.1) continue;
      const id = `n${s}`, was = on(id), wide = kind[s * 4 + 3] * 4 * scale * town.focus / deep, need = no.length * 6.4 + 4;
      if (wide < need * (was ? 0.52 : 0.64) || wide < (was ? 10 : 12.5)) continue;
      list.push({ id, was, s, no, x, y, deep, need, order: Math.abs(deep / town.focus - 1) - (was ? 1.2 : 0) });
    }
    list.sort((a, b) => a.order - b.order);
    // A number under a line or a yellow dot steps aside, but stays on its own roof.
    let room = 60; const { dots, lines } = this, clear = b => !dots.some(d => b.x < d.x + d.w && d.x < b.x + b.w && b.y < d.y + d.h && d.y < b.y + b.h) && !lines.some(l => through(l, b));
    for (const n of list) {
      if (!room) break;
      if (!n.was && t - (this.left.get(n.id) ?? -1e9) < 1600 || named.has(`${n.no}|${Math.round(n.x / 160)}|${Math.round(n.y / 160)}`)) continue;
      const { id, was } = n, high = label[n.s * 3 + 2] / 10, rise = town.rise(high, n.x, n.y), [x, top] = town.project(n.x, n.y, rise, w, h), rim = was ? -2 : 4, far = n.need / 2 + 9;
      const at = ([dx, dy]) => ({ x: x + dx - n.need / 2, y: top + dy - 8, w: n.need, h: 16 }), mine = ([dx, dy]) => !dx && !dy || (was ? [0] : [-0.25, 0, 0.25]).every(f => town.owns(n.s, ...town.below(x + dx + n.need * f, top + dy, rise, w, h)));
      const move = [was?.move ?? [0, 0], [0, 0], [0, 16], [0, -16], [far, 0], [-far, 0]].find(m => clear(at(m)) && mine(m)), b = move && at(move);
      if (!b || b.x < left + rim || b.y < rim || b.x + b.w > w - right - rim || b.y + b.h > h - bottom - rim || hits(b, was ? -4 : 2, was)) continue;
      const miss = town.hidden(n.x, n.y, rise + 1) ? (was?.miss ?? 0) + 1 : 0;   // a tower passing in front for a moment doesn't make it blink
      if (miss > (was ? 2 : 0) || !was && !again(id)) continue;
      taken.push(b); room--;
      next.set(id, { it: { id, kind: 'number', text: n.no, x: n.x, y: n.y, high }, move, dx: was?.dx, dy: was?.dy, fade: this.shown.get(id)?.fade ?? 0, miss });
    }
  }
  // Events outside the view: a small yellow arrow at the edge with the minutes, so you know which way they are.
  // Only three, so they stay easy to read: what's on now first, then the nearest. The list has them all.
  // They count from where you are, so while you look at another part of the map there are none.
  pointAway(w, h) {
    this.chips = []; this.outside = new Set();
    if (!this.me) return;
    const { left, right, bottom } = this.cover, p = this.map.getPitch() * Math.PI / 180, turn = this.map.getBearing() * Math.PI / 180, [mx, my, ahead] = this.town.project(this.me.x, this.me.y, 0, w, h), one = new Map();
    for (const it of this.items) if (it.kind === 'event' && it.min != null && !(one.get(it.place)?.on >= it.on)) one.set(it.place, it);
    for (const it of one.values()) {
      const [x, y, deep] = this.town.project(it.x, it.y, 0, w, h);
      if (!(deep > 0 && x > left + 4 && y > 4 && x < w - right - 4 && y < h - bottom - 4)) this.outside.add(it.place);
    }
    if (!(ahead > 0 && mx > left && my > 0 && mx < w - right && my < h - bottom)) return;
    const L = left + 36, T = 20, R = w - right - 36, B = h - bottom - 34;
    const free = (x, y) => x >= L && x <= R && y >= T && y <= B && !this.chips.some(k => Math.abs(k.x - x) < 72 && Math.abs(k.y - y) < 28) && !this.buttons.some(b => x + 34 > b.x && x - 34 < b.x + b.w && y + 14 > b.y && y - 14 < b.y + b.h);
    for (const it of [...one.values()].filter(it => this.outside.has(it.place)).sort((a, b) => b.on - a.on || a.min - b.min).slice(0, 3)) {
      const dx = it.x - this.me.x, dy = it.y - this.me.y, a = dx * Math.cos(turn) + dy * Math.sin(turn), b = (-dx * Math.sin(turn) + dy * Math.cos(turn)) * Math.cos(p), size = Math.hypot(a, b) || 1, ux = a / size, uy = b / size;
      const k = Math.min(ux > 0 ? (R - mx) / ux : ux < 0 ? (L - mx) / ux : 1e9, uy > 0 ? (B - my) / uy : uy < 0 ? (T - my) / uy : 1e9);
      const x = Math.min(R, Math.max(L, mx + ux * k)), y = Math.min(B, Math.max(T, my + uy * k)), side = x <= L + 1 || x >= R - 1;
      // Taken already, or a round button is there: along the edge, as little as possible.
      for (let n = 0; n < 64; n++) {
        const far = Math.ceil(n / 2) * (n % 2 ? 8 : -8), at = side ? [x, y + far] : [x + far, y];
        if (free(...at)) { this.chips.push({ x: at[0], y: at[1], angle: Math.atan2(uy, ux), it }); break; }
      }
    }
  }
  draw() {
    const { map, town, canvas, c, cover } = this;
    if (!town.m || !this.ink) return;
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1), t = performance.now();
    if (dpr !== this.dpr) { this.dpr = dpr; this.tidy(Infinity); }
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); this.later = 0; }
    if (t >= (this.later ?? 0)) { this.place(w, h, t); this.later = t + 240; }
    const step = Math.min(1, (t - (this.last ?? 0)) / 160); this.last = t;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    if (this.rings && this.me) this.circles(w, h);
    let busy = false;
    const all = [...this.shown.values()].map(s => { const [x, y, deep] = this.seat(s.it, w, h); return { s, x, y, deep }; }).sort((a, b) => b.deep - a.deep);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const late = [], glide = (now, goal) => now == null || this.still.matches || Math.abs(goal - now) < 0.5 ? goal : (busy = true, now + (goal - now) * step * 0.6);   // to a new spot in one calm move, instead of a jump
    // A street name or number at the edge leaves as soon as it touches it, and is never drawn in half. Half its width and height, and how much is still fine.
    const cut = (s, x, y, a, b, fine) => { const out = Math.max(cover.left - x + a, x + a - w + cover.right, b - y, y + b - h + cover.bottom) - fine; if (out > 0 && !s.going) { s.going = busy = true; this.left.set(s.it.id, t); } return out > 6; };
    for (const { s, x, y, deep } of all) {
      const goal = s.going ? 0 : 1;
      if (s.fade !== goal) { s.fade = goal ? Math.min(1, s.fade + step) : Math.max(0, s.fade - step); busy = true; }
      if (deep < 0 || !s.fade) continue;
      c.globalAlpha = s.fade;
      if (s.it.kind === 'number') {
        const left = x + (s.dx = glide(s.dx, s.move[0])), top = y + (s.dy = glide(s.dy, s.move[1]));
        if (cut(s, left, top, s.it.text.length * 3.2 + 2, 8, 2)) continue;
        c.font = `700 11px ${FACE}`; c.lineWidth = 3; c.strokeStyle = this.ink('--number-halo'); c.strokeText(s.it.text, left, top); c.fillStyle = this.ink('--number'); c.fillText(s.it.text, left, top);
      }
      else if (s.it.kind === 'street') {
        const p = this.road(s.it), { turn, tight } = s.it.sign || s.it.way == null ? { turn: 0, tight: 1 } : this.lie(s.it.x, s.it.y, s.it.way, w, h, s.turn), long = p.w * tight / 2 - 3, cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
        p.used = t; s.turn = turn; if (cut(s, x, y, cos * long + sin * 7, sin * long + cos * 7, 0)) continue;
        c.save(); c.translate(x, y); c.rotate(turn); c.scale(tight, 1); c.drawImage(p.image, -p.w / 2, -p.h / 2, p.w, p.h); c.restore();
      }
      else late.push({ s, x, y, deep });
    }
    c.globalAlpha = 1;
    if (this.me) this.puck(w, h);
    late.sort((a, b) => (a.s.it.kind === 'event') - (b.s.it.kind === 'event') || !!b.s.small - !!a.s.small);   // an event without room for its name still shows its star, but under the names of the others
    // First the lines from each place to its name, so they never run over another name.
    for (const l of late) {
      const { s, x, y, deep } = l, event = s.it.kind === 'event', p = l.p = this.sprite(s.it, s.small, s.aside);
      p.used = t;
      s.up = glide(s.up, s.lift); s.over = glide(s.over, s.side);
      const lift = s.up, shift = s.small ? 0 : s.over + this.slide(s.it, x + s.over, deep, p.box.w, w, event || s.it.picked);
      l.left = x + shift - p.w / 2; l.top = y - lift - TIP - p.box.h - PAD;
      // Never half a name at the edge: it leaves as soon as it touches one.
      const a = l.left + PAD, b = l.top + PAD, out = s.small ? 0 : Math.max(cover.left - a, a + p.box.w - w + cover.right, -b, b + p.box.h - h + cover.bottom);
      if (out > 4 && !s.going) { busy = true; if (event || s.it.picked) this.later = 0; else { s.going = true; this.left.set(s.it.id, t); } }   // an event looks for a new spot right away
      if (l.gone = out > 12) continue;
      if (!s.aside && lift <= 6) continue;
      c.globalAlpha = s.fade; c.strokeStyle = this.ink(event ? '--event' : '--pill-ink'); c.lineWidth = event ? 2 : 1.5; c.beginPath(); c.moveTo(s.aside ? x : x + shift * 0.6, y);
      s.aside ? c.lineTo(Math.max(a + 14, Math.min(a + p.box.w - 14, x)), b + p.box.h / 2) : c.lineTo(x + shift, y - lift - 2);
      c.stroke();
      if (s.aside) for (const [r, color] of event ? [[6, '--on-event'], [4.5, '--event']] : [[6, '--pill'], [4.5, '--pill-ink']]) { c.fillStyle = this.ink(color); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }   // a dot where it really is
    }
    for (const { s, p, left, top, gone } of late) {
      if (gone) { s.hit = null; continue; }
      c.globalAlpha = s.fade; c.drawImage(p.image, left, top, p.w, p.h);
      s.hit = { x: left + PAD, y: top + PAD, w: p.box.w, h: p.box.h + TIP };
    }
    c.globalAlpha = 1;
    for (const chip of this.chips) this.chip(chip);
    this.tidy(t);
    if (busy) this.again();
  }
  // Something is still fading or gliding, so draw again. While the map is drawing by itself that happens anyway.
  again() { this.next ??= requestAnimationFrame(() => { this.next = null; performance.now() - this.drawn < 60 ? this.again() : this.draw(); }); }
  puck(w, h) {
    const { c, map } = this, [x, y, deep] = this.town.project(this.me.x, this.me.y, 0, w, h);
    if (deep < 0) return;
    c.save(); c.translate(x, y); c.scale(1, Math.max(0.45, Math.cos(map.getPitch() * Math.PI / 180)));
    c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 6 * this.dpr; c.shadowOffsetY = 2 * this.dpr;
    c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 16, 0, 7); c.fill(); c.shadowColor = 'transparent';
    c.fillStyle = this.ink('--me');
    if (this.me.heading == null) { c.beginPath(); c.arc(0, 0, 10, 0, 7); c.fill(); }
    else { c.rotate((this.me.heading - map.getBearing()) * Math.PI / 180); c.beginPath(); c.moveTo(0, -12); c.lineTo(9, 9); c.lineTo(0, 4.5); c.lineTo(-9, 9); c.closePath(); c.fill(); }
    c.restore();
  }
  chip({ x, y, angle, it }) {
    const { c, ink } = this, text = `${it.min} min`;
    c.font = `700 13px ${FACE}`; const w = c.measureText(text).width + 18, h = 24;
    c.save(); c.translate(x, y); c.shadowColor = 'rgba(0,0,0,.4)'; c.shadowBlur = 4 * this.dpr;
    c.fillStyle = ink('--event');
    // The arrow sits on the rim, on the side the event is on.
    const r = Math.min(Math.abs(w / 2 / (Math.cos(angle) || 1e-6)), Math.abs(h / 2 / (Math.sin(angle) || 1e-6)));
    c.save(); c.translate(Math.cos(angle) * r, Math.sin(angle) * r); c.rotate(angle); c.beginPath(); c.moveTo(9, 0); c.lineTo(-3, -7); c.lineTo(-3, 7); c.closePath(); c.fill(); c.restore();
    c.beginPath(); rounded(c, -w / 2, -h / 2, w, h, h / 2); c.fill(); c.shadowColor = 'transparent';
    c.fillStyle = ink('--on-event'); c.fillText(text, 0, 0.5);
    c.restore();
  }
  // What is under a finger. A bit of extra room, because fingers are wide.
  at({ x, y }) {
    const inside = b => b && x > b.x - 8 && y > b.y - 8 && x < b.x + b.w + 8 && y < b.y + b.h + 8;
    const chip = this.chips.find(k => inside({ x: k.x - 34, y: k.y - 14, w: 68, h: 28 }));
    if (chip) return chip.it;
    return [...this.shown.values()].filter(s => s.it.kind !== 'number' && !s.going && inside(s.hit)).pop()?.it ?? null;
  }
}
