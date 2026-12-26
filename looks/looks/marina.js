// Marina Bay Sands as a model of its own, for every look. Three towers, each made of two slabs that lean together with a gap between them at the bottom,
// and on top one long curved deck like a ship, that sticks out past the northern tower. Its places on the ground come from the real outlines in town.bin.
//
// How to use it in a look:
//   import * as marina from './marina.js?v=bbf8939d';
//   prepare(town, gl) { marina.place(town); }          takes the old blocks away (only for the look that calls it) and puts the model on the graphics chip
//   programs: { sands: [vertex, fragment] }            your own program. The vertex shader starts with GLSL + HEIGHT + marina.SANDS and calls sands(), like form() for the other landmarks:
//       void main() { vec3 p = sands(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z, 1.); ... }
//     aFace: which way it faces, at every corner (vec3). aSpot: x = metres along the wall or the deck, y = metres up (deck: metres across), z = which part, see PART.
//     uEye: the camera in the same metres. uLook: put it into paint() like for a shape: vec4 c = paint(uLook, uMid.xy);
//   draw(town, gl, now) { marina.draw(town, 'sands', extra); }     draws all of it. Don't cull: both sides of a wall can be seen through the gap
//   marina.lines(town, 'mine', extra)                  its edges, one instance of a small quad per edge: location 0 = vec2 (0..1 along, 0..1 across), 1 = vec3 from, 2 = vec4 to + how important (1 outline, .5 inner edge, .25 rib)
// For shadows: draw it with a program of your own into town.picture after town.cast(), with p.xy * 4. + uCast * p.z.
// Plain data, if you'd rather build something else from it: MODEL = { at: [lng, lat], high, mesh: { at, face, spot, tris }, edges }. Metres, x = east, y = south, z = up.

import { Town } from '../base.js?v=bbf8939d';

export const PART = { bay: 0, garden: 1, end: 2, gap: 3, hull: 4, deck: 5, pool: 6, house: 7 };   // bay: the glass front to the city, garden: the balconies on the other side, end: the narrow sides that show the A shape, gap: the inner sides
const TOP = 193, DECK = 203, SLAB = 12;   // metres: where the towers end, the top of the deck, how thick one slab is
// Each tower's corners on the ground: south-west, north-west, south-east, north-east. from: where its top begins, seen from the west side. meet: how high the two slabs meet.
const TOWERS = [
  { sw: [-94.9, 111.3], nw: [-61.4, 63.3], se: [-51.9, 141], ne: [-18.4, 93], from: 13.2, meet: 84 },
  { sw: [-35.9, 17], nw: [-10.1, -38.3], se: [9.9, 38.3], ne: [35.9, -17], from: 15.2, meet: 78 },
  { sw: [8.9, -78.3], nw: [21.6, -123], se: [38.9, -69.8], ne: [53.6, -122.8], from: 6.6, meet: 56 },
];
const SPINE = [[-87, 138.5], [-72, 120.5], [-56.1, 100.4], [-29.9, 61], [-17.6, 40.6], [-0.6, 7.6], [13.2, -23.8], [24.9, -55.8], [36.6, -95.7], [42.4, -123], [47.4, -149], [49.8, -174.5]];   // the middle line of the deck, from south to north

