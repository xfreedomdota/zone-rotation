// WIRE: the holographic wireframe. Black boxes, bright edges: the model itself, before anybody painted it.
// Every building is filled with the colour of the ground, so it hides what's behind it. All lines are ribbons, equally thick everywhere. The event is the only solid thing.
//   before  who stands in front at every second pixel (sheet "whose"), for a building's own back edges
//   ground  the net on the land, the net on the water, the shore and the rails of the roads, from marks the map leaves behind (see MARK in light.js)
//   draw    boxes with their net > landmarks > own back edges > edges > trees > at night a small glow > the light over events
import { GLSL, HEIGHT, SOLID, GROUP, EDGE, PAINT, FORM, FULL, COMMON } from '../base.js?v=ee58594d';
import * as marina from './marina.js?v=ee58594d';
import { OWN, RIBBON, OUT, MARK, LEAVES, STREETS, numbers, points, pull, late, beams, until } from './light.js?v=ee58594d';

const INK = {   // the colours of the look, night and day
  night: { base: '#020507', gap: '#10191E', rail: '#F4FBFF', side: '#A9C3CE', land: '#14313D', water: '#123A5E', shore: '#3F86B5', edge: '#B9D3DE', mesh: '#3D6373', tree: '#2F7A5C', lit: '#FFF3D2' },
  day: { base: '#E4EAED', gap: '#FFFFFF', rail: '#0B151B', side: '#3D4E58', land: '#C3CFD5', water: '#8FBFDC', shore: '#2F7FAE', edge: '#1B2A33', mesh: '#7C919C', tree: '#4D8F72', lit: '#4A3000' },
};
const END = 3.2, CLOSE = 1.6, CAGE = 1.15;   // how far you can see, how far corners are drawn, and how far back edges. 1 is the distance to the middle of the picture

// ---------------- pieces of shader ----------------
// Buildings grow over the last stretch before the far end, and while the look opens all of them rise together.
const RISE = `
uniform float uFull, uPt, uOpen;   // uFull: how far away 1 is. uPt: how many pixels one point has
float risen(vec2 mid) { return (1. - smoothstep(${END - 0.35}, ${END - 0.02}, (uMatrix * vec4(mid, 0., 1.)).w / uFull)) * smoothstep(.2, .8, uOpen); }`;
// Lines at every whole number of f, "wide" pixels wide. x: how much of the pixel they cover, faded out where the gaps get too small. y: their even tone from there on.
const LINES = `
vec2 lines(vec3 f, float wide) {
  vec3 a = dFdx(f), b = dFdy(f), w = sqrt(a * a + b * b) + 1e-6, l = abs(fract(f + .5) - .5) / w, seen = 1. - smoothstep(.09, .24, w), c = clamp(wide * .5 + .5 - l, 0., 1.) * seen;
  return vec2(max(c.x, max(c.y, c.z)), dot(min(w * wide, .5) * (1. - seen), vec3(1.))); }
// The same as a net whose squares never get smaller than "gap" pixels: further away every second line goes, then every fourth.
float net(vec2 g, float wide, float gap) {
  vec3 f = vec3(g, g.x + g.y), a = dFdx(f), b = dFdy(f), w = sqrt(a * a + b * b) + 1e-6; float level = max(0., log2(max(w.x, w.y) * gap)), k = exp2(floor(level)); vec3 l = abs(fract(f / k + .5) - .5) * k / w, m = abs(fract(f / k * .5 + .5) - .5) * k * 2. / w;
  l = clamp(wide * .5 + .5 - l, 0., 1.); m = clamp(wide * .5 + .5 - m, 0., 1.); return max(max(l.x, max(l.y, l.z)) * (1. - fract(level)), max(m.x, max(m.y, m.z))); }`;
// What a wall or a roof looks like: the ground's colour with a thin net. By day the streets shine through it.
const BOX = `
uniform vec3 uBase, uMesh; uniform sampler2D uUnder; uniform float uNight, uPt, uOpen; flat in vec4 vOwn; out vec4 color;
vec3 empty() { return uNight > .5 ? uBase : min(mix(uBase, texelFetch(uUnder, ivec2(gl_FragCoord.xy), 0).rgb, .13), uBase); }
void main() {
  bool lit = vOwn.a > .95, place = vOwn.a > .7;   // place: something that's open now
  float close = net(vNet.xy * 2., uPt * .5, uPt * 5.), away = smoothstep(.9, 1.6, vNet.z) * step(vNet.z, 8.), thin = mix(lines(vec3(vNet.xy, vNet.x + vNet.y), uPt * .4).x, .22, away) * (1. - smoothstep(2.2, 3.1, vNet.z)); vec3 c = empty();
  c = place ? mix(c, vOwn.rgb, mix(.14, .85, close)) : mix(c, uMesh, thin * smoothstep(.75, 1., uOpen));
  color = vec4(lit ? mix(vOwn.rgb, vec3(.29, .19, 0.), vNet.z > 8. ? 0. : .7 * net(vNet.xy * 2., uPt * .5, uPt * 6.)) : c, 1.);
}`;

