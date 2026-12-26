// LIGHT: the hologram. The town is hollow glass above a briefing table, sliced floor by floor, and the streets shine through it.
// Night: light is added to the dark plate. Day: the table is a lamp, the glass takes some of its light away and the lines are ink.
//
// How it stays calm: you look through a building to the ground (a copy of it, uUnder) and to its own back edges, never to other buildings.
// So every wall is drawn as a solid thing that shows "the ground, seen through glass", and the graphics chip only ever keeps the nearest one.
//   before  who stands in front at every pixel (sheet "who"), for the back edges
//   ground  plate, grid, roads, water and the round rim, from marks the map leaves behind (see MARK)
//   draw    the rim > copy of the ground > walls, roofs, landmarks, trees > back edges > roof lines > the light over events
import { GLSL, HEIGHT, SOLID, GROUP, EDGE, PAINT, FORM, FULL, COMMON, hex } from '../base.js?v=f2da1e28';
import * as marina from './marina.js?v=f2da1e28';

const INK = {   // the colours of the look, night and day
  night: { room: '#04070C', plate: '#0B1C28', grid: '#173746', skin: '#8FC7DA', line: '#D5F1FA', road: '#5C6B73', edge: '#DCEAF0', fast: '#47545C', lane: '#FFFFFF', water: '#04090F', shore: '#2C6A82', tree: '#5FAE97' },
  day: { room: '#C9D6DD', plate: '#F3F8FA', grid: '#DBE7EC', skin: '#4D93AD', line: '#0D3A4F', road: '#5B6870', edge: '#37434B', fast: '#2F3A42', lane: '#FFFFFF', water: '#C2E2EE', shore: '#5A9FBB', tree: '#3C7F69' },
};

// ---------------- pieces of shader ----------------
// The projection ends at a round rim. Buildings rise over the last 80 metres before it, and nothing sticks out.
const RIM = `
uniform vec3 uRim; uniform vec2 uMe2; uniform float uOpen;   // uRim: its middle and how far it reaches. uMe2: where the opening starts
vec2 within(vec2 p) { vec2 d = p - uRim.xy; float l = length(d); return l > uRim.z ? uRim.xy + d * (uRim.z / l) : p; }
float risen(vec2 mid) { return 1. - smoothstep(uRim.z - min(320., uRim.z * .2), uRim.z, distance(mid, uRim.xy)); }
float stack(vec2 mid) {   // while it opens: how many metres of the town are there already, in whole floors
  float k = clamp((uOpen - .16 - .3 * min(distance(mid, uMe2) / (uRim.z * 1.4), 1.)) / .42, 0., 1.); return k >= 1. ? 1e4 : floor(k * k * 48.) * 3.6; }
float roofed() { return smoothstep(.8, .98, uOpen); }`;
// What a place's own colour is, and how strongly: 0 = a plain building, or closed now. .36: a landmark, .5: a condo, .88: open now, 1: an event.
export const OWN = `
vec4 own(uvec4 look) {
  if (uLit[look.y & 255u] > 0.) return vec4(uEvent.rgb, 1.);
  vec4 a = texelFetch(uKinds, ivec2(look.x & 255u, 0), 0); return a.a == 0. ? texelFetch(uKinds, ivec2(look.x >> 8, 0), 0) : a; }`;
// Looking through glass. Night: light comes on top. Day: glass takes light away.
const GLASS = `
uniform sampler2D uUnder; uniform vec3 uSkin, uLine; uniform float uNight, uFocus2;
vec3 under() { return texelFetch(uUnder, ivec2(gl_FragCoord.xy), 0).rgb; }
vec3 glass(vec3 c, vec3 skin, float a) { return mix(c * mix(vec3(1.), skin, a), c * (1. - .3 * a) + skin * a, uNight); }
vec3 filled(vec3 c, vec4 own, float a) { return mix(c, own.rgb, own.a > .95 ? a * 1.6 : own.a > .7 ? a : 0.); }   // landmarks (.36) and condos (.5) aren't filled, an event (1) nearly all the way
// Lines "wide" pixels wide at every whole number of f. When they'd get closer than GAP pixels, only every second, fourth, eighth stays, and those in between fade out before.
float stripe(float f, float w, float wide) { return clamp(wide * .5 + .5 - abs(fract(f + .5) - .5) / w, 0., 1.); }
float slices(float f, float wide, float gap) {
  float w = max(fwidth(f), 1e-5), k = exp2(max(0., ceil(log2(w * gap)))), some = smoothstep(gap, gap * 1.7, k / w);
  return max(stripe(f / k, w / k, wide) * some, stripe(f / k * .5, w / k * .5, wide)); }
float line(float d, float wide) { return clamp(wide * .5 + .5 - abs(d) / max(fwidth(d), 1e-5), 0., 1.); }`;
export const OUT = 'gl_Position = vec4(2., 2., 2., 1.); return;';

