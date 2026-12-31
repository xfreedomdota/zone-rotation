// What REAL and HEAT share: one table with a character for every building, the shadows of the sun as a real shadow map,
// street lamps along the real roads, and pictures that are made once at the start (walls, roofs, tree tops, grain). Nothing is downloaded.
import { GLSL } from '../base.js?v=ee58594d';

export const HEAD = `${GLSL}precision highp sampler2DArray; precision highp sampler2DShadow;\n`;
export const dice = (a, b = 0) => { let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x51f15e, 0xc2b2ae35); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15; return (x >>> 0) / 4294967296; };
export const pick = (list, r) => list[Math.min(list.length - 1, r * list.length | 0)];

/* ---------- pictures made here ---------- */

// Sends a picture with a few layers to the graphics chip. It repeats, and has smaller copies of itself for things far away, so nothing flickers.
export function layers(gl, size, count, data, repeat = true) {
  const t = gl.createTexture(), kind = gl.TEXTURE_2D_ARRAY, wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.activeTexture(gl.TEXTURE7); gl.bindTexture(kind, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage3D(kind, 0, gl.RGBA8, size, size, count, 0, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.generateMipmap(kind);
  for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(kind, k, x);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic'); if (sharp) gl.texParameterf(kind, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  gl.bindTexture(kind, null); gl.activeTexture(gl.TEXTURE0); return t;
}
export const put = (gl, place, t) => { gl.activeTexture(gl.TEXTURE0 + place); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.activeTexture(gl.TEXTURE0); };

// A canvas of plain numbers: box(layer, x, y, w, h, [four numbers, null = leave it]). What sticks out on one side comes back on the other.
export function canvas(size, count) {
  const data = new Uint8Array(size * size * count * 4), m = size - 1;
  const box = (l, x, y, w, h, v) => { x = Math.round(x); y = Math.round(y); for (let j = 0; j < Math.round(h); j++) for (let i = 0; i < Math.round(w); i++) { const at = ((l * size + (y + j & m)) * size + (x + i & m)) * 4; for (let c = 0; c < 4; c++) if (v[c] != null) data[at + c] = v[c]; } };
  return { data, box, size };
}
// Soft random hills that repeat after `size` dots. n: how many hills across at the start, then finer and finer ones on top.
export function hills(size, n, octaves, seed) {
  const out = new Float32Array(size * size); let much = 1, sum = 0;
  for (let o = 0; o < octaves && n <= size; o++, n *= 2, much *= 0.55) {
    const step = size / n, at = Float32Array.from({ length: n * n }, (_, i) => dice(i, seed + o * 77)); sum += much;
    for (let y = 0; y < size; y++) { const v = y / step, j = v | 0, b = v - j, kb = b * b * (3 - 2 * b), r0 = j % n * n, r1 = (j + 1) % n * n; for (let x = 0; x < size; x++) { const u = x / step, i = u | 0, a = u - i, ka = a * a * (3 - 2 * a), i1 = (i + 1) % n, p = at[r0 + i], q = at[r0 + i1], r = at[r1 + i], s = at[r1 + i1]; out[y * size + x] += much * (p + (q - p) * ka + (r - p + (p - q - r + s) * ka) * kb); } }
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum; return out;
}
// Grain for everything: slow patches, middle patches, fine grain, long streaks.
export function grain(gl) {
  const S = 256, data = new Uint8Array(S * S * 4), a = hills(S, 4, 6, 11), b = hills(S, 16, 4, 23), c = hills(S, 64, 2, 37), d = hills(S, 8, 5, 51), byte = v => Math.min(255, Math.max(0, v));
  for (let i = 0; i < S * S; i++) { data[i * 4] = byte((a[i] - 0.5) * 420 + 128); data[i * 4 + 1] = byte((b[i] - 0.5) * 400 + 128); data[i * 4 + 2] = c[i] * 255; data[i * 4 + 3] = byte((d[i] - 0.5) * 420 + 128); }
  return layers(gl, S, 1, data);
}
// Four tree tops, seen from the side and a bit from above, each made of 150 small lumps: which way the leaves face (red, green), how deep between them (blue), and where there are any (alpha).
export function crowns(gl) {
  const S = 128, N = 4, data = new Uint8Array(S * S * N * 4), rough = hills(S, 16, 3, 91), fine = hills(S, 32, 2, 92), byte = v => Math.min(255, Math.max(0, v)), spot = i => (i + 0.5) / S * 2 - 1, dot = v => Math.min(S - 1, Math.max(0, Math.round((v + 1) / 2 * S - 0.5)));
  for (let l = 0; l < N; l++) {
    const flat = [0.74, 0.84, 0.66, 0.8][l], top = new Float32Array(S * S).fill(-9), nx = new Float32Array(S * S), ny = new Float32Array(S * S);
    for (let i = 0; i < 150; i++) {
      const a = i * 2.39996 + l, r = Math.sqrt((i + 0.5) / 150) * 0.84, X = Math.cos(a) * r + (dice(i, l * 9) - 0.5) * 0.14, Y = Math.sin(a) * r * flat + (dice(i, l * 9 + 1) - 0.5) * 0.14 - 0.02, Z = 0.62 * Math.sqrt(1 - r * r) + (dice(i, l * 9 + 2) - 0.5) * 0.16, R = 0.05 + 0.1 * dice(i, l * 9 + 3) ** 1.5, reach = R * 1.2;
      for (let y = dot(Y - reach), y1 = dot(Y + reach); y <= y1; y++) for (let x = dot(X - reach), x1 = dot(X + reach); x <= x1; x++) {
        const k = y * S + x, dx = spot(x) - X, dy = spot(y) - Y, q = R * R * (1 + (rough[k] - 0.5) * 0.8) - dx * dx - dy * dy; if (q <= 0) continue;
        const z = Z + Math.sqrt(q); if (z > top[k]) { top[k] = z; nx[k] = dx / R; ny[k] = dy / R; }
      }
    }
    for (let i = 0; i < S * S; i++) {
      const on = top[i] > -9, leaf = (fine[i] - 0.5) * 1.7, k = (l * S * S + i) * 4;
      data[k] = byte((nx[i] * 0.62 + spot(i % S) * 0.55 + leaf * 0.5) * 110 + 128); data[k + 1] = byte((ny[i] * 0.62 + spot(i / S | 0) / flat * 0.45 + leaf * 0.4) * 110 + 128);
      data[k + 2] = on ? byte(255 * (0.42 + 0.5 * top[i] + 0.55 * leaf)) : 90; data[k + 3] = on ? 255 : 0;
    }
  }
  return layers(gl, S, N, data, false);
}

/* ---------- a character for every building ---------- */

// One dot per building: how its walls are made + their colour, its roof + the roof's colour, which way it's turned, and a number of its own.
// Everything that stands on each other gets the same colours. choose(b, r) gives [front, colour, roof, roof colour]; r(n) is a random number of this building.
export function characters(town, gl, choose) {
  const { count, points, height, front, lead, more, kind, blind } = town, n = count.length, rows = Math.ceil(n / 256), data = new Uint8Array(256 * rows * 4);
  for (let s = 0, p = 0; s < n; s++) {
    let long = 0, dx = 1, dy = 0, area = 0, around = 0, shared = 0; const c = count[s];
    for (let i = 0; i < c; i++) { const a = (p + i) * 2, b = (p + (i + 1) % c) * 2, x = points[b] - points[a], y = points[b + 1] - points[a + 1], d = Math.hypot(x, y); if (d > long) { long = d; dx = x; dy = y; } around += d; area += points[a] * points[b + 1] - points[b] * points[a + 1]; if (blind[p + i >> 3] >> (p + i & 7) & 1) shared += d; }
    const g = s - (lead[s] || 0) & 65535, r = k => dice(g, k), b = { front: front[s] & 7, foot: height[s * 2] / 10, top: height[s * 2 + 1] / 10, m2: Math.abs(area) / 32, long: long / 4, kind: kind[s * 4], ridge: more[s] > 0, row: shared / around, corners: c }, [f, wall, roof, dye] = choose(b, r);
    const at = s * 4; data[at] = f | wall << 4; data[at + 1] = roof | dye << 4; data[at + 2] = Math.round((Math.atan2(dy, dx) / Math.PI + 2) % 1 * 255); data[at + 3] = (dice(g, 99) * 127 | 0) << 1 | (more[s] > 0 ? 1 : 0);
    p += c;
  }
  gl.activeTexture(gl.TEXTURE7); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, 256, rows, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, data); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); return t;
}
export const KIT = 'uniform usampler2D uKit; uvec4 kit(uint id) { return texelFetch(uKit, ivec2(id & 255u, id >> 8), 0); }\n';
// The colour of a place that's open now, and how strongly it shows: 0 = plain, closed or just a sight, about .5 = open, .85 = an event. Below 0 = a condo: those only get their colour on the roof line.
export const PLACE = `uniform sampler2D uKinds; uniform vec4 uEvent; uniform float uLit[24];
vec4 place(uvec4 look) {
  if (uLit[look.y & 255u] > 0.) return vec4(uEvent.rgb, .85);
  vec4 a = texelFetch(uKinds, ivec2(look.x & 255u, 0), 0); if (a.a == 0.) a = texelFetch(uKinds, ivec2(look.x >> 8, 0), 0);
  return vec4(a.rgb, abs(a.a - .5) < .03 ? -1. : a.a < .45 ? 0. : a.a * .6);
}\n`;

/* ---------- drawing ---------- */

// The town's list of wall corners once more, with two marks of our own. 4096: another house stands on this wall and goes straight on, so there's no roof edge, or a tower looks cut into slices.
// 2048: no line of colour along the top, for the same reason or because the neighbour's roof starts right there.
export function wallMarks(town, gl) {
  const { count, height, lead, firstCorner } = town, list = town.data.corners.slice(), groups = new Map(), n = count.length;
  for (let s = 0; s < n; s++) {
    const g = s - (lead[s] || 0) & 65535, a = firstCorner[s], b = a + count[s]; if (g !== s) (groups.get(g) ?? groups.set(g, [g]).get(g)).push(s);
    let shared = 0, area = 0; for (let i = a; i < b; i++) { if (list[i * 4 + 3] & 8192) shared++; area += list[i * 4] * list[i * 4 + 5] - list[i * 4 + 4] * list[i * 4 + 1]; }
    if (shared && !(shared === count[s] && height[s * 2] > 10 && Math.abs(area) > 16000)) for (let i = a; i < b; i++) if (list[i * 4 + 3] & 8192) list[i * 4 + 3] |= 2048;   // a wide canopy (over 500 square metres) stands free, although the list calls all its sides shared
  }
  for (const all of groups.values()) for (const s of all) for (const u of all) {
    const top = height[s * 2 + 1], foot = height[u * 2]; if (u === s || foot > top + 5 || foot <= height[s * 2] || height[u * 2 + 1] < top + 10) continue;   // u stands on s
    const near = i => { for (let k = firstCorner[u], e = k + count[u]; k < e; k++) if (Math.abs(list[i * 4] - list[k * 4]) < 4 && Math.abs(list[i * 4 + 1] - list[k * 4 + 1]) < 4) return true; return false; };
    for (let i = firstCorner[s], e = i + count[s], was = near(i); i < e; i++) { const now = near(i + 1); if (was && now) list[i * 4 + 3] |= 6144; was = now; }
  }
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, list, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, null); return b;
}
// Walls with more corners than the plain four: 2 per row, so 8 also gives a low wall around the roof.
export function walls(town, runs, corners = 4, list = town.b.corners) {
  const { gl } = town; gl.bindVertexArray(town.v.walls); gl.bindBuffer(gl.ARRAY_BUFFER, list); gl.disableVertexAttribArray(0);
  for (const [a, b] of runs) { const from = town.firstCorner[a] * 8; gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_SHORT, 8, from); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_SHORT, 8, from + 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, town.firstCorner[b] - town.firstCorner[a]); }
  gl.enableVertexAttribArray(0);
}
// Splits the list of what's on screen: [close by, the rest].
export function split(town, runs, reach) {
  const near = town.visible(town.info.solidStarts, reach), rest = [];
  for (const [a, b] of runs) { let from = a; for (const [c, d] of near) if (d > from && c < b) { if (c > from) rest.push([from, c]); from = Math.max(from, d); } if (from < b) rest.push([from, b]); }
  return [near, rest];
}
export function trees(town, runs, corners, mode) {
  const { gl } = town; gl.bindVertexArray(town.v.trees); gl.disableVertexAttribArray(0);
  for (const [a, b] of runs) {
    gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeAt); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 0, a * 4); gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeLook); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 0, a * 2);
    gl.drawArraysInstanced(mode, 0, corners, b - a);
  }
  gl.enableVertexAttribArray(0);
}
// Which way is right, up and towards the camera, in metres (east, south, up). For tree tops that always face you.
export function facing(town) {
  const m = town.m, row = i => [m[i] * 4, m[4 + i] * 4, m[8 + i]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], one = a => { const l = Math.sqrt(dot(a, a)); return a.map(v => v / l); };
  const ahead = one(row(3)), flat = a => { const k = dot(a, ahead); return one(a.map((v, i) => v - k * ahead[i])); };
  return { right: flat(row(0)), up: flat(row(1)), back: ahead.map(v => -v) };
}