// ---------------- the ground ----------------
const GROUND = [FULL, `${GLSL}${COMMON}${LINES}${STREETS}
in vec2 vAt; in vec3 vRay; uniform float uFocus, uPt, uFull; uniform vec3 uBase, uLand, uWater, uShore, uGap, uRail, uSide, uWide; out vec4 color;
void main() {
  if (vRay.z * uFocus < .02) { color = vec4(uBase, 1.); return; }   // above the horizon: nothing
  float far = 1. / vRay.z; vec2 at = (uHere + vRay.xy * far) * .25, ex = dFdx(at), ey = dFdy(at);   // in metres
  float e = sqrt(max(dot(ex, ex), dot(ey, ey)));   // how many metres one pixel covers
  vec3 wide = uWide * uFocus / far, ok = sure(e); vec4 m, near, by, soft;   // wide: how many pixels wide roads are here
  around(vAt, uPixel * uPt * mix(1.6, mix(.4, 1.2, smoothstep(2., 7., wide.x)), ok.x), uPixel * uPt * mix(2., mix(.6, 2.2, smoothstep(2., 10., wide.y)), ok.y), m, near, by, soft);   // the rails, see STREETS
  vec2 sea = shore(soft.w, uPt * .9); float wet = sea.x; soft *= mix(.7, 1.2, uNight);
  vec3 c = mix(uBase, uLand, lines(vec3(at / 20., .5), uPt * .5).x * (1. - wet));
  c = mix(c, uWater, lines(vec3(at.y, at.y * .5 + at.x * .866, at.y * .5 - at.x * .866) / 39., uPt * .5).x * wet);   // triangles of 45 metres
  c = mix(c, uShore, sea.y * (1. - smoothstep(5., 11., e)));
  c = mix(c, uSide, max(near.r * ok.x, soft.r * (1. - ok.x) * .7)); c = mix(c, uRail, max(by.g * ok.y, soft.g * (1. - ok.y)));
  vec3 open = smoothstep(vec3(1.5), vec3(5.), wide);   // a road that's too narrow for a gap is one line
  c = mix(c, mix(uSide, uGap, open.x), min(m.r * 2., 1.) * ok.x); c = mix(c, mix(uRail, uGap, open.y), m.g * ok.y);
  c = mix(c, uRail, max(by.b * ok.z, soft.b * (1. - ok.z)) * (1. - m.b * ok.z) * mix(1., .4, m.g * open.y));   // quieter where it lies on a road: ramps into a tunnel would look like loops
  c = mix(c, mix(uRail, uGap, open.z), m.b * ok.z);
  c = mix(c, uSide, smoothstep(.5, 1., min(m.g, m.b)) * (1. - smoothstep(.3, .8, e)));   // the dashed middle of a highway
  color = vec4(mix(uBase, c, smoothstep(0., .15, uOpen)), 1.);
}`];
// The far end: the ground, with the arrows the map puts on it, sinks into nothing.
const VEIL = [FULL, `${GLSL}${COMMON} in vec3 vRay; uniform float uFull; uniform vec3 uBase; out vec4 color;
void main() { color = vec4(uBase, vRay.z * uFull < .02 ? 1. : smoothstep(1.2, ${END - 0.1}, 1. / (vRay.z * uFull))); }`];