// ---------------- the ground ----------------
// The map draws marks instead of colours: red = side streets (half: driveways), green = roads, blue = highways (with green: their dashed middle), dark grey = parks, grey = water (not swimming pools: they'd be hundreds of little holes). So one spot can always be told from the next, also where they touch.
export const MARK = (() => {
  const line = c => ({ 'line-color': c }), fill = c => ({ 'fill-color': c }), park = fill('#333333'), water = '#666666';
  return { land: { 'background-color': '#000000' }, sand: fill('#000000'), grass: park, park, gardens: park, wood: park, pitch: park, water: fill(['match', ['get', 'class'], 'swimming_pool', 'rgba(0,0,0,0)', water]), canal: line(water),
    service: line('#800000'), minor: line('#ff0000'), tertiary: line('#00ff00'), main: line('#00ff00'), highway: line('#0000ff'), lanes: line(['match', ['get', 'class'], ['motorway', 'trunk'], '#00ffff', '#00ff00']) };
})();
export const LEAVES = ['tunnel', 'service-edge', 'minor-edge', 'tertiary-edge', 'main-edge', 'highway-edge'];   // layers of the map my looks don't want
// Reads the marks. x: side street, y: road, z: highway, w: water (1) or park (.5).
// A line beside a road is every pixel from where you can just reach that road, so it's always equally wide, and where two roads meet both stay open. Where a road gets thinner than the map can draw it, the average of all those spots gives one soft line instead of dashes.
export const STREETS = `
const vec2 AROUND[8] = vec2[8](vec2(1., 0.), vec2(.7071, .7071), vec2(0., 1.), vec2(-.7071, .7071), vec2(-1., 0.), vec2(-.7071, -.7071), vec2(0., -1.), vec2(.7071, -.7071));
vec4 marks(vec2 at) { vec3 m = texture(uMask, at).rgb; float w = min(m.r, min(m.g, m.b)); return vec4(m - w, w * 2.5); }
void around(vec2 at, vec2 r1, vec2 r2, out vec4 here, out vec4 near, out vec4 by, out vec4 soft) {   // near: the most within r1, by: the most within r2, soft: the average
  here = near = by = soft = marks(at); for (int i = 0; i < 8; i++) { vec4 a = marks(at + AROUND[i] * r1), b = marks(at + AROUND[i] * r2); near = max(near, a); by = max(by, b); soft += a + b; } soft *= .0588; }
// How wet a spot is (x) and the line along the bank (y): right where the average crosses one half, so it's equally wide everywhere.
vec2 shore(float w, float wide) { float d = (w - .6) / max(length(vec2(dFdx(w), dFdy(w))), .06); return vec2(clamp(d + .5, 0., 1.), clamp(wide * .5 + .5 - abs(d), 0., 1.)); }
vec3 sure(float e) { return smoothstep(vec3(1.2), vec3(2.6), vec3(7.5, 11., 15.) / e); }   // e: how many metres a pixel covers. 0 where a side street, a road, a highway would turn into dots`;
const GROUND = [FULL, `${GLSL}${COMMON}${STREETS}
in vec2 vAt; in vec3 vRay; uniform float uFocus, uPt; uniform vec3 uRim, uRoom, uPlate, uGrid, uLine, uRoad, uEdge2, uFast, uLane, uWater, uShore, uTree, uWide; uniform vec2 uMe2; out vec4 color;
float grid(vec2 at, float size, vec2 e) { vec2 g = at / size, w = e / size, l = abs(fract(g - .5) - .5) / w; float seen = 1. - smoothstep(.12, .25, max(w.x, w.y)); return (1. - min(min(l.x, l.y), 1.)) * seen; }
void main() {
  if (vRay.z * uFocus < .12) { color = vec4(uRoom, 1.); return; }   // far beyond the rim
  float far = 1. / vRay.z, q = far / uFocus; vec2 at = uHere + vRay.xy * far, ex = dFdx(at), ey = dFdy(at), e2 = max(abs(ex), abs(ey)), px = .25 * vec2(length(ex), length(ey));   // px: how many metres a pixel is wide and high
  float e = max(px.x, px.y); vec3 wide = uWide / q, ok = sure(e); vec4 m, near, by, soft;   // wide: how many pixels wide a side street, a road and a highway are here
  around(vAt, uPixel * uPt * mix(1.6, mix(.4, 1., smoothstep(3., 9., wide.y)), ok.y), uPixel * uPt * mix(2., mix(.6, 1.5, smoothstep(3., 10., wide.z)), ok.z), m, near, by, soft);
  vec2 sea = shore(soft.w, uPt * .9); float wet = sea.x, bank = sea.y * (1. - smoothstep(6., 12., e)), park = smoothstep(.2, .45, soft.w) * (1. - smoothstep(.55, .75, soft.w)), here = distance(at, uMe2);
  vec3 body = mix(min(soft.xyz * vec3(2., 1., 1.) * 1.1, 1.), min(m.xyz * vec3(2., 1., 1.), 1.), ok), edge = vec3(near.xy, by.z) * ok * smoothstep(vec3(3.), vec3(8.), wide); float top = min(body.x + body.y + body.z, 1.);
  // The opening: streets run outwards from you, behind a bright front.
  float ran = smoothstep(.1, .62, uOpen) * uRim.z * 2.2, run = uOpen >= 1. ? 1. : 1. - smoothstep(ran - 160., ran, here), front = uOpen >= 1. ? 0. : run * smoothstep(ran - 900., ran - 100., here);
  float calm = mix(1., .62, smoothstep(.9, 2.7, q));   // further away everything gets a little quieter
  vec3 c = mix(uPlate, mix(uPlate, uTree, .13), park);
  c = mix(c, uGrid, max(grid(at, 200., e2) * .7, grid(at, 1000., e2)) * (1. - wet) * calm);
  c = mix(mix(c, uWater, wet), uShore, bank);
  c = mix(c, uEdge2, max(edge.x * .5, edge.y * .62) * calm * run);
  c = mix(c, mix(uPlate, uRoad, .72 * calm), body.x * run); c = mix(c, mix(uPlate, uRoad, calm), body.y * run);
  c = mix(c, uLane, edge.z * mix(1., .35, body.y) * mix(1., .8, smoothstep(.9, 2.7, q)) * run);   // calmer where it lies on a road: ramps into a tunnel would look like loops
  c = mix(c, mix(uPlate, uFast, mix(1., .8, smoothstep(.9, 2.7, q))), body.z * run);
  c = mix(c, uLane, smoothstep(.5, 1., min(m.y, m.z)) * (1. - smoothstep(.3, .8, e)) * run);   // the dashed middle of a highway
  c = mix(c, uLine, front * top * .7);
  color = vec4(c, 1.);
}`];