/* ---------- the sun ---------- */

// A shadow map: how high the first thing is that the sun meets on its way to each spot of the ground. It's laid out as the camera sees the ground, so it's finest close by.
// fall: how far a shadow runs per metre of height, in steps of 25 cm. tall: nothing we show is higher than that. Gives the matrix from a spot in the town to its place in this picture.
export function sunView(town, fall, tall = 160) {
  const { m, focus, eye, at } = town, g = town.ground(), last = 1 / (town.reach * 3.6), top = Math.min(1, (last - g[8]) / g[5]), spots = [];
  for (const x of [-1, 1]) for (const y of [-1, top]) {
    const k = g[2] * x + g[5] * y + g[8], X = at[0] + (g[0] * x + g[3] * y + g[6]) / k, Y = at[1] + (g[1] * x + g[4] * y + g[7]) / k;
    for (const h of [0, Math.min(tall, eye[2] * 0.9)]) { const q = h / eye[2]; spots.push([X + (eye[0] - X) * q + fall[0] * h, Y + (eye[1] - Y) * q + fall[1] * h]); }
  }
  const away = ([x, y]) => m[3] * x + m[7] * y + m[15], back = Math.max(focus * 0.45, focus * 0.2 - Math.min(...spots.map(away)));   // a step back, so nothing lies behind the camera
  const xs = spots.map(s => (m[0] * s[0] + m[4] * s[1] + m[12]) / (away(s) + back)), ys = spots.map(s => (m[1] * s[0] + m[5] * s[1] + m[13]) / (away(s) + back)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = [m[3], m[7], m[15] + back], row = (i, s, o) => [0, 1, 2].map(k => s * ([m[i], m[4 + i], m[12 + i]][k] - o * w[k])), lift = r => [r[0], r[1], r[0] * fall[0] + r[1] * fall[1], r[2]];
  const X = lift(row(0, 1.98 / (x1 - x0), (x0 + x1) / 2)), Y = lift(row(1, 1.98 / (y1 - y0), (y0 + y1) / 2)), W = lift(w), Z = [0, 0, -0.98 * Math.min(...spots.map(s => away(s) + back)) / tall, 0];
  return new Float32Array([0, 1, 2, 3].flatMap(k => [X[k], Y[k], Z[k], W[k]]));
}
export class Sun {
  constructor(gl, size) {
    this.size = size; this.t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, this.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
    this.frame = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.t, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, b); }   // some phones want a colour too
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
  }
  // Draws whatever `paint` draws into the shadow map.
  shine(gl, paint) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.viewport(0, 0, this.size, this.size); for (const k of [gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.CULL_FACE, gl.BLEND]) gl.disable(k);
    gl.colorMask(false, false, false, false); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.depthRange(0, 1); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.1, 2); paint(); gl.disable(gl.POLYGON_OFFSET_FILL); gl.colorMask(true, true, true, true); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}