function build() {
  const at = [], face = [], spot = [], tris = [], edges = [];
  const put = (p, n, u, v, part) => { at.push(...p); face.push(...n); spot.push(u, v, part); return at.length / 3 - 1; };
  const cross = (a, b, c) => { const u = [0, 1, 2].map(i => b[i] - a[i]), v = [0, 1, 2].map(i => c[i] - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map(x => x / l); };
  const quad = (a, b, c, d, n, uv, part) => { const [p, q, r, s] = [a, b, c, d].map((x, i) => put(x, n, ...uv[i], part)); tris.push(p, q, r, q, s, r); };   // a, b below, c, d above
  const edge = (a, b, much) => edges.push(...a, ...b, much);
  const between = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  for (const t of TOWERS) {
    const wide = Math.hypot(t.se[0] - t.sw[0], t.se[1] - t.sw[1]), long = Math.hypot(t.nw[0] - t.sw[0], t.nw[1] - t.sw[1]), end = t.from + SLAB * 2;
    const lean = z => 1 - Math.max(0, 1 - z / t.meet) ** 1.7;   // 0 on the ground, 1 where they meet: the legs spread out more and more towards the ground
    const west = z => t.from * lean(z), east = z => wide - (wide - end) * lean(z), spots = (z, x) => [[...between(t.sw, t.se, x / wide), z], [...between(t.nw, t.ne, x / wide), z]];   // at this height, so many metres from the west side: at the south end and at the north end
    const steps = [...Array.from({ length: 8 }, (_, i) => i * 5), 40, ...Array.from({ length: 5 }, (_, i) => 40 + (t.meet - 40) * (i + 1) / 5), TOP];   // 40 m: from there on towers are shown lower
    for (let i = 0; i + 1 < steps.length; i++) {
      const [z, Z] = [steps[i], steps[i + 1]], split = Z <= t.meet;
      for (const [x, part, far] of [[west, PART.bay, 0], [z => west(z) + SLAB, PART.gap, 1], [z => east(z) - SLAB, PART.gap, 0], [east, PART.garden, 1]]) {
        if (part === PART.gap && !split) continue;   // above, the slabs touch
        const [a, b] = spots(z, x(z)), [c, d] = spots(Z, x(Z)), n = cross(a, b, c), out = (n[0] * (t.se[0] - t.sw[0]) + n[1] * (t.se[1] - t.sw[1]) > 0) === (far === 1) ? 1 : -1;
        quad(a, b, c, d, n.map(k => k * out), [[0, z], [long, z], [0, Z], [long, Z]], part);
        for (const [p, q] of [[a, c], [b, d]]) edge(p, q, part === PART.gap ? 0.5 : 1);
      }
      for (const [x, X] of [[west, z => west(z) + SLAB], [z => east(z) - SLAB, east]]) for (const e of [0, 1]) {   // the narrow ends of both slabs
        const a = spots(z, x(z))[e], b = spots(z, X(z))[e], c = spots(Z, x(Z))[e], d = spots(Z, X(Z))[e], n = cross(a, b, c), out = (n[0] * (t.nw[0] - t.sw[0]) + n[1] * (t.nw[1] - t.sw[1]) > 0) === (e === 1) ? 1 : -1;
        quad(a, b, c, d, n.map(k => k * out), [[x(z), z], [X(z), z], [x(Z), Z], [X(Z), Z]], PART.end);
      }
    }
    for (const [x, X] of [[0, SLAB], [wide - SLAB, wide]]) { const [a, b] = spots(0, x), [c, d] = spots(0, X); for (const [p, q] of [[a, b], [c, d], [a, c], [b, d]]) edge(p, q, 0.5); }
    const [a, b] = spots(TOP, t.from), [c, d] = spots(TOP, end), [m, n] = spots(t.meet, t.from + SLAB), [M, N] = spots(TOP, t.from + SLAB); for (const [p, q] of [[a, b], [c, d], [m, n], [m, M], [n, N]]) edge(p, q, 0.5);   // the top, and the seam between the slabs
  }
  // The deck: slices across a smooth middle line. half: how wide, rounded at the south end, a bow at the north end.
  const curve = (i, k) => { const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map(j => SPINE[Math.min(SPINE.length - 1, Math.max(0, j))]); return [0, 1].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * k + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * k * k + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * k ** 3)); };
  const line = []; for (let i = 0; i + 1 < SPINE.length; i++) for (let k = 0; k < 16; k++) line.push(curve(i, k / 16)); line.push(SPINE.at(-1));
  const run = [0]; for (let i = 1; i < line.length; i++) run.push(run[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const all = run.at(-1), where = d => { let i = 1; while (i < run.length - 1 && run[i] < d) i++; return between(line[i - 1], line[i], (d - run[i - 1]) / (run[i] - run[i - 1])); };
  const half = d => 19.3 * Math.sqrt(1 - Math.max(0, 1 - d / 13) ** 2.6) * Math.sqrt(1 - Math.max(0, 1 - (all - d) / 62) ** 2.4);
  const stops = [0.02, 0.8, 2.5, 5, 9, 14, ...Array.from({ length: 24 }, (_, i) => 22 + i * (all - 22 - 62) / 23), ...[52, 42, 33, 25, 18, 12, 7, 3.5, 1.2, 0.02].map(x => all - x)];
  // One slice of the hull: how far out (of half) and how high. Flat on top, round below, like a boat.
  const HULL = [[-1, DECK], [-1, DECK - 1.6], [-0.93, DECK - 4], [-0.76, DECK - 6.8], [-0.5, DECK - 8.8], [-0.2, DECK - 9.8], [0.2, DECK - 9.8], [0.5, DECK - 8.8], [0.76, DECK - 6.8], [0.93, DECK - 4], [1, DECK - 1.6], [1, DECK]];
  const slice = d => { const [x, y] = where(d), p = where(Math.max(0, d - 1)), q = where(Math.min(all, d + 1)), l = Math.hypot(q[0] - p[0], q[1] - p[1]), way = [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; return { x, y, way, out: [-way[1], way[0]], h: half(d), d }; };   // out: towards the east
  const rings = stops.map(slice), on = (r, f, z) => [r.x + r.out[0] * r.h * f, r.y + r.out[1] * r.h * f, z], first = at.length / 3;
  for (const r of rings) HULL.forEach(([f, z], i) => {
    const a = HULL[Math.max(0, i - 1)], b = HULL[Math.min(HULL.length - 1, i + 1)], dx = (b[0] - a[0]) * 19, dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, side = dz / l, bow = (1 - Math.min(1, r.h / 19)) * Math.sign(r.d - all / 2) * 0.7;
    const n = [r.out[0] * side + r.way[0] * bow, r.out[1] * side + r.way[1] * bow, -dx / l], m = Math.hypot(...n) || 1; put(on(r, f, z), n.map(k => k / m), r.d, f * r.h, PART.hull);
  });
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k + 1 < HULL.length; k++) { const a = first + i * HULL.length + k, b = a + HULL.length; tris.push(a, b, a + 1, a + 1, b, b + 1); }
  const strip = (from, to, f, F, z, part) => { const list = [...new Set([...stops.filter(d => d > from && d < to), from, to])].sort((a, b) => a - b).map(slice); for (let i = 0; i + 1 < list.length; i++) { const r = list[i], s = list[i + 1]; quad(on(r, f, z), on(r, F, z), on(s, f, z), on(s, F, z), [0, 0, 1], [[r.d, f * r.h], [r.d, F * r.h], [s.d, f * s.h], [s.d, F * s.h]], part); } return list; };
  strip(stops[0], stops.at(-1), -1, 1, DECK, PART.deck);
  const pool = strip(108, 252, -0.94, -0.6, DECK + 0.25, PART.pool);   // the long pool on the edge above the city
  for (let i = 0; i + 1 < rings.length; i++) for (const f of [-1, 1]) { const r = rings[i], s = rings[i + 1]; edge(on(r, f, DECK), on(s, f, DECK), 1); edge(on(r, f * 0.76, DECK - 6.8), on(s, f * 0.76, DECK - 6.8), 0.25); }
  for (let i = 0; i + 1 < pool.length; i++) for (const f of [-0.94, -0.6]) edge(on(pool[i], f, DECK + 0.25), on(pool[i + 1], f, DECK + 0.25), 0.5);
  for (let d = 24; d < all - 4; d += 12) { const r = slice(d); for (let k = 0; k + 1 < HULL.length; k++) edge(on(r, ...HULL[k]), on(r, ...HULL[k + 1]), 0.25); }
  // Low houses on the deck: lifts and restaurants.
  for (const [d, size, f, F, high] of [[34, 26, -0.5, 0.35, 4.5], [70, 14, -0.1, 0.6, 3.6], [150, 24, -0.1, 0.62, 4.5], [236, 22, -0.1, 0.62, 4.5], [286, 16, -0.4, 0.4, 3.2]]) {
    const r = slice(d), s = slice(d + size), z = DECK + high, low = [on(r, f, DECK), on(r, F, DECK), on(s, F, DECK), on(s, f, DECK)], up = low.map(p => [p[0], p[1], z]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(low[i], low[j], up[i], up[j], cross(low[i], low[j], up[i]), [[0, DECK], [12, DECK], [0, z], [12, z]], PART.house); edge(up[i], up[j], 0.5); edge(low[i], up[i], 0.5); }
    quad(up[0], up[1], up[3], up[2], [0, 0, 1], [[0, 0], [1, 0], [0, 1], [1, 1]], PART.house);
  }
  return { at: new Float32Array(at), face: new Float32Array(face), spot: new Float32Array(spot), tris: new Uint16Array(tris), edges: new Float32Array(edges) };
}
const { edges, ...mesh } = build();
export const MODEL = { at: [103.860692, 1.283589], high: 207, mesh, edges };   // at: the middle of the middle tower
export const SANDS = `
uniform vec4 uMid; uniform float uDown; uniform vec3 uEye; uniform uvec4 uLook;
layout(location=0) in vec3 aAt; layout(location=1) in vec3 aFace; layout(location=2) in vec3 aSpot;
vec3 sands() { return vec3(aAt.xy, press(aAt.z) * uDown); }`;

const placed = new WeakMap();
// Takes the old blocks away and puts the model on the graphics chip. Safe to call from every look, and again after the phone has dropped the graphics.
export function place(town) {
  const { gl } = town; let me = placed.get(town);
  // (Town.prototype.near: once the town is drawn, town.near itself is a yes or no with the same name.)
  if (!me) { const old = Town.prototype.near.call(town, ...MODEL.at, 260).filter(b => b.top > 190 && b.top < 210), tower = old.find(b => b.foot === 0); if (!tower) return null; placed.set(town, me = { old: old.map(b => b.s), s: tower.s, mid: town.steps(...MODEL.at), chip: null }); }
  town.hide(me.old);   // counts for the look that's being prepared
  if (me.chip === town.b.corners) return me;   // still there
  me.chip = town.b.corners;
  const buffer = (data, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; };
  gl.bindVertexArray(null); me.body = gl.createVertexArray(); gl.bindVertexArray(me.body);
  [mesh.at, mesh.face, mesh.spot].forEach((data, i) => { buffer(data); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); }); buffer(mesh.tris, gl.ELEMENT_ARRAY_BUFFER);
  me.lines = gl.createVertexArray(); gl.bindVertexArray(me.lines); gl.bindBuffer(gl.ARRAY_BUFFER, town.b.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  buffer(edges); for (const [i, n, from] of [[1, 3, 0], [2, 4, 12]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, from); gl.vertexAttribDivisor(i, 1); }
  gl.bindVertexArray(null); return me;
}
// What every program of it needs to know, or null when it isn't in the picture.
function here(town) {
  const me = placed.get(town), m = town.m; if (!me) return null;
  const [x, y] = me.mid, r = 800, W = m[3] * x + m[7] * y + m[15], X = m[0] * x + m[4] * y + m[12], w = Math.hypot(m[3], m[7]) * r, k = me.s * 4;
  if (W - w > town.reach * 4.7 || W + w < 0 || Math.abs(X) > W + w + Math.hypot(m[0], m[4]) * r) return null;
  return { me, own: { uMid: ['uniform4f', x, y, MODEL.high, 0], uDown: ['uniform1f', town.sunk(me.s)], uLook: ['uniform4ui', town.kind[k] | town.kind[k + 1] << 8, town.kind[k + 2], 0, 0], uEye: ['uniform3f', (town.eye[0] - x) / 4, (town.eye[1] - y) / 4, town.eye[2]] } };
}
export function draw(town, name, extra) { const it = here(town), { gl } = town; if (!it) return; town.use(name, { ...extra, ...it.own }); gl.bindVertexArray(it.me.body); gl.drawElements(gl.TRIANGLES, mesh.tris.length, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null); }
export function lines(town, name, extra) { const it = here(town), { gl } = town; if (!it) return; town.use(name, { ...extra, ...it.own }); gl.bindVertexArray(it.me.lines); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, edges.length / 7); gl.bindVertexArray(null); }