// The rim: one bright line with its light on the table, and the dark room behind it. It comes after the map's own arrows and event areas, so those end there too.
const ROOM = [FULL, `${GLSL}${COMMON} in vec2 vAt; in vec3 vRay; uniform float uFocus; uniform vec3 uRim, uRoom, uSkin, uLine; out vec4 color;
void main() {
  if (vRay.z * uFocus < .12) { color = vec4(uRoom, 1.); return; }   // far beyond it
  vec2 v = uHere + vRay.xy / vRay.z - uRim.xy; float d = length(v) - uRim.z, px = max(fwidth(d), 1e-4), l = d / px;   // d: how far outside, l: the same in pixels
  float shut = uOpen < 1. ? step(abs(atan(v.x, v.y)) / 3.14159, smoothstep(0., .3, uOpen)) : 1.;
  float out_ = clamp(l + .5, 0., 1.), glow = exp(-abs(l) * .035) * mix(.4, 1., out_) * shut, ring = clamp(2. - abs(l), 0., 1.) * shut;
  vec4 c = vec4(uRoom, 1.) * out_; c = mix(vec4(c.rgb + uSkin * glow * .3, c.a), mix(c, vec4(uSkin, 1.), glow * .35), 1. - uNight);
  color = mix(c, vec4(uLine, 1.), ring);
}`];

// ---------------- what stands up ----------------
// Every wall is one flat piece. aKeen: how sharp the corners at both ends are. A round tower has none, so it gets rings only.
const STAND = `${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${RIM}
layout(location=3) in vec4 aKeen;
struct Wall { bool here; vec2 a, b; float foot, high, whole, floors, from, id; };   // whole: how high it stands when it's finished. from: metres of its foot
Wall stand(Solid s) {
  Wall o; vec2 all = vec2(s.look.zw); float live = risen(all); o.here = wall(s) && live > .004; if (!o.here) return o;
  o.a = within(vec2(aFrom.xy)); o.b = within(vec2(aTo.xy)); float low = press(s.foot), top = press(s.top), down = sunk(s, aFrom.z) * live, most = stack(all);
  o.whole = top * down; o.high = min(o.whole, most); o.foot = min(low * down, o.high); o.floors = (top - low) / max(1., floor((top - low) / 3.6 + .5)); return o; }`;