// 1 in the sun, 0 in the shade. p: steps, steps, metres.
export const SHADOW = `uniform sampler2DShadow uShadow; uniform mat4 uSunView; uniform vec3 uToSun; uniform float uShadowDot;
vec3 sunPlace(vec3 p) { vec4 q = uSunView * vec4(p, 1.); return q.xyz / q.w * .5 + .5; }
bool beside(vec3 c) { return c.x < .004 || c.y < .004 || c.x > .996 || c.y > .996; }
float sunny(vec3 p, float soft) {
  vec3 c = sunPlace(p); if (beside(c)) return 1.; vec2 e = uShadowDot * soft * vec2(1., .41);
  return (texture(uShadow, c + vec3(e, 0.)) + texture(uShadow, c + vec3(-e.y, e.x, 0.)) + texture(uShadow, c - vec3(e, 0.)) + texture(uShadow, c - vec3(-e.y, e.x, 0.))) * .25;
}
float sunny1(vec3 p) { vec3 c = sunPlace(p); return beside(c) ? 1. : texture(uShadow, c); }\n`;

/* ---------- street lamps ---------- */

// A lamp every 35 metres along the roads the map has loaded, as [x, y, which way the road runs (2), how far from its middle, strength] in one long list. Made again only when the map got new pieces.
export class Lamps {
  constructor(town) { this.town = town; this.count = 0; this.stale = true; this.last = 0; town.map.on('sourcedata', e => { if (e.sourceId === 'town' && e.tile) this.stale = true; }); }
  look(t) {
    const { town } = this, { gl, map } = town; if (!this.stale || this.count && map.isMoving() && t - this.last < 700) return; this.stale = false; this.last = t;
    const WIDE = { motorway: 7.6, trunk: 7.6, primary: 6.6, secondary: 6.6, tertiary: 5.4, minor: 4.4, busway: 4.4, service: 2.8 }, all = [], seen = new Set();
    for (const { properties: p, geometry: g } of map.querySourceFeatures('town', { sourceLayer: 'transportation', filter: ['all', ['!=', ['get', 'brunnel'], 'tunnel'], ['match', ['get', 'class'], Object.keys(WIDE), true, false]] })) {
      const big = WIDE[p.class] > 5, gap = (p.class === 'service' ? 44 : 35) * 4, side = WIDE[p.class] * 4;
      for (const line of g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) {
        const key = line[0].concat(line[line.length - 1]).map(v => v.toFixed(6)).join(); if (seen.has(key)) continue; seen.add(key);
        let left = gap * (0.3 + 0.4 * dice(Math.round(line[0][0] * 1e6), Math.round(line[0][1] * 1e6))), turn = 1, [ax, ay] = town.steps(...line[0]);
        for (let i = 1; i < line.length; i++) {
          const [bx, by] = town.steps(...line[i]), dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy); if (d < 0.01) continue;
          for (; left < d; left += gap) { const k = left / d; turn = big ? 1 : -turn; all.push(ax + dx * k - dy / d * side * turn, ay + dy * k + dx / d * side * turn, dx / d, dy / d, side / 4 * turn, big ? 1 : p.class === 'service' ? 0.42 : 0.72); }
          left -= d; ax = bx; ay = by;
        }
      }
    }
    this.count = all.length / 6; this.b ??= gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all), gl.DYNAMIC_DRAW);
    if (!this.v) { this.v = gl.createVertexArray(); gl.bindVertexArray(this.v); for (const [at, n, from] of [[0, 4, 0], [1, 2, 16]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, 24, from); gl.vertexAttribDivisor(at, 1); } gl.bindVertexArray(null); }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }
  draw() { const { gl } = this.town; if (!this.count) return; gl.bindVertexArray(this.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count); }
}