// ---------------- what stands up ----------------
// aNet: how far along the walls this corner is, in 64ths of a square of about 8 metres, and its upright (how strong + 256 x how wide the building is, in metres). See weave().
const NET = 'layout(location=3) in uvec2 aNet; layout(location=4) in uvec2 aNext;';
const WALL = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${PAINT}${OWN}${RISE}${NET}
out vec3 vNet; flat out vec4 vOwn;
void main() {
  Solid s = solid(aFrom.z); if (!wall(s)) { ${OUT} }
  float down = sunk(s, aFrom.z) * risen(vec2(s.look.zw)), foot = press(s.foot) * down, high = press(s.top) * down; if (high < foot + .02) { ${OUT} }
  gl_Position = uMatrix * vec4(mix(vec2(aFrom.xy), vec2(aTo.xy), aCorner.x), mix(foot, high, aCorner.y), 1.);
  vNet = vec3(mix(float(aNet.x), float(aNext.x), aCorner.x) / 64., aCorner.y * max(1., floor((press(s.top) - press(s.foot)) / 8. + .5)), gl_Position.w / uFull); vOwn = own(s.look);
}`, `${GLSL}${LINES} in vec3 vNet; ${BOX}`];
const ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${PAINT}${OWN}${RISE}
layout(location=0) in uvec4 aCorner; layout(location=1) in uvec2 aFlat; out vec3 vNet; flat out vec4 vOwn;
void main() {
  Solid s = solid(aCorner.z); float down = sunk(s, aCorner.z) * risen(vec2(s.look.zw)); if (!shown(s) || down < .004) { ${OUT} }
  gl_Position = uMatrix * vec4(vec2(aCorner.xy), press(s.top + float(aCorner.w & 8191u) * .1) * down, 1.); vNet = vec3(vec2(aFlat) / 128., gl_Position.w / uFull); vOwn = own(s.look);
}`, WALL[1].replace('mix(.14, .85, close)', 'mix(.1, .5, close)').replace(', .22, away)', ', .1, away)')];
// The edges of a wall, three ribbons in one go: along the roof (0), up its first corner (1), along the foot (2).
const INKED = `flat in uvec2 vWho; in float vOff; flat in float vWide; flat in vec4 vInk; uniform float uNight, uBehind; uniform sampler2D uWho; out vec4 color;
void main() {
  if (uBehind > .5) { uvec4 w = uvec4(texelFetch(uWho, ivec2(gl_FragCoord.xy * .5), 0) * 255. + .5); if (((w.x << 8) | w.y) != vWho.x || ((w.z << 8) | w.w) != vWho.y) discard; }   // back edges: only where nothing else stands in front
  float a = clamp(vWide * .5 + .5 - abs(vOff), 0., 1.) * vInk.a; color = vec4(mix(mix(vec3(1.), vInk.rgb, a), vInk.rgb * a, uNight), 1.);
}`;
const EDGES = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${PAINT}${OWN}${RISE}${NET}${RIBBON}
uniform vec3 uEdgeInk, uLitInk; uniform float uBehind, uNight, uMetre, uOnly; flat out uvec2 vWho; uniform float uDark;   // uMetre: how many pixels a metre is, at distance 1
void main() {
  int part = gl_VertexID >> 2; Solid s = solid(aFrom.z); if (!wall(s)) { ${OUT} }
  float down = sunk(s, aFrom.z) * risen(vec2(s.look.zw)), foot = press(s.foot) * down, high = press(s.top) * down; vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy);
  vec4 p = uMatrix * vec4(a, part == 0 ? high : foot, 1.), q = uMatrix * vec4(part == 1 ? a : b, part == 2 ? foot : high, 1.), it = own(s.look);
  float far = p.w / uFull, size = float(aNet.y >> 8) * uMetre / p.w, strong = part == 1 ? float(aNet.y & 255u) / 255. * .8 : part == 2 ? .6 : 1.; bool lit = it.a > .95, place = it.a > .7;
  if ((aFrom.w & 8192u) > 0u && part != 1) strong *= .45;   // a wall between two neighbours
  strong *= part == 0 ? mix(1., .3, smoothstep(.8, 2.4, far)) : 1. - smoothstep(1., 1.9, far);   // corners fade first, roof lines last
  strong *= mix(smoothstep(3., 12., size), 1., place ? .6 : 0.) * (1. - smoothstep(${END - 0.7}, ${END - 0.1}, far));   // small houses fade before their lines run into each other
  if (part == 1) strong *= smoothstep(2., 7., (high - foot) * uMetre / p.w);
  if (uBehind > .5) strong *= lit ? 0. : mix(.5, .25, uNight) * (1. - smoothstep(${CAGE - 0.3}, ${CAGE}, far));
  vInk = vec4(lit ? uLitInk : place || (it.a > 0. && (part == 0 || it.a < .4)) ? it.rgb : uEdgeInk, strong);   // condos only have their colour on the roof line
  if (strong < .02 || (uOnly > .5) != (lit && uDark > .5) || !ribbon(p, q, vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1), uPt * (part == 0 ? 1. : .6) * (place ? 1.5 : 1.) * mix(1., .75, smoothstep(.9, 2.2, far)))) { ${OUT} }
  vWho = s.look.zw;
}`, `${GLSL}${INKED}`];

// Who is in front? The middle of the nearest building's group, as four bytes. Landmarks with their own shape: all ones.
const WHOSE = `${GLSL} flat in uvec2 vWho; out vec4 color; void main() { color = vec4(vWho.x >> 8, vWho.x & 255u, vWho.y >> 8, vWho.y & 255u) / 255.; }`;
const WHO = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${RISE} flat out uvec2 vWho;
void main() { Solid s = solid(aFrom.z); if (!wall(s)) { ${OUT} } float down = sunk(s, aFrom.z) * risen(vec2(s.look.zw)); gl_Position = uMatrix * vec4(mix(vec2(aFrom.xy), vec2(aTo.xy), aCorner.x), press(mix(s.foot, s.top, aCorner.y)) * down, 1.); vWho = s.look.zw; }`, WHOSE];
const WHO_ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${RISE} layout(location=0) in uvec4 aCorner; flat out uvec2 vWho;
void main() { Solid s = solid(aCorner.z); if (!shown(s)) { ${OUT} } gl_Position = uMatrix * vec4(vec2(aCorner.xy), press(s.top + float(aCorner.w & 8191u) * .1) * sunk(s, aCorner.z) * risen(vec2(s.look.zw)), 1.); vWho = s.look.zw; }`, WHOSE];
const ONES = `${GLSL} out vec4 color; void main() { color = vec4(1.); }`;
const WHO_SHAPE = [`${GLSL}${HEIGHT}${FORM}${RISE} void main() { vec3 p = form(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z * risen(uMid.xy), 1.); }`, ONES];
const WHO_SANDS = [`${GLSL}${HEIGHT}${marina.SANDS}${RISE} void main() { vec3 p = sands(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z * risen(uMid.xy), 1.); }`, ONES];

// Landmarks: their own shape, filled like the buildings, and the wires of their true frame, see frames().
const SHAPE = [`${GLSL}${HEIGHT}${FORM}${PAINT}${OWN}${RISE} uniform uvec4 uLook; out vec3 vNet; flat out vec4 vOwn;
void main() { vec3 p = form(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z * risen(uMid.xy), 1.); vNet = vec3(.5, .5, 9.); vOwn = own(uLook); if (vOwn.a > .7 && vOwn.a < .95) vOwn.a = .36; }`, WALL[1]];
const FRAME = [`${GLSL}${HEIGHT}${PAINT}${OWN}${RISE}${RIBBON}
layout(location=1) in ivec4 aOne; layout(location=2) in ivec4 aTwo; uniform vec4 uMid; uniform float uDown, uBehind, uNight, uOnly, uDark; uniform uvec4 uLook; uniform vec3 uEdgeInk, uLitInk; flat out uvec2 vWho;   // aOne.w: how sharp this edge is
vec4 at(vec3 p) { float all = press(uMid.z) / uMid.z; p = uMid.w == 1. ? p * all : vec3(p.xy, (uMid.w > 1. ? p.z * all : press(p.z)) * uDown); return uMatrix * vec4(uMid.xy + p.xy * 4., p.z * risen(uMid.xy), 1.); }
void main() {
  vec4 p = at(vec3(aOne.xyz) * .05), q = at(vec3(aTwo.xyz) * .05), it = own(uLook); float far = p.w / uFull, keen = float(aOne.w) / 255., size = length((q.xy / q.w - p.xy / p.w) / uPixel * .5);
  float strong = mix(.5, .95, keen) * smoothstep(2., 8., size) * mix(1., .45, smoothstep(.8, 2.4, far)) * (1. - smoothstep(${END - 0.7}, ${END - 0.1}, far)) * smoothstep(.2, .6, uOpen); bool lit = it.a > .95; if (uBehind > .5) strong *= lit ? 0. : mix(.4, .25, uNight);
  vInk = vec4(lit ? uLitInk : it.a > 0. ? it.rgb : uEdgeInk, strong); vWho = uvec2(65535u);
  if (strong < .02 || (uOnly > .5) != (lit && uDark > .5) || !ribbon(p, q, vec2(gl_VertexID & 1, gl_VertexID >> 1), uPt * mix(.5, .8, keen))) { ${OUT} }
}`, EDGES[1]];
const SANDS = [`${GLSL}${HEIGHT}${marina.SANDS}${PAINT}${OWN}${RISE} out vec3 vNet; flat out vec4 vOwn;
void main() { vec3 p = sands(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z * risen(uMid.xy), 1.); vNet = vec3(aSpot.xy / 8., gl_Position.w / uFull); vOwn = own(uLook); }`, WALL[1]];
const SANDS_LINE = [`${GLSL}${HEIGHT}${PAINT}${OWN}${RISE}${RIBBON}
layout(location=0) in vec2 aCorner; layout(location=1) in vec3 aOne; layout(location=2) in vec4 aTwo; uniform vec4 uMid; uniform float uDown, uBehind, uNight; uniform uvec4 uLook; uniform vec3 uEdgeInk, uLitInk; flat out uvec2 vWho;
vec4 at(vec3 p) { return uMatrix * vec4(uMid.xy + p.xy * 4., press(p.z) * uDown * risen(uMid.xy), 1.); }
void main() {
  vec4 p = at(aOne), it = own(uLook); float far = p.w / uFull, strong = (aTwo.w > .9 ? 1. : aTwo.w > .4 ? .6 : .4 * (1. - smoothstep(.8, 1.5, far))) * mix(1., .5, smoothstep(.8, 2.4, far)) * (1. - smoothstep(${END - 0.7}, ${END - 0.1}, far)); if (uBehind > .5) strong *= mix(.5, .25, uNight);
  vInk = vec4(it.a > .95 ? uLitInk : it.a > 0. ? it.rgb : uEdgeInk, strong); vWho = uvec2(65535u);
  if (strong < .02 || !ribbon(p, at(aTwo.xyz), aCorner, uPt * (aTwo.w > .9 ? 1.4 : .7))) { ${OUT} }
}`, EDGES[1]];

// A tree: a wire umbrella of one ring and six ribs. Further away only the ring.
const TREE = [`${GLSL}${HEIGHT}${RISE}
layout(location=0) in vec3 aWire; layout(location=1) in vec3 aSide; layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uGrow, uTrees; out vec3 vSide; flat out float vFaint;   // aSide: 0 at the ribs on both sides and at the ring. uTrees: from how far to how far
void main() {
  float far = (uMatrix * vec4(aAt, 0., 1.)).w / uFull, r = aLook.x * .05 * uGrow.x * smoothstep(.5, .9, uOpen) * (1. - smoothstep(${END - 1.1}, ${END - 0.8}, far)); if (far < uTrees.x || far >= uTrees.y || r < .3) { ${OUT} }
  float turn = aLook.y * .7, c = cos(turn), s = sin(turn); gl_Position = uMatrix * vec4(aAt + mat2(c, s, -s, c) * aWire.xy * r * 4., aWire.z * r * (.86 + .3 * fract(aLook.y * .37)), 1.); vSide = aSide; vFaint = mix(.85, .4, smoothstep(.7, 2., far));
}`, `${GLSL} in vec3 vSide; flat in float vFaint; uniform vec3 uTree; uniform float uNight, uPt; out vec4 color;
void main() { vec3 a = dFdx(vSide), b = dFdy(vSide), l = vSide / (sqrt(a * a + b * b) + 1e-6); float k = clamp(uPt * .3 + .5 - min(l.x, min(l.y, l.z)), 0., 1.) * vFaint; color = vec4(mix(mix(vec3(1.), uTree, k), uTree * k, uNight), 1.); }`];
const RING = [`${GLSL}${HEIGHT}${RISE}
layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uGrow, uTrees; out vec2 vSpot; flat out float vFaint;
void main() {
  float far = (uMatrix * vec4(aAt, 0., 1.)).w / uFull, r = aLook.x * .05 * uGrow.x * smoothstep(.5, .9, uOpen) * (1. - smoothstep(${END - 1.1}, ${END - 0.8}, far)); if (far < uTrees.x || far >= uTrees.y || r < .3) { ${OUT} }
  vSpot = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = uMatrix * vec4(aAt + vSpot * r * 4., r * (.86 + .3 * fract(aLook.y * .37)), 1.); vFaint = 1. - smoothstep(1., 2., far); if (fract(aLook.y * .618 + aLook.x * .031) < .5) { ${OUT} }
}`, `${GLSL} in vec2 vSpot; flat in float vFaint; uniform vec3 uTree; uniform float uNight, uPt; out vec4 color;
void main() { float r = length(vSpot), w = max(length(vec2(dFdx(r), dFdy(r))), 1e-5), k = clamp(uPt * .3 + .5 - abs(1. - uPt * .3 * w - r) / w, 0., 1.) * mix(1., .35, smoothstep(.12, .4, w)) * vFaint; color = vec4(mix(mix(vec3(1.), uTree, k), uTree * k, uNight), 1.); }`];

// At night bright lines have a small glow: the picture four times smaller, blurred, and added on top. White lines glow blue, coloured ones in their own colour. Yellow only a little and more orange, so the event keeps exactly its own yellow.
const BRIGHT = [FULL, `${GLSL} in vec2 vAt; uniform sampler2D uUnder; uniform vec2 uPixel; out vec4 color; vec3 at(float x, float y) { return texture(uUnder, vAt + uPixel * vec2(x, y)).rgb; }
void main() { vec3 c = (at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.)) * .25; float most = max(c.r, max(c.g, c.b)), pure = smoothstep(.15, .5, 1. - min(c.r, min(c.g, c.b)) / max(most, .01)); color = vec4(max(c - .07, 0.) * mix(vec3(.35, .72, 1.), c.r > c.g && c.g > c.b ? vec3(.5, .2, 0.) : vec3(1.), pure), 1.); }`];
const BLUR = [FULL, `${GLSL} in vec2 vAt; uniform sampler2D uSoft; uniform vec2 uStep; out vec4 color;
void main() { color = texture(uSoft, vAt) * .227 + (texture(uSoft, vAt + uStep * 1.385) + texture(uSoft, vAt - uStep * 1.385)) * .316 + (texture(uSoft, vAt + uStep * 3.231) + texture(uSoft, vAt - uStep * 3.231)) * .07; }`];
const GLOW = [FULL, `${GLSL} in vec2 vAt; uniform sampler2D uSoft; out vec4 color; void main() { color = vec4(texture(uSoft, vAt).rgb * .5, 0.); }`];
function glow(town, gl, now, all) {
  const w = now.w >> 2, h = now.h >> 2, a = town.sheet('soft', w, h), b = town.sheet('soft2', w, h); all.uSoft = ['uniform1i', 9];
  gl.activeTexture(gl.TEXTURE5); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, now.w, now.h); gl.activeTexture(gl.TEXTURE0);
  town.onto(a); town.use('bright', all); town.full(); town.bind(9, a); town.onto(b); town.use('blur', { ...all, uStep: ['uniform2f', 1 / w, 0] }); town.full(); town.bind(9, b); town.onto(a); town.use('blur', { ...all, uStep: ['uniform2f', 0, 1 / h] }); town.full(); town.bind(9, a);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, now.w, now.h); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE); town.use('glow', all); town.full(); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
}

// ---------------- things worked out once ----------------
// For every corner: how far along the walls it is (a whole number of squares at every sharp corner, so the net fits), its upright, and where it lies on the net of the roof, which is turned along the longest wall.
function weave(town) {
  const { corners } = town.data, first = town.firstCorner, n = corners.length / 4, out = new Uint16Array(n * 4), X = i => corners[i * 4], Y = i => corners[i * 4 + 1];
  for (let s = 0; s + 1 < first.length; s++) {
    const from = first[s], to = first[s + 1]; let end = from; while (end < to && !(corners[end * 4 + 3] & 32768)) end++;
    const m = end - from - 1; if (m < 3) continue;   // the last one repeats the first
    const size = new Float32Array(m), keen = new Float32Array(m), gap = i => corners[(from + i) * 4 + 3] & 16384; let best = 0, cos = 1, sin = 0;
    for (let i = 0; i < m; i++) { const dx = X(from + i + 1) - X(from + i), dy = Y(from + i + 1) - Y(from + i), l = size[i] = Math.hypot(dx, dy) / 4; if (l > best && !gap(i)) { best = l; cos = dx / l / 4; sin = dy / l / 4; } }
    for (let i = 0; i < m; i++) { const b = (i + m - 1) % m, p = from + b, c = from + i; keen[i] = gap(i) || gap(b) ? 1 : 1 - ((X(c) - X(p)) * (X(c + 1) - X(c)) + (Y(c) - Y(p)) * (Y(c + 1) - Y(c))) / Math.max(1e-3, 16 * size[b] * size[i]); }   // 0: straight on, .15: a bend of 30 degrees
    // Along the walls, from one sharp corner to the next: a whole number of squares each. A round building has none and starts anywhere.
    const sharp = []; keen.forEach((k, i) => k > 0.15 && sharp.push(i)); const start = sharp[0] ?? 0, stops = sharp.length ? sharp : [0], long = (a, b) => { let l = 0; for (let k = a; k < b; k++) l += size[k % m]; return l; }, cells = l => Math.max(1, Math.round(l / 8));
    let base = start ? cells(long(stops.at(-1), start + m)) : 0;   // the wall that runs past the last corner to the first belongs to both ends of the count
    stops.forEach((a, i) => {
      const b = stops[i + 1] ?? start + m, all = long(a, b), many = cells(all); let far = 0, rod = 0;
      for (let k = a; k < b; k++) {
        const c = k % m, there = many * far / all, before = size[(c + m - 1) % m]; if (k <= m) out[(from + k) * 4] = (base + there) * 64; if (k >= m) out[(from + c) * 4] = there * 64;
        let up = 0; if (keen[c] > 0.15) up = Math.round(255 * Math.min(1, Math.max(0.35, Math.min(size[c], before) / 2.5))); else if (!far || keen[c] > 0.002 && far - rod >= 4 && all - far >= 3) { up = 120; rod = far; }   // round walls: an upright every 4 metres or more
        out[(from + c) * 4 + 1] = up; far += size[c];
      }
      base += many;
    });
    if (!start) out[(from + m) * 4] = base * 64; out[(from + m) * 4 + 1] = out[from * 4 + 1];
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; const spots = []; for (let i = from; i < to; i++) { const x = (X(i) * cos + Y(i) * sin) / 4, y = (Y(i) * cos - X(i) * sin) / 4; spots.push(x, y); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const w = Math.max(x1 - x0, 0.1), h = Math.max(y1 - y0, 0.1), a = Math.max(1, Math.round(w / 8)), b = Math.max(1, Math.round(h / 8)), small = Math.min(255, Math.round(Math.min(w, h))) << 8;
    for (let i = from; i < to; i++) { const k = (i - from) * 2; out[i * 4 + 1] |= small; out[i * 4 + 2] = (spots[k] - x0) / w * a * 128; out[i * 4 + 3] = (spots[k + 1] - y0) / h * b * 128; }
  }
  return out;
}
// The frame of every landmark: the edges between two triangles that don't lie in one plane. So a dome gets its ribs and rings, but not the slanted lines inside each pane.
export function frames(town) {
  const { shapeAt: at, shapeTris: tris, info } = town, all = [], runs = new Map();
  for (const f of info.shapes ?? []) {
    const seen = new Map(), begin = all.length / 8;
    for (let i = f.start; i < f.start + f.count; i += 3) {
      const v = [0, 1, 2].map(k => (f.first + tris[i + k]) * 4), p = v.map(q => [at[q], at[q + 1], at[q + 2]]), u = [0, 1, 2].map(k => p[1][k] - p[0][k]), w = [0, 1, 2].map(k => p[2][k] - p[0][k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n); if (l < 1) continue;   // a triangle without a surface
      for (let k = 0; k < 3; k++) { const a = p[k], b = p[(k + 1) % 3], A = a.join(), B = b.join(), key = A < B ? A + ' ' + B : B + ' ' + A, one = seen.get(key); if (one) one.n.push(n.map(x => x / l)); else seen.set(key, { a, b, n: [n.map(x => x / l)] }); }
    }
    for (const { a, b, n } of seen.values()) {
      const bend = n.length < 2 ? 1 : 1 - Math.abs(n[0][0] * n[1][0] + n[0][1] * n[1][1] + n[0][2] * n[1][2]); if (bend < 0.0002) continue;   // about 1 degree
      all.push(...a, Math.round(255 * Math.min(1, bend / 0.12)), ...b, 0);
    }
    runs.set(f, [begin, all.length / 8 - begin]);
  }
  return { data: new Int16Array(all), runs };
}

// ---------------- the look ----------------
let mine = {}, runs = [], close = [], cages = [], further = [], woods = [];
// The parts of "all" that aren't in "some". Both are lists of [from, to], in order.
const rest = (all, some) => { const out = []; for (let [a, b] of all) { for (const [c, d] of some) if (d > a && c < b) { if (c > a) out.push([a, c]); a = d; } if (a < b) out.push([a, b]); } return out; };
function measure(town) {
  const { reach, info } = town; runs = town.visible(info.solidStarts, reach * END); close = town.visible(info.solidStarts, reach * CLOSE); cages = town.visible(info.solidStarts, reach * CAGE); further = rest(runs, close); woods = town.grow ? town.visible(info.treeStarts, reach * (END - 0.8)) : [];
}
// Walls (4 corners each) or their edges: parts = 1 roof lines only, 3 all three.
function walls(town, list, parts = 0) {
  const { gl } = town, US = gl.UNSIGNED_SHORT; gl.bindVertexArray(parts ? mine.edges : mine.walls);
  for (const [a, b] of list) {
    const from = town.firstCorner[a], n = town.firstCorner[b] - from; gl.bindBuffer(gl.ARRAY_BUFFER, town.b.corners); gl.vertexAttribIPointer(1, 4, US, 8, from * 8); gl.vertexAttribIPointer(2, 4, US, 8, from * 8 + 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, mine.net); gl.vertexAttribIPointer(3, 2, US, 8, from * 8); gl.vertexAttribIPointer(4, 2, US, 8, from * 8 + 8);
    parts ? gl.drawElementsInstanced(gl.TRIANGLES, parts * 6, US, 0, n) : gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
}
function roofs(town, list) { const { gl } = town; gl.bindVertexArray(mine.roofs); for (const [a, b] of list) gl.drawElements(gl.TRIANGLES, town.firstRoof[b] - town.firstRoof[a], gl.UNSIGNED_INT, town.firstRoof[a] * 4); }
function trees(town, all, near) {
  const { gl } = town; town.use(near ? 'tree' : 'ring', { ...all, uTrees: ['uniform2f', ...(near ? [0, 0.95] : [0.95, 9])] }); gl.bindVertexArray(near ? mine.trees : mine.rings);
  for (const [a, b] of near ? town.visible(town.info.treeStarts, town.reach * 0.95) : woods) {
    gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeAt); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 0, a * 4); gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeLook); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 0, a * 2);
    near ? gl.drawArraysInstanced(gl.TRIANGLES, 0, 54, b - a) : gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b - a);
  }
}
// The wires of the landmarks in view.
function frame(town, all) {
  const { gl, m } = town; town.use('frame', all); const { u } = town.own.frame; gl.bindVertexArray(mine.frames); gl.bindBuffer(gl.ARRAY_BUFFER, mine.frame);
  for (const [f, [from, n]] of mine.runs) {
    const [x, y] = f.at, r = Math.max(f.wide, f.high) * 4, W = m[3] * x + m[7] * y + m[15], X = m[0] * x + m[4] * y + m[12], w = Math.hypot(m[3], m[7]) * r; if (W - w > town.reach * END || W + w < 0 || Math.abs(X) > W + w + Math.hypot(m[0], m[4]) * r) continue;
    gl.uniform4f(u.uMid, x, y, f.high, f.whole); gl.uniform4ui(u.uLook, f.kinds[0] | f.kinds[1] << 8, f.venue, 0, 0); gl.uniform1f(u.uDown, f.lead < 0 || f.whole === 1 ? 1 : town.sunk(f.lead ?? 0));
    gl.vertexAttribIPointer(1, 4, gl.SHORT, 16, from * 16); gl.vertexAttribIPointer(2, 4, gl.SHORT, 16, from * 16 + 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
}
// The numbers every program of this look may need.
function dyes(town) {
  const c = INK[town.look.night ? 'night' : 'day'], { gl, m } = town;
  const all = { uFull: ['uniform1f', town.reach], ...points(town), uMetre: ['uniform1f', Math.hypot(m[0], m[4]) * 2 * gl.drawingBufferWidth], uUnder: ['uniform1i', 5], uWho: ['uniform1i', 6], uPull: ['uniform1f', pull(town)], uBehind: ['uniform1f', 0], uOnly: ['uniform1f', 0], uDark: ['uniform1f', town.look.night ? 1 : 0] };
  for (const [k, name] of Object.entries({ base: 'uBase', gap: 'uGap', rail: 'uRail', side: 'uSide', land: 'uLand', water: 'uWater', shore: 'uShore', edge: 'uEdgeInk', mesh: 'uMesh', tree: 'uTree', lit: 'uLitInk' })) all[name] = numbers(c[k]); return all;
}

export default {
  id: 'wire', name: 'Wireframe', opening: 1400, alive: false, masks: false, leaves: LEAVES,
  get map() { const night = document.documentElement.classList.contains('night'); return { ...MARK, area: { 'fill-color': night ? '#FFC52E' : '#FFB81C', 'fill-opacity': night ? 0.045 : 0.08 }, 'area-edge': { 'line-width': night ? 2 : 2.4, 'line-color': night ? '#FFC52E' : '#4A3000' } }; },
  ink: {
    night: { '--condo': '#B98D78', '--nightlife': '#5D4A66', '--event': '#FFC52E', '--pill': '#04090CEE', '--pill-ink': '#F4FBFF', '--pill-line': '#3D6373AA', '--name': '#F4FBFF', '--name-halo': '#10191EE6', '--number': '#DDEBF1', '--number-halo': '#020507E6', '--arrow': '#6F8B97', '--haze': '#020507FF', '--land': '#020507' },
    day: { '--nightlife': '#BBA3E8', '--event': '#FFB81C', '--pill': '#FFFFFF', '--pill-ink': '#0B151B', '--pill-line': '#1B2A3340', '--name': '#0B151B', '--name-halo': '#FFFFFFF2', '--number': '#0B151B', '--number-halo': '#E4EAEDE6', '--arrow': '#8A9AA3', '--haze': '#E4EAEDFF', '--land': '#E4EAED' },
  },
  programs: { ground: GROUND, veil: VEIL, wall: WALL, roof: ROOF, edges: EDGES, who: WHO, whoRoof: WHO_ROOF, whoShape: WHO_SHAPE, whoSands: WHO_SANDS, shape: SHAPE, frame: FRAME, sands: SANDS, sandsLine: SANDS_LINE, tree: TREE, ring: RING, bright: BRIGHT, blur: BLUR, glow: GLOW },
  prepare(town, gl) {
    marina.place(town); gl.bindVertexArray(null);
    const buffer = (data, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; }, vao = (each, fill) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fill(); for (const i of each) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); } return v; };
    // The umbrella: six pieces, each with a square below and a triangle on top. For every corner: where, and how far from the rib on its left, the rib on its right and the ring.
    const wire = [], spot = (a, r) => [Math.cos(a) * r, Math.sin(a) * r]; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, b = a + Math.PI / 3, A = [...spot(a, 1), 1, 0, 1, 0], B = [...spot(b, 1), 1, 1, 0, 0], C = [...spot(a, 0.68), 1.6, 0, 1, 1], D = [...spot(b, 0.68), 1.6, 1, 0, 1], T = [0, 0, 1.95, 0, 0, 9]; for (const p of [A, B, C, C, B, D]) wire.push(...p); wire.push(...C.slice(0, 5), 9, ...D.slice(0, 5), 9, ...T); }
    const { data, runs: list } = frames(town), quads = [0, 4, 8].flatMap(k => [k, k + 1, k + 2, k + 2, k + 1, k + 3]);
    mine = { net: buffer(weave(town)), frame: buffer(data), runs: list }; const six = buffer(new Float32Array(wire));
    mine.walls = vao([1, 2, 3, 4], () => { gl.bindBuffer(gl.ARRAY_BUFFER, town.b.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); });
    mine.edges = vao([1, 2, 3, 4], () => buffer(new Uint16Array(quads), gl.ELEMENT_ARRAY_BUFFER));
    mine.roofs = vao([], () => { gl.bindBuffer(gl.ARRAY_BUFFER, town.b.corners); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, 0); gl.bindBuffer(gl.ARRAY_BUFFER, mine.net); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_SHORT, 8, 4); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, town.b.index); });
    mine.frames = vao([1, 2], () => {});
    mine.trees = vao([2, 3], () => { gl.bindBuffer(gl.ARRAY_BUFFER, six); for (const [i, o] of [[0, 0], [1, 12]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, o); } });
    mine.rings = vao([2, 3], () => {}); gl.bindVertexArray(null);
  },
  before(town, gl, now) {
    measure(town); const all = dyes(town); town.onto(town.sheet('whose', now.w / 2, now.h / 2, true));
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('who', all); walls(town, cages); gl.disable(gl.CULL_FACE); town.use('whoRoof', all); roofs(town, cages); town.shapes('whoShape', all); marina.draw(town, 'whoSands', all);
  },
  ground(town) { town.mask(); town.use('ground', dyes(town)); town.full(); },
  draw(town, gl, now) {
    const all = dyes(town), dark = !!now.night, behind = { ...all, uBehind: ['uniform1f', 1], uPull: ['uniform1f', 0] };
    town.bind(6, town.sheet('whose', now.w / 2, now.h / 2, true)); town.bind(5, town.sheet('under', now.w, now.h));
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, now.h >> 1, now.w, now.h); town.use('veil', all); town.full(); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);   // only the upper half can be that far away
    if (!dark) { gl.activeTexture(gl.TEXTURE5); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, now.w, now.h); gl.activeTexture(gl.TEXTURE0); }   // the ground, to shine through
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('wall', all); walls(town, runs); gl.disable(gl.CULL_FACE);
    town.use('roof', all); roofs(town, runs); town.shapes('shape', all); marina.draw(town, 'sands', all);
    // Lines keep the brightest (night) or the darkest (day) of what's there, so nothing adds up where they cross.
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendEquation(dark ? gl.MAX : gl.MIN); gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST); town.use('edges', behind); walls(town, cages, 3); frame(town, behind); marina.lines(town, 'sandsLine', behind);
    gl.enable(gl.DEPTH_TEST); town.use('edges', all); walls(town, close, 3); walls(town, further, 1); frame(town, all); marina.lines(town, 'sandsLine', all);
    if (woods.length) { trees(town, all, true); trees(town, all, false); }
    if (dark) { const own = { ...all, uOnly: ['uniform1f', 1], uNight: ['uniform1f', 0], uLitInk: numbers('#3A2600') }; gl.blendEquation(gl.MIN); town.use('edges', own); walls(town, close, 3); walls(town, further, 1); frame(town, own); } gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); gl.depthMask(true);
    if (dark) glow(town, gl, now, all);
    beams(town, late(town, now), until(town, 3.1));
  },
};