const WALL = [`${STAND}${PAINT}${OWN}
uniform vec3 uEye3; out vec4 vAt; flat out vec4 vWall; flat out vec4 vOwn;
void main() {
  Solid s = solid(aFrom.z); Wall o = stand(s); if (!o.here || o.high <= o.foot) { ${OUT} }
  vec2 along = o.b - o.a; float z = mix(o.foot, o.high, aCorner.y), size = length(along);
  gl_Position = uMatrix * vec4(mix(o.a, o.b, aCorner.x), z, 1.);
  vec3 look = normalize(vec3(uEye3.xy - (o.a + o.b) * .5, uEye3.z * 4.));
  float side = 1. - abs(dot(normalize(vec2(along.y, -along.x) + 1e-5), look.xy)) / max(length(look.xy), .2);   // glass seen from the side looks thicker
  vAt = vec4(aCorner.x * size * .25, (o.whole - z) / o.floors, aCorner.y, gl_Position.w / uFocus);
  vWall = vec4(size * .25, aKeen.xy, side * side); vOwn = own(s.look);
}`, `${GLSL}${GLASS}
in vec4 vAt; flat in vec4 vWall; flat in vec4 vOwn; uniform float uBack; out vec4 color;
void main() {
  float calm = mix(1., .5, smoothstep(.9, 2.6, vAt.w)), px = max(fwidth(vAt.x), 1e-5), room = smoothstep(3., 9., vWall.x / px);
  float floor_ = slices(vAt.y, 1.1, 5.5), corner = max(line(vAt.x, 1.6) * vWall.y, line(vWall.x - vAt.x, 1.6) * vWall.z) * room;
  bool open = vOwn.a > .7, home = vOwn.a > .45 && !open;
  float a = mix(mix(.34, .27, uNight), .1, smoothstep(0., 1., vAt.z)) * mix(.8, 1.7, vWall.w);
  vec3 c = filled(glass(under(), uSkin, a), vOwn, mix(.46, .38, vAt.z)), ink = open ? mix(uLine, vOwn.rgb, mix(.35, .45, uNight)) : uLine;
  c = mix(c, ink, floor_ * mix(.45, .3, smoothstep(.8, 1.3, vAt.w)) * calm);   // the slices are the idea of this look: strongest close by
  c = mix(c, home ? vOwn.rgb : ink, corner * .55 * calm);
  color = vec4(c, 1.);
}`];
const ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${PAINT}${RIM}${OWN}
layout(location=0) in uvec4 aCorner; flat out vec4 vOwn;
void main() {
  Solid s = solid(aCorner.z); vec2 all = vec2(s.look.zw); float live = risen(all), high = press(s.top) * sunk(s, aCorner.z) * live;
  if (!shown(s) || live <= .004 || high > stack(all)) { ${OUT} }
  gl_Position = uMatrix * vec4(within(vec2(aCorner.xy)), high * press(s.top + float(aCorner.w & 8191u) * .1) / max(press(s.top), .1), 1.); vOwn = own(s.look);
}`, `${GLSL}${GLASS} flat in vec4 vOwn; out vec4 color;
void main() { color = vec4(filled(glass(under(), uSkin, .1), vOwn, .42), 1.); }`];

// Who is in front? The middle of the nearest building's group, as four bytes: every group has its own.
const WHO = [`${STAND} flat out uvec2 vWho;
void main() { Solid s = solid(aFrom.z); Wall o = stand(s); if (!o.here || o.high <= o.foot) { ${OUT} } gl_Position = uMatrix * vec4(mix(o.a, o.b, aCorner.x), mix(o.foot, o.high, aCorner.y), 1.); vWho = s.look.zw; }`, `${GLSL} flat in uvec2 vWho; out vec4 color;
void main() { color = vec4(vWho.x >> 8, vWho.x & 255u, vWho.y >> 8, vWho.y & 255u) / 255.; }`];
const WHO_ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${RIM} layout(location=0) in uvec4 aCorner; flat out uvec2 vWho;
void main() {
  Solid s = solid(aCorner.z); vec2 all = vec2(s.look.zw); float live = risen(all), high = press(s.top) * sunk(s, aCorner.z) * live; if (!shown(s) || live <= .004 || high > stack(all)) { ${OUT} }
  gl_Position = uMatrix * vec4(within(vec2(aCorner.xy)), high * press(s.top + float(aCorner.w & 8191u) * .1) / max(press(s.top), .1), 1.); vWho = s.look.zw;
}`, WHO[1]];
// Its own back edges: the walls that face away, only where nothing else stands in front.
const BACK = [`${STAND} out vec4 vAt; flat out vec4 vWall; flat out uvec2 vWho;
void main() {
  Solid s = solid(aFrom.z); Wall o = stand(s); if (!o.here || o.high <= o.foot) { ${OUT} }
  float z = mix(o.foot, o.high, aCorner.y), size = length(o.b - o.a); gl_Position = uMatrix * vec4(mix(o.a, o.b, aCorner.x), z, 1.);
  vAt = vec4(aCorner.x * size * .25, (o.whole - z) / o.floors, z - o.foot, gl_Position.w / uFocus); vWall = vec4(size * .25, aKeen.xy, 0.); vWho = s.look.zw;
}`, `${GLSL}${GLASS}
in vec4 vAt; flat in vec4 vWall; flat in uvec2 vWho; uniform sampler2D uWho; uniform float uReach; out vec4 color;
void main() {
  uvec4 w = uvec4(texelFetch(uWho, ivec2(gl_FragCoord.xy), 0) * 255. + .5); if (((w.x << 8) | w.y) != vWho.x || ((w.z << 8) | w.w) != vWho.y) discard;
  float room = smoothstep(3., 9., vWall.x / max(fwidth(vAt.x), 1e-5)), corner = max(line(vAt.x, 1.6) * vWall.y, line(vWall.x - vAt.x, 1.6) * vWall.z) * room;
  float a = max(max(slices(vAt.y, 1., 5.5) * .1, corner * .3), line(vAt.z, 2.2) * .4) * (1. - smoothstep(uReach * .7, uReach, vAt.w));
  color = vec4(mix(mix(vec3(1.), uLine, a), uLine * a, uNight), 1.);
}`];
// A line as a ribbon: always equally wide on the screen, and pulled a little towards you, so the roof it runs along doesn't cover half of it.
export const RIBBON = `
uniform vec2 uPixel; uniform float uPull; out float vOff; flat out float vWide; flat out vec4 vInk;   // vInk: the colour, and how strong
bool ribbon(vec4 p, vec4 q, vec2 corner, float wide) {
  if (min(p.w, q.w) < 1.) return false;
  vec2 d = (q.xy / q.w - p.xy / p.w) / uPixel * .5; float l = length(d); d = l > 1e-3 ? d / l : vec2(1., 0.);
  vWide = wide; vOff = (corner.y * 2. - 1.) * (wide * .5 + 1.); gl_Position = corner.x < .5 ? p : q;
  gl_Position.xy += (vec2(-d.y, d.x) * vOff + d * (corner.x * 2. - 1.) * wide * .4) * uPixel * 2. * gl_Position.w; gl_Position.z += uPull; return true; }`;