/* ---------- the map as marks ---------- */

// The map paints numbers instead of colours, and the ground of a look reads them. Red: .25 pavement, .5 lane, .66 small road, .83 highway, 1 main road. Green: sand .2, grass .35, pitch .42, wood .6, water 1. Blue: paint on the road.
const PX = 78271.517, link = v => ['case', ['==', ['get', 'ramp'], 1], v * 0.62, v], wide = (m, min) => ['interpolate', ['exponential', 2], ['zoom'], 11, link(min * 0.5), 14, link(Math.max(min, m * 2 ** 14 / PX)), 20, link(m * 2 ** 20 / PX)];   // m metres wide, never thinner than min
const road = (code, m, min) => ({ 'line-color': code, 'line-width': wide(m, min) });
export const MARKS = {
  land: { 'background-color': '#000000' }, sand: { 'fill-color': '#003300' }, grass: { 'fill-color': '#005900' }, park: { 'fill-color': '#005900' }, gardens: { 'fill-color': '#005900' }, wood: { 'fill-color': '#009900' }, pitch: { 'fill-color': '#006b00' }, water: { 'fill-color': '#00ff00' }, canal: { 'line-color': '#00ff00' },
  'service-edge': road('#800000', 4.5, 0.5), 'minor-edge': road('#400000', 11.5, 1.4), 'tertiary-edge': road('#400000', 15, 2.2), 'main-edge': road('#400000', 18.5, 3.2), 'highway-edge': road('#d400ff', 16.4, 3.4),
  service: road('#800000', 4.5, 0.5), minor: road('#a80000', 7.5, 1), tertiary: road('#ff0000', 10, 1.7), main: road('#ff0000', 13, 2.5), highway: road('#d40000', 15.4, 3),
  lanes: { 'line-color': '#ff00ff', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 0.42, 16.5, 0.66, 19, 2.6], 'line-dasharray': [8, 9] },
};