// The colour of a line: open places a little of their own, condos only their own, everything else plain.
const INKING = 'uniform vec3 uLine; uniform float uNight; vec3 inked(vec4 own) { return own.a > .7 ? mix(uLine, own.rgb, mix(.2, .3, uNight)) : own.a > .45 ? own.rgb : uLine; }';
const LINE = `${GLSL} in float vOff; flat in float vWide; flat in vec4 vInk; uniform float uNight; out vec4 color;
void main() { float a = clamp(vWide * .5 + .5 - abs(vOff), 0., 1.) * vInk.a; color = vec4(mix(mix(vec3(1.), vInk.rgb, a), vInk.rgb * a, uNight), 1.); }`;
const CREST = [`${STAND}${PAINT}${OWN}${RIBBON}${INKING}
void main() {   // along every roof edge
  Solid s = solid(aFrom.z); Wall o = stand(s); if (!o.here || o.high < o.whole - .01) { ${OUT} }
  vec4 p = uMatrix * vec4(o.a, o.high, 1.), it = own(s.look); float far = p.w / uFocus;
  if (!ribbon(p, uMatrix * vec4(o.b, o.high, 1.), aCorner, mix(2.3, 1.2, smoothstep(.8, 2.2, far)))) { ${OUT} }
  vInk = vec4(inked(it), (it.a > 0. ? 1. : .86) * ((aFrom.w & 8192u) > 0u ? .5 : 1.) * mix(1., .38, smoothstep(.9, 2.4, far)) * roofed());
}`, LINE];
// Marina Bay Sands: glass like every other building, with its own edges.
const SANDS = [`${GLSL}${HEIGHT}${marina.SANDS}${PAINT}${RIM}${OWN}
out vec4 vPlace; out vec3 vFace; out vec3 vSpot; flat out vec4 vOwn;
void main() {
  vec3 p = sands(); float live = risen(uMid.xy); if (live <= .004) { ${OUT} } p.z = min(p.z * live, stack(uMid.xy));
  gl_Position = uMatrix * vec4(within(uMid.xy + p.xy * 4.), p.z, 1.); vPlace = vec4(p, gl_Position.w / uFocus); vFace = aFace; vSpot = aSpot; vOwn = own(uLook);
}`, `${GLSL}${GLASS}
in vec4 vPlace; in vec3 vFace; in vec3 vSpot; flat in vec4 vOwn; uniform vec3 uEye; out vec4 color;
void main() {
  float turn = 1. - abs(dot(normalize(vFace), normalize(uEye - vPlace.xyz))), calm = mix(1., .6, smoothstep(.9, 2.6, vPlace.w)); bool ship = vSpot.z > 3.5;
  vec3 c = filled(glass(under(), uSkin, ship ? mix(.14, .5, turn * turn) : mix(.27, .12, smoothstep(0., 100., vPlace.z)) * mix(.8, 1.6, turn * turn)), vOwn, ship ? .58 : mix(.52, .42, smoothstep(0., 100., vPlace.z)));
  c = mix(c, mix(uLine, vOwn.rgb, mix(.35, .45, uNight)), (ship ? smoothstep(.75, 1., turn) * .5 : slices(vPlace.z / 3.6, 1.1, 5.5) * .34) * calm);
  color = vec4(c, 1.);
}`];
const WHO_SANDS = [`${GLSL}${HEIGHT}${marina.SANDS}${RIM} void main() { vec3 p = sands(); p.z = min(p.z * risen(uMid.xy), stack(uMid.xy)); gl_Position = uMatrix * vec4(within(uMid.xy + p.xy * 4.), p.z, 1.); }`, `${GLSL} out vec4 color; void main() { color = vec4(1.); }`];
const SANDS_LINE = [`${GLSL}${HEIGHT}${RIM}${PAINT}${OWN}${RIBBON}${INKING}
layout(location=0) in vec2 aCorner; layout(location=1) in vec3 aFrom; layout(location=2) in vec4 aTo; uniform vec4 uMid; uniform float uDown, uBehind; uniform uvec4 uLook;
vec4 at(vec3 p) { return uMatrix * vec4(within(uMid.xy + p.xy * 4.), min(press(p.z) * uDown * risen(uMid.xy), stack(uMid.xy)), 1.); }
void main() {
  vec4 p = at(aFrom); float far = p.w / uFocus;
  if (aTo.w < .3 || risen(uMid.xy) <= .004 || !ribbon(p, at(aTo.xyz), aCorner, (aTo.w > .9 ? mix(2.3, 1.3, smoothstep(.8, 2.2, far)) : 1.2) * mix(1., .7, uBehind))) { ${OUT} }
  vInk = vec4(inked(own(uLook)), (aTo.w > .9 ? 1. : .6) * mix(1., .3, uBehind) * mix(1., .5, smoothstep(.9, 2.6, far)));
}`, `${GLSL} in float vOff; flat in float vWide; flat in vec4 vInk; uniform float uNight, uBehind; uniform sampler2D uWho; out vec4 color;
void main() {
  if (uBehind > .5 && dot(texelFetch(uWho, ivec2(gl_FragCoord.xy), 0), vec4(1.)) < 3.99) discard;   // its own back edges: only where nothing stands in front
  float a = clamp(vWide * .5 + .5 - abs(vOff), 0., 1.) * vInk.a; color = vec4(mix(mix(vec3(1.), vInk.rgb, a), vInk.rgb * a, uNight), 1.);
}`];

// Landmarks with their own shape: shells of light, cut into rings.
const SHAPE = [`${GLSL}${HEIGHT}${FORM}${PAINT}${RIM}${OWN}
layout(location=1) in vec4 aFace; layout(location=2) in uint aStuff; uniform uvec4 uLook; out vec4 vPlace; out vec3 vFace; flat out vec4 vOwn; flat out uint vStuff; flat out float vPipe;
void main() {
  vPipe = aStuff == 4u || aStuff == 1u && uMid.w == 1. && uMid.z > 100. ? 1. : 0.;   // pipes and cables: the light ones, and everything on the big wheel
  vec3 p = form(); float live = risen(uMid.xy); p.z *= live; if (live <= .004 || uOpen < .45) { ${OUT} }
  gl_Position = uMatrix * vec4(within(uMid.xy + p.xy * 4.), p.z, 1.); vPlace = vec4(p, gl_Position.w / uFocus); vFace = aFace.xyz; vOwn = own(uLook); vStuff = aStuff;
}`, `${GLSL}${GLASS}
in vec4 vPlace; in vec3 vFace; flat in vec4 vOwn; flat in uint vStuff; flat in float vPipe; uniform vec3 uEye; out vec4 color;
void main() {
  float turn = 1. - abs(dot(normalize(vFace), normalize(uEye - vPlace.xyz)));
  vec3 c = filled(glass(under(), uSkin, vPipe > .5 ? .55 : mix(.13, .42, turn * turn)), vOwn, .5), ink = vOwn.a > .7 ? mix(uLine, vOwn.rgb, .4) : uLine;
  c = mix(c, ink, (vPipe > .5 ? .45 : max(slices(vPlace.z / 3., 1.2, 6.) * .6, smoothstep(.7, .97, turn) * .5)) * mix(1., .6, smoothstep(.9, 2.6, vPlace.w)));
  color = vec4(c, 1.);
}`];

// A tree, sliced like everything else: a wide disc at the bottom, two smaller ones above. Every disc shows the ground and its own ring, so a tree in front hides the rings behind it. From the middle of the picture on only the top one is left, on every second tree, and at twice that distance there are none.
const TREE = [`${GLSL}${HEIGHT}${RIM}
layout(location=0) in vec3 aDisc; layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uGrow; out vec2 vSpot; flat out vec3 vHow;
const vec2 SIZE[3] = vec2[3](vec2(1., .7), vec2(.82, 1.3), vec2(.5, 1.8));   // how wide, how high
void main() {
  float far = (uMatrix * vec4(aAt, 0., 1.)).w, q = far / uFocus, r = aLook.x * .05 * uGrow.x * (1. - smoothstep(uGrow.y * .72, uGrow.y, far)) * risen(aAt) * smoothstep(.45, .8, uOpen), less = smoothstep(.95, 1.15, q); int k = int(aDisc.z); if (fract(aLook.y * .618 + aLook.x * .031) < .5) r *= 1. - less; if (r < .3 || q > 2. || k < 2 && less >= 1.) { ${OUT} }
  vec2 disc = SIZE[k]; float wide = disc.x * (k < 2 ? 1. - less : mix(1., 1.6, less)); gl_Position = uMatrix * vec4(aAt + aDisc.xy * wide * r * 4., disc.y * r * (.86 + .3 * fract(aLook.y * .37)), 1.); vSpot = aDisc.xy; vHow = vec3(1. - smoothstep(1., 2., q), k == 2 ? 1. : .7, 0.);
}`, `${GLSL}${GLASS} in vec2 vSpot; flat in vec3 vHow; uniform vec3 uTree; out vec4 color;
void main() {
  float r = length(vSpot), w = max(length(vec2(dFdx(r), dFdy(r))), 1e-4), l = (1. - r) / w; if (l < 0.) discard;
  float ring = clamp(1.25 - abs(l - 1.2), 0., 1.); color = vec4(mix(under(), uTree, max(.1, ring * mix(.75, .25, smoothstep(.1, .45, w))) * vHow.x * vHow.y), 1.);
}`];

// ---------------- the look ----------------
let mine = null, rim = [0, 0, 1], runs = [], close = [], woods = [];
export const numbers = c => ['uniform3fv', hex(c).slice(0, 3)];
// Where the projection ends: a circle that crosses the picture an eighth from the top, and holds everything you see below that.
function measure(town) {
  const G = town.ground(), { focus, reach } = town, { h, w } = town.now, spot = (u, v) => { const z = G[2] * u + G[5] * v + G[8]; return [(G[0] * u + G[3] * v + G[6]) / z, (G[1] * u + G[4] * v + G[7]) / z, z]; };
  const least = 1 / (3.3 * Math.max(focus, reach)), top = Math.min(0.75, G[5] < 0 ? (least - G[8]) / G[5] : 0.75), [fx, fy] = spot(0, top), F0 = Math.hypot(fx, fy), dx = fx / F0, dy = fy / F0;
  const flat = 1 - Math.min(1, Math.max(0, (town.map.getPitch() - 15) / 30)), F = F0 * (1 + 1.2 * flat * flat);
  let b = 0, side = 0; for (const u of [-1, 1]) { const [x, y, z] = spot(u, -1); if (z > 0) { b = Math.max(b, -(x * dx + y * dy)); side = Math.max(side, Math.abs(x * dy - y * dx)); } }
  b *= 1.14; side *= 1.14; const c = (F * F - b * b - side * side) / (2 * (F + b)), at = town.at;
  rim = [at[0] + dx * c, at[1] + dy * c, F - c];
  const m = town.m, deep = m[3] * rim[0] + m[7] * rim[1] + m[15] + Math.hypot(m[3], m[7]) * rim[2], starts = town.info.solidStarts;   // the furthest point of the rim
  runs = town.visible(starts, deep); close = town.visible(starts, Math.min(deep, focus * REACH)); woods = town.grow ? town.visible(town.info.treeStarts, Math.min(deep, reach * 3.4)) : [];
}
const REACH = 1.7;   // back edges only this far, as a multiple of how far the middle of the picture is
function walls(town, list) {
  const { gl } = town; gl.bindVertexArray(mine.walls);
  for (const [a, b] of list) {
    const from = town.firstCorner[a], n = town.firstCorner[b] - from; gl.bindBuffer(gl.ARRAY_BUFFER, town.b.corners); gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_SHORT, 8, from * 8); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_SHORT, 8, from * 8 + 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, mine.keen); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 4, from * 4); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
}
function trees(town, list) {
  const { gl } = town; gl.bindVertexArray(mine.trees);
  for (const [a, b] of list) {
    gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeAt); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 0, a * 4); gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeLook); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 0, a * 2);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, b - a);
  }
}
// How sharp every corner is: 0 for a bend of less than 20 degrees, 255 from 38 on. For each wall: at its start and at its end.
function keenness(town) {
  const { corners } = town.data, n = corners.length / 4, out = new Uint8Array(n * 4), at = new Uint8Array(n).fill(255), first = town.firstCorner;
  for (let s = 0; s + 1 < first.length; s++) {
    const from = first[s]; let end = from; while (end < first[s + 1] && !(corners[end * 4 + 3] & 32768)) end++;   // the last one repeats the first
    for (let i = from; i < end; i++) {
      const before = i > from ? i - 1 : end - 2; if (corners[i * 4 + 3] & 16384 || corners[before * 4 + 3] & 16384) continue;
      const next = i + 1 < end ? i + 1 : from + 1, X = corners[i * 4], Y = corners[i * 4 + 1], ax = X - corners[before * 4], ay = Y - corners[before * 4 + 1], bx = corners[next * 4] - X, by = corners[next * 4 + 1] - Y, l = Math.hypot(ax, ay) * Math.hypot(bx, by);
      if (l) { const k = Math.min(1, Math.max(0, (0.94 - (ax * bx + ay * by) / l) / 0.15)); at[i] = 255 * k * k * (3 - 2 * k); }
    }
  }
  for (let i = 0; i + 1 < n; i++) { out[i * 4] = at[i]; out[i * 4 + 1] = at[i + 1]; }
  return out;
}
// How much closer to you lines are drawn than they are: 1.5 thousandths of their distance, worked out from two points of the camera's own numbers.
export function pull(town) {
  const m = town.m, [x, y] = town.at, spot = (a, b, z) => [m[2] * a + m[6] * b + m[10] * z + m[14], m[3] * a + m[7] * b + m[11] * z + m[15]], p = spot(x, y, 0), q = spot(town.eye[0], town.eye[1], town.eye[2] * 0.5), slope = (q[0] - p[0]) / (q[1] - p[1]);
  return Math.min(0, p[0] - slope * p[1]) * 0.0015;
}
// While a look opens, the names, the pins, the areas, the arrows and the light over events wait until the town stands: nothing in the first three quarters, everything at the end. Gives back how much of it shows now. All my looks use this.
let began = 0, turn = 0, held = false; const kept = {};
export function late(town, now) {
  const much = Math.min(1, Math.max(0, now.open * 4 - 3)), names = document.querySelector('#map > .names'), { style, map } = town, hold = !much;
  if (town.pinned) { if (names) names.style.opacity = much; } else if (now.open < 1 && began !== town.opened) { began = town.opened; names?.animate([{ opacity: 0 }, { opacity: 0, offset: Math.max(0, (0.75 - now.open) / (1 - now.open)) }, { opacity: 1 }], (1 - now.open) * style.opening); }   // an animation ends by itself, whatever happens to the look meanwhile
  if (turn !== town.opened) { turn = town.opened; held = false; }   // a new opening: the map has just set everything again
  if (hold !== held) { held = hold; setTimeout(() => { if (town.style === style) for (const [id, k] of [['area', 'fill-opacity'], ['area-edge', 'line-width'], ['arrows', 'icon-opacity']]) { if (hold) kept[id] = map.getPaintProperty(id, k); map.setPaintProperty(id, k, hold ? 0 : kept[id]); } }); }   // only what the map sets again by itself, in case another look goes on before this one is open
  return much;
}
// The light over events. shown: how much of it is left at a place. Beyond the end of what a look shows, it would hang in the dark without a foot.
export function beams(town, much, shown, extra) {
  const all = town.beams; town.beams = all.map(b => ({ ...b, strong: b.strong * much * Math.min(1, Math.max(0, shown(...b.at))) })).filter(b => b.strong > 0.01); town.beam('beam', extra); town.beams = all;
}
export const until = (town, end) => (x, y) => (end - (town.m[3] * x + town.m[7] * y + town.m[15]) / town.reach) * 2;   // gone at so many times the distance to the middle of the picture
// How many pixels one point has, and how many pixels wide a side street, a road and a highway are in the middle of the picture.
export function points(town) { const { gl } = town, pt = gl.drawingBufferWidth / gl.canvas.clientWidth, px = 2 ** town.map.getZoom() / 78271.517 * pt; return { uPt: ['uniform1f', pt], uWide: ['uniform3f', 7.5 * px, 11 * px, 14 * px] }; }
const dyes = town => { const c = INK[town.look.night ? 'night' : 'day'], all = { uRim: ['uniform3f', ...rim], uMe2: ['uniform2f', ...(town.me[0] ? town.me : town.at)], uUnder: ['uniform1i', 5], uWho: ['uniform1i', 6], uFocus2: ['uniform1f', town.focus], uReach: ['uniform1f', REACH], ...points(town) }; for (const [k, name] of Object.entries({ room: 'uRoom', plate: 'uPlate', grid: 'uGrid', skin: 'uSkin', line: 'uLine', road: 'uRoad', edge: 'uEdge2', fast: 'uFast', lane: 'uLane', water: 'uWater', shore: 'uShore', tree: 'uTree' })) all[name] = numbers(c[k]); return all; };

export default {
  id: 'light', name: 'Hologram', opening: 1800, alive: false, masks: false, leaves: LEAVES,
  get map() { const night = document.documentElement.classList.contains('night'); return { ...MARK, area: { 'fill-color': night ? '#FFC52E' : '#FFB81C', 'fill-opacity': night ? 0.045 : 0.08 }, 'area-edge': { 'line-width': night ? 2 : 2.4, 'line-color': night ? '#FFC52E' : '#4A3000' } }; },
  ink: {
    night: { '--condo': '#B98D78', '--nightlife': '#5D4A66', '--event': '#FFC52E', '--pill': '#0A1822EE', '--pill-ink': '#EAF8FD', '--pill-line': '#8FC7DA66', '--name': '#D9EFF7', '--name-halo': '#06121AE6', '--number': '#D9EFF7', '--number-halo': '#06121AD9', '--arrow': '#A9E4F5', '--haze': '#04070CFF', '--land': '#04070C' },
    day: { '--nightlife': '#BBA3E8', '--event': '#FFB81C', '--pill': '#FFFFFF', '--pill-ink': '#0D2A3A', '--pill-line': '#0D3A4F33', '--name': '#0D3A4F', '--name-halo': '#F3F8FAF2', '--number': '#0D3A4F', '--number-halo': '#F3F8FAE6', '--arrow': '#DCE8EE', '--haze': '#C9D6DDFF', '--land': '#F3F8FA' },
  },
  programs: { ground: GROUND, room: ROOM, wall: WALL, roof: ROOF, who: WHO, whoRoof: WHO_ROOF, back: BACK, crest: CREST, sands: SANDS, whoSands: WHO_SANDS, sandsLine: SANDS_LINE, shape: SHAPE, tree: TREE },
  prepare(town, gl) {
    // A place outside the rim isn't there, so its name shouldn't hang in the dark either: for the names it's off the screen.
    if (!town.rimmed) { town.rimmed = true; const project = town.project; town.project = function (x, y, ...rest) { const p = project.call(this, x, y, ...rest); if (this.style?.id === 'light' && Math.hypot(x - rim[0], y - rim[1]) > rim[2]) p[1] = -1e5; return p; }; }
    const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }, on = (at, n) => { for (const i of at) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, n); } };
    marina.place(town); gl.bindVertexArray(null); const discs = [0, 1, 2].flatMap(k => [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]].flatMap(([x, y]) => [x, y, k]));
    mine = { keen: buffer(keenness(town)), disc: buffer(new Float32Array(discs)), walls: gl.createVertexArray(), trees: gl.createVertexArray() };
    gl.bindVertexArray(mine.walls); gl.bindBuffer(gl.ARRAY_BUFFER, town.b.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); on([1, 2, 3], 1);
    gl.bindVertexArray(mine.trees); gl.bindBuffer(gl.ARRAY_BUFFER, mine.disc); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); on([2, 3], 1); gl.bindVertexArray(null);
  },
  before(town, gl, now) {
    measure(town); const who = town.sheet('who', now.w, now.h, true), all = dyes(town);
    town.onto(who); gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('who', all); walls(town, close); gl.disable(gl.CULL_FACE); town.use('whoRoof', all); town.roofs(close); marina.draw(town, 'whoSands', all);
  },
  ground(town) { town.mask(); town.use('ground', dyes(town)); town.full(); },
  draw(town, gl, now) {
    const all = dyes(town), under = town.sheet('under', now.w, now.h), dark = !!now.night;
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); town.use('room', all); town.full(); gl.disable(gl.BLEND); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
    town.bind(6, town.sheet('who', now.w, now.h, true)); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, under.t); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, now.w, now.h); gl.activeTexture(gl.TEXTURE0);   // the ground, to look through
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('wall', all); walls(town, runs);
    gl.disable(gl.CULL_FACE); town.use('roof', all); town.roofs(runs); town.shapes('shape', all); marina.draw(town, 'sands', all);
    if (woods.length) { town.use('tree', all); trees(town, woods); }
    gl.depthMask(false); gl.enable(gl.BLEND);
    // Its own back edges. Night: light on top of light. Day: ink on glass.
    gl.disable(gl.DEPTH_TEST); gl.blendEquation(gl.FUNC_ADD); dark ? gl.blendFunc(gl.ONE, gl.ONE) : gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); town.use('back', all); walls(town, close); gl.disable(gl.CULL_FACE);
    gl.blendEquation(dark ? gl.MAX : gl.MIN); marina.lines(town, 'sandsLine', { ...all, uPull: ['uniform1f', 0], uBehind: ['uniform1f', 1] });
    // Lines keep the brightest (night) or the darkest (day) of what's there, so nothing adds up where they cross.
    gl.enable(gl.DEPTH_TEST); gl.blendEquation(dark ? gl.MAX : gl.MIN); gl.blendFunc(gl.ONE, gl.ONE);
    all.uPull = ['uniform1f', pull(town)]; town.use('crest', all); walls(town, runs); marina.lines(town, 'sandsLine', { ...all, uBehind: ['uniform1f', 0] });
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); gl.depthMask(true);
    beams(town, late(town, now), (x, y) => 10 - 10 * Math.hypot(x - rim[0], y - rim[1]) / rim[2]);
  },
};
