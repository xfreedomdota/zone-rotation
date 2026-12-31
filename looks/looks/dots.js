// DOTS: the laser scan. A scanner car drove through every street. There are no walls and no lines, only points, and the streets it drove on are the densest.
// Every surface works out by itself where its points are: in rows, with the same number per finger's width near and far. Coming closer, new points grow in between the old ones.
//   ground  loose points on the land, close ones on the roads, one row along the shore, from marks the map leaves behind (see MARK in light.js)
//   draw    an empty gap around every building > walls, roofs, landmarks: a quiet tone that hides what's behind, with points on it > trees: clouds of points > rows of points: the big wheel, the edge of an event area > the light over events
import { GLSL, HEIGHT, SOLID, GROUP, EDGE, PAINT, FORM, FULL, COMMON, BEAM } from '../base.js?v=ee58594d';
import * as marina from './marina.js?v=ee58594d';
import { OWN, OUT, MARK, LEAVES, STREETS, numbers, points, pull, late, beams, until } from './light.js?v=ee58594d';
import { frames } from './wire.js?v=ee58594d';

const INK = {   // the colours of the look, night and day. low, high: points near the ground and at the top of a tower. fest: the points on an event, and what's behind them
  night: { empty: '#05090C', wall: '#0B151A', roof: '#101D23', low: '#4F8794', high: '#F4FBFF', land: '#3F626D', road: '#9FB6BF', fast: '#C9D6DB', shore: '#5FB3CF', tree: '#5FA386', fest: '#FFC52E', festBack: '#3A2C06' },
  day: { empty: '#F6F8F8', wall: '#DFE6E8', roof: '#EEF2F3', low: '#5D7C89', high: '#0E1F2A', land: '#A9B8BE', road: '#2C3E49', fast: '#16242D', shore: '#2F7F9F', tree: '#3D7159', fest: '#8A5200', festBack: '#FFC02B' },
};
const END = 3.3;   // how far you can see. 1 is the distance to the middle of the picture

// ---------------- pieces of shader ----------------
// The nearest point of the scan. g: where we are on the surface, in metres, a and b: how that changes from one pixel to the next. gap: between two points, in pixels.
// Points sit in rows on a grid of 6 cm. Of that grid only every second, fourth, eighth row and point is there, so that the gaps on the screen stay the same, and those in between grow and shrink. Every row starts somewhere else, or it would look like a wall of lamps.
const SCAN = `
uniform float uPt;   // how many pixels one point has
float luck(int x, int y) { uint h = uint(x) * 374761393u + uint(y) * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; return float((h ^ (h >> 16)) & 65535u) / 65535.; }   // for every pair of numbers a number of its own, 0 to 1
struct Dot { vec2 to; float part, own; vec2 gap; };   // to: from this pixel to the middle of the point, in pixels. part: how much of it has grown. own: its own number. gap: between points and between rows, in metres
Dot scan(vec2 g, vec2 a, vec2 b, int seed, float gap, float loose) {
  float det = a.x * b.y - b.x * a.y, up = max(length(vec2(a.y, b.y)), 1e-7); vec2 n = gap * vec2(abs(det) / up, up), l = max(log2(max(n * 16., 1e-4)), 0.), k = floor(l), c = exp2(k), grow = exp2(1. - l + k) - 1.;
  float row = floor(g.y * 16. / c.y + .5); int J = int(row) << int(k.y); float x = g.x * 16. + floor(luck(J, seed) * 2048.), most = 1e9; Dot p;
  for (int i = 0; i < 2; i++) {   // the nearest old one and the nearest new one: the one that covers more counts
    float col = floor((x / c.x - float(i)) * .5 + .5) * 2. + float(i); int I = int(col) << int(k.x); vec2 d = vec2(col * c.x + (luck(J + seed, I) - .5) * loose * n.x * 16. - x, row * c.y - g.y * 16.) / 16., to = vec2(b.y * d.x - b.x * d.y, a.x * d.y - a.y * d.x) / det;
    float part = ((int(row) & 1) == 0 ? 1. : grow.y) * (i == 0 ? 1. : grow.x), far = length(to) - sqrt(part) * 2.; if (far < most) { most = far; p = Dot(to, part, luck(I + seed, J), n); }
  }
  return p;
}
float spot(vec2 to, float wide) { float r = wide * .5; return clamp(r + .5 - length(to), 0., 1.) * min(1., r * 1.6); }
// The opening: a ring runs outwards from you, and behind it everything is there. Far away the points get fewer until there's nothing.
uniform vec3 uEmpty, uFront; uniform vec2 uStart; uniform float uRun, uOpen;
vec3 seen(vec3 back, vec3 ink, float on, float own, vec2 at, float q) {
  float ahead = uOpen >= 1. ? 1e4 : uOpen * uRun - distance(at, uStart) * .25, there = smoothstep(0., 40., ahead), left = 1. - smoothstep(.9, ${END - 0.1}, q);
  return mix(mix(uEmpty, back, there * left), mix(uFront, ink, smoothstep(60., 260., ahead)), on * there * clamp((left * 1.12 - own) * 9., 0., 1.));
}`;
// The points on a building. z: how high, under: how far below the roof, gap: how close together, side: how much of the light from one side this wall gets, so that two walls at a corner never have the same tone
const BUILT = `
uniform vec3 uLow, uHigh, uFest, uFestBack; uniform float uNight; flat in vec4 vOwn; flat in ivec2 vSeed; out vec4 color;
vec3 built(vec3 back, vec2 g, vec2 a, vec2 b, float z, float under, float gap, vec2 at, float q, float strong, float side) {
  float small = smoothstep(.45, 1.7, uPt * sqrt(min(dot(a, a), dot(b, b)))), fine = mix(1., .68, small);   // a house that's small on the screen has smaller and quieter points, closer together
  bool lit = vOwn.a > .95, place = vOwn.a > .7; Dot p = scan(g, a, b, vSeed.x, uPt * (place ? gap * .82 : gap) * fine, .62);
  vec3 ink = mix(uLow, uHigh, clamp(z / 48., 0., 1.)); float up = step(90., under); back = mix(back, uLow, side * mix(.3, .2, uNight)); if (lit) { ink = uFest; back = uFestBack * (1. - .16 * side); } else if (place) { ink = vOwn.rgb; back = mix(back, vOwn.rgb, mix(mix(.2, .1, uNight), mix(.12, .16, uNight), up)); } else { back = mix(back, ink, mix(.05, .1 * uNight, up)); if (vOwn.a > .45 && under < p.gap.y * 1.3) ink = vOwn.rgb; }   // homes only have their colour in the top row
  float wide = uPt * (place ? 2.1 : 1.5) * fine * mix(.86, 1.12, p.own) * sqrt(p.part);
  return seen(back, ink, spot(p.to, wide) * (place ? 1. : strong * mix(1., .8, small)) * step(p.gap.y * .3, under), fract(p.own * 7.3), at, q);
}`;

// ---------------- the ground ----------------
const GROUND = [FULL, `${GLSL}${COMMON.replace('uOpen, ', '')}${SCAN}${STREETS}
in vec2 vAt; in vec3 vRay; uniform float uFocus, uFull; uniform vec3 uLand, uRoad, uFast, uShore, uTree, uWide; out vec4 color;
// Points so close that they touch: here the four kinds of points (old and new rows, old and new places) are looked at one by one, or they'd cut each other off.
float ribbon(vec2 g, vec2 a, vec2 b, float gap, float wide) {
  float det = a.x * b.y - b.x * a.y, up = max(length(vec2(a.y, b.y)), 1e-7), most = 0.; vec2 n = gap * vec2(abs(det) / up, up), l = max(log2(max(n * 16., 1e-4)), 0.), k = floor(l), c = exp2(k), grow = exp2(1. - l + k) - 1.;
  for (int i = 0; i < 4; i++) {
    vec2 odd = vec2(i & 1, i >> 1); float row = floor((g.y * 16. / c.y - odd.y) * .5 + .5) * 2. + odd.y; int J = int(row) << int(k.y);
    float x = g.x * 16. + floor(luck(J, 7) * 2048.), col = floor((x / c.x - odd.x) * .5 + .5) * 2. + odd.x; int I = int(col) << int(k.x); vec2 d = vec2(col * c.x + (luck(J, I) - .5) * .3 * n.x * 16. - x, row * c.y - g.y * 16.) / 16.;
    most = max(most, spot(vec2(b.y * d.x - b.x * d.y, a.x * d.y - a.y * d.x) / det, wide * sqrt((odd.x > .5 ? grow.x : 1.) * (odd.y > .5 ? grow.y : 1.)) * mix(.88, 1.1, luck(I, J)))); }
  return most; }
void main() {
  if (vRay.z * uFocus < .02) { color = vec4(uEmpty, 1.); return; }   // above the horizon: nothing
  float far = 1. / vRay.z, q = far / uFull; vec2 here = uHere + vRay.xy * far, at = mat2(.921, -.391, .391, .921) * here * .25, a = dFdx(at), b = dFdy(at); float e = sqrt(max(dot(a, a), dot(b, b)));   // e: how many metres one pixel covers
  vec3 wide = uWide * uFocus / far, ok = sure(e), body; vec4 m, near, by, soft; float deep = 1., inner = 1.;
  // What's here, softly: side street, road, highway. And how deep inside a highway we are, for its two empty lines.
  m = soft = marks(vAt); vec2 r1 = uPixel * max(uPt * 1.5, 1.9 / e), r2 = r1 + uPixel * max(uPt * 1.5, 1.3 / e), r0 = uPixel * uPt * mix(1.5, .5, ok.y);
  for (int i = 0; i < 8; i++) { soft += marks(vAt + AROUND[i] * r0); float x = marks(vAt + AROUND[i] * r1).z, y = marks(vAt + AROUND[i] * r2).z; inner = min(inner, x); deep = min(deep, y); } soft *= .111;
  body = smoothstep(mix(vec3(.05), vec3(.35), ok), mix(vec3(.4), vec3(.65), ok), soft.xyz * vec3(2., 1., 1.)); float line = inner * (1. - deep) * smoothstep(7., 11., wide.z / uPt), road = max(body.y, body.z);
  // The land: the middle of the point decides, so there are no halves.
  Dot p = scan(at, a, b, 3, uPt * 6.6, .5); vec4 t = marks(vAt + p.to * uPixel); float park = t.w > .3 && t.w < .75 ? 1. : 0., land = t.x + t.y + t.z > .15 || t.w > .75 ? 0. : 1.;
  vec3 c = seen(uEmpty, mix(uLand, uTree, park * .6), spot(p.to, uPt * 1.25 * mix(.8, 1.15, p.own) * sqrt(p.part)) * land * (1. - max(road, body.x)), fract(p.own * 7.3), here, q);
  // The shore: every point of a closer grid that lies on it.
  Dot s = scan(at, a, b, 5, uPt * 3., .3); float w = 0.; for (int i = 0; i < 8; i++) w += smoothstep(.7, .9, marks(vAt + (s.to + AROUND[i] * uPt * 1.7) * uPixel).w); w *= .125;
  c = seen(c, uShore, spot(s.to, uPt * 1.7 * sqrt(s.part)) * smoothstep(.1, .3, w) * (1. - smoothstep(.68, .9, w)) * (1. - max(road, body.x)), 0., here, q);
  if (road + body.x > .01) {
    float on = ribbon(at, a, b, uPt * mix(2.2, 2., body.z), uPt * mix(1.3, 1.95, road)), all = max(road, body.x); vec3 ink = mix(uRoad, uFast, body.z);
    c = seen(mix(c, mix(uEmpty, ink, mix(.05, .2, road) * (1. - line)), all), ink, on * max(road, body.x * .7) * (1. - line) * mix(1., .55, smoothstep(.9, 2.4, q)), 0., here, q * .9);
  }
  color = vec4(c, 1.);
}`];
// Two metres of nothing around every building, so its foot stands out from the points on the land. Roads stay.
const GAP = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}
void main() {
  Solid s = solid(aFrom.z); vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), d = b - a; float l = length(d); if (!wall(s) || s.foot > 1. || l < 1.) { ${OUT} } d /= l;
  gl_Position = uMatrix * vec4(mix(a - d * 6., b + d * 6., aCorner.x) + vec2(d.y, -d.x) * 8. * aCorner.y, 0., 1.);
}`, `${GLSL}${STREETS.slice(0, STREETS.indexOf('void around')).replace('const vec2', 'uniform sampler2D uMask; const vec2')} uniform vec3 uEmpty; uniform vec2 uPixel; out vec4 color; void main() { vec4 m = marks(gl_FragCoord.xy * uPixel); if (m.x + m.y + m.z > .1) discard; color = vec4(uEmpty, 1.); }`];

// ---------------- what stands up ----------------
const RISE = `uniform float uFull; float left(vec2 mid) { return (uMatrix * vec4(mid, 0., 1.)).w / uFull; }`;
const WALL = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${PAINT}${OWN}${RISE}
layout(location=3) in uvec4 aLong; layout(location=4) in uvec4 aNext; uniform vec3 uEye3; out vec4 vScan; out vec2 vAt; flat out vec2 vGap; flat out vec4 vOwn; flat out ivec2 vSeed;
void main() {
  Solid s = solid(aFrom.z); if (!wall(s) || left(vec2(s.look.zw)) > ${END}) { ${OUT} }
  float down = sunk(s, aFrom.z), foot = press(s.foot), high = press(s.top), z = mix(foot, high, aCorner.y); vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), d = b - a, eye = uEye3.xy - (a + b) * .5; vAt = mix(a, b, aCorner.x);
  gl_Position = uMatrix * vec4(vAt, z * down, 1.); vScan = vec4(mix(float(aLong.x), float(aNext.x), aCorner.x) / 16., z, high - z, gl_Position.w / uFull);
  vGap = vec2(mix(6.4, 4., clamp(dot(vec2(d.y, -d.x), eye) / max(length(d) * length(eye), 1e-3), 0., 1.)), smoothstep(-.9, .9, dot(vec2(d.y, -d.x), vec2(-.8, -.6)) / max(length(d), 1e-3))); vOwn = own(s.look); vSeed = ivec2(s.look.z ^ (s.look.w << 1), 0);   // walls at a slant have the fewest points
}`, `${GLSL}${SCAN}${BUILT} in vec4 vScan; in vec2 vAt; flat in vec2 vGap; uniform vec3 uWall;
void main() { color = vec4(built(uWall, vScan.xy, dFdx(vScan.xy), dFdy(vScan.xy), vScan.y, vScan.z, vGap.x, vAt, vScan.w, .88, vGap.y), 1.); }`];
const ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${PAINT}${OWN}${RISE}
layout(location=0) in uvec4 aCorner; layout(location=1) in uvec2 aFlat; out vec4 vScan; out vec2 vAt; flat out vec4 vOwn; flat out ivec2 vSeed;
void main() {
  Solid s = solid(aCorner.z); if (!shown(s) || left(vec2(s.look.zw)) > ${END}) { ${OUT} } float z = press(s.top + float(aCorner.w & 8191u) * .1);
  vAt = vec2(aCorner.xy); gl_Position = uMatrix * vec4(vAt, z * sunk(s, aCorner.z), 1.); vScan = vec4(vec2(aFlat) / 16., z, gl_Position.w / uFull); vOwn = own(s.look); if (vOwn.a > .45 && vOwn.a < .6) vOwn.a = 0.; vSeed = ivec2(s.look.z ^ (s.look.w << 1), 0);
}`, `${GLSL}${SCAN}${BUILT} in vec4 vScan; in vec2 vAt; uniform vec3 uRoof; void main() { color = vec4(built(uRoof, vScan.xy, dFdx(vScan.xy), dFdy(vScan.xy), vScan.z, 99., 3.3, vAt, vScan.w, 1., 0.), 1.); }`];
// Landmarks: points in level rings that follow their curves. The big wheel and the spiral bridge are too thin for that, see STRING.
const SHAPE = [`${GLSL}${HEIGHT}${FORM}${PAINT}${OWN}${RISE}
layout(location=1) in vec4 aFace; uniform uvec4 uLook; out vec3 vPlace, vFace; out vec2 vAt; out float vFar; flat out vec4 vOwn; flat out ivec2 vSeed;
void main() { vec3 p = form(); vAt = uMid.xy + p.xy * 4.; gl_Position = uMatrix * vec4(vAt, p.z, 1.); vPlace = p; vFace = aFace.xyz; vFar = gl_Position.w / uFull; vOwn = own(uLook); if (vOwn.a > .7 && vOwn.a < .95) vOwn.a = .36; vSeed = ivec2(uMid.w == 1. ? 1 : 0, 1); }`, `${GLSL}${SCAN}${BUILT}
in vec3 vPlace, vFace; in vec2 vAt; in float vFar; uniform vec3 uRoof;
void main() {
  vec3 n = normalize(vFace), a = dFdx(vPlace), b = dFdy(vPlace); vec2 side = abs(n.xy); bool top = abs(n.z) > .985;   // rows are level, only a flat roof has them across
  vec2 g = top ? vPlace.xy : side.x > side.y ? vPlace.yz : vPlace.xz, ga = top ? a.xy : side.x > side.y ? a.yz : a.xz, gb = top ? b.xy : side.x > side.y ? b.yz : b.xz;
  color = vec4(built(uRoof, g, ga, gb, max(vPlace.z, 26.), 99., vSeed.x == 1 ? 60. : 3.1, vAt, vFar, 1., (1. - abs(n.z)) * smoothstep(-.9, .9, dot(n.xy, vec2(-.8, -.6)))), 1.);
}`];
const SANDS = [`${GLSL}${HEIGHT}${marina.SANDS}${PAINT}${OWN}${RISE} out vec4 vScan; out vec2 vAt; flat out vec2 vGap; flat out vec4 vOwn; flat out ivec2 vSeed;
void main() { vec3 p = sands(); vec2 eye = uEye.xy - p.xy; vGap = vec2(aFace.z > .6 ? 3.3 : mix(6.4, 4.2, clamp(dot(aFace.xy, eye) / max(length(eye), 1e-3), 0., 1.)), (1. - abs(aFace.z)) * smoothstep(-.9, .9, dot(aFace.xy, vec2(-.8, -.6)))); vAt = uMid.xy + p.xy * 4.; gl_Position = uMatrix * vec4(vAt, p.z, 1.); vScan = vec4(aSpot.xy, p.z, gl_Position.w / uFull); vOwn = own(uLook); vSeed = ivec2(11, 0); }`, `${GLSL}${SCAN}${BUILT} in vec4 vScan; in vec2 vAt; flat in vec2 vGap; uniform vec3 uRoof;
void main() { color = vec4(built(uRoof, vScan.xy, dFdx(vScan.xy), dFdy(vScan.xy), vScan.z, 99., vGap.x, vAt, vScan.w, 1., vGap.y), 1.); }`];
// Trees: loose clouds you can look through. The bigger the tree is on the screen, the more points it has.
const ROUND = `uniform vec3 uTree, uFest; uniform float uNight; flat in vec2 vSize; flat in vec4 vTint; out vec4 color;
void main() { float a = clamp(vSize.x * .5 + .5 - length((gl_PointCoord - .5) * vSize.y), 0., 1.) * vTint.a; color = vec4(mix(mix(vec3(1.), vTint.rgb, a), vTint.rgb * a, uNight), 1.); }`;
const TREE = [`${GLSL}${HEIGHT}${SCAN}${RISE}
layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uGrow; uniform vec3 uTree; uniform float uMetre; flat out vec2 vSize; flat out vec4 vTint;
void main() {
  float far = (uMatrix * vec4(aAt, 0., 1.)).w, q = far / uFull, r = aLook.x * .05 * uGrow.x, big = r * uMetre / far / uPt; int i = gl_VertexID, me = int(aAt.x) * 7 + int(aAt.y) * 131;   // big: how many points wide half the tree is
  float part = clamp(big * big * .16 + 1.5 - float(i), 0., 1.), own = luck(i, me), ahead = uOpen >= 1. ? 1e4 : uOpen * uRun - distance(aAt, uStart) * .25; part *= smoothstep(0., 40., ahead) * clamp(((1. - smoothstep(1.1, ${END - 0.6}, q)) * 1.12 - fract(own * 7.3)) * 9., 0., 1.); if (part <= 0. || r < .3) { ${OUT} }
  float turn = own * 1.6 + float(i) * 2.4, h = fract(float(i) * .618 + own * .3) * 1.7 - .7, out_ = sqrt(max(0., 1. - h * h)) * mix(.72, 1.05, luck(me, i));
  gl_Position = uMatrix * vec4(aAt + vec2(cos(turn), sin(turn)) * out_ * r * 4., r * (1.15 + .85 * h), 1.); vSize.x = uPt * mix(1.35, 1.75, own) * sqrt(part); vSize.y = gl_PointSize = vSize.x + 2.; vTint = vec4(uTree, mix(.95, .6, smoothstep(.8, 2.2, q)));
}`, `${GLSL}${ROUND}`];
// A row of points along a line: the frame of the big wheel, and the edge of an event area (thick). From aOne to aTwo, in metres around uMid. w: how far along.
const STRING = [`${GLSL}${HEIGHT}${RISE}
layout(location=1) in vec4 aOne; layout(location=2) in vec4 aTwo; uniform vec4 uMid; uniform vec2 uPixel; uniform float uPull, uThick; out vec3 vLine; out vec2 vAt;
void main() {
  float all = press(uMid.z) / uMid.z; vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); vec3 one = aOne.xyz * all, two = aTwo.xyz * all; vec4 p = uMatrix * vec4(uMid.xy + one.xy * 4., one.z, 1.), q = uMatrix * vec4(uMid.xy + two.xy * 4., two.z, 1.); if (min(p.w, q.w) < 1.) { ${OUT} }
  vec2 d = (q.xy / q.w - p.xy / p.w) / uPixel * .5; float l = length(d); d = l > 1e-3 ? d / l : vec2(1., 0.); vLine = vec3(mix(aOne.w, aTwo.w, c.x), (c.y * 2. - 1.) * (uThick * .5 + 1.), 0.); vAt = uMid.xy + mix(one.xy, two.xy, c.x) * 4.;
  gl_Position = c.x < .5 ? p : q; vLine.z = gl_Position.w / uFull; gl_Position.xy += vec2(-d.y, d.x) * vLine.y * uPixel * 2. * gl_Position.w; gl_Position.z += uPull;
}`, `${GLSL}${SCAN} in vec3 vLine; in vec2 vAt; uniform float uThick, uNight; uniform vec3 uBead; out vec4 color;
void main() {
  float w = max(length(vec2(dFdx(vLine.x), dFdy(vLine.x))), 1e-6), n = uThick * 1.7 * w * 16., l = max(log2(max(n, 1e-4)), 0.), k = floor(l), c = exp2(k), grow = exp2(1. - l + k) - 1., a = 0.;
  for (int i = 0; i < 2; i++) { float at = (floor((vLine.x * 16. / c - float(i)) * .5 + .5) * 2. + float(i)) * c; a = max(a, spot(vec2((at / 16. - vLine.x) / w, vLine.y), uThick * (i == 0 ? 1. : sqrt(grow)))); }
  float ahead = uOpen >= 1. ? 1e4 : uOpen * uRun - distance(vAt, uStart) * .25; a *= smoothstep(0., 40., ahead) * (1. - smoothstep(1.4, ${END - 0.1}, vLine.z)); color = vec4(mix(mix(vec3(1.), uBead, a), uBead * a, uNight), 1.);
}`];
// The light over an event: points too, fewer the higher they are.
const LAMP = [BEAM[0], `${GLSL}${SCAN} in vec2 vAt; uniform vec4 uEvent; uniform float uStrong; out vec4 color;
void main() { vec2 g = vec2(vAt.x * 9., vAt.y * 130.); Dot p = scan(g, dFdx(g), dFdy(g), 5, uPt * 3.2, .9); float some = pow(1. - abs(vAt.x), 1.2) * pow(1. - vAt.y, 1.2) * uStrong * 2.2, a = spot(p.to, uPt * 1.7 * sqrt(p.part)) * step(p.own, some); color = vec4(uEvent.rgb * a, a); }`];

// ---------------- things worked out once ----------------
// For every corner: how far along the walls it is, and where it lies on the roof, turned along the longest wall. In 16ths of a metre.
function survey(town) {
  const { corners } = town.data, first = town.firstCorner, n = corners.length / 4, out = new Uint16Array(n * 4), X = i => corners[i * 4], Y = i => corners[i * 4 + 1];
  for (let s = 0; s + 1 < first.length; s++) {
    const from = first[s], to = first[s + 1]; let best = 0, cos = 1, sin = 0, long = 0, x0 = 1e9, y0 = 1e9;
    for (let i = from; i < to; i++) { out[i * 4] = long * 4; if (i + 1 < to) { const dx = X(i + 1) - X(i), dy = Y(i + 1) - Y(i), l = Math.hypot(dx, dy); if (l > best && !(corners[i * 4 + 3] & 49152)) { best = l; cos = dx / l; sin = dy / l; } long += l; } }   // 1 step is 4 sixteenths
    for (let i = from; i < to; i++) { x0 = Math.min(x0, X(i) * cos + Y(i) * sin); y0 = Math.min(y0, Y(i) * cos - X(i) * sin); }
    for (let i = from; i < to; i++) { out[i * 4 + 2] = (X(i) * cos + Y(i) * sin - x0) * 4; out[i * 4 + 3] = (Y(i) * cos - X(i) * sin - y0) * 4; }
  }
  return out;
}
// The pipes of the big wheel and the spiral bridge as single lines: their frame has a line along every edge of a pipe, one is enough.
function pipes(town) {
  const { data, runs } = frames(town), all = [], list = [];
  for (const [f, [from, n]] of runs) if (f.whole === 1 && f.high !== 14.7) {
    const taken = new Set(), begin = all.length / 8, key = (a, b) => [...a, ...b].map(v => Math.round(v / 36)).join();
    for (let i = from; i < from + n; i++) {
      const a = [...data.subarray(i * 8, i * 8 + 3)], b = [...data.subarray(i * 8 + 4, i * 8 + 7)], l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 20; if (l < 2.5 || taken.has(key(a, b)) || taken.has(key(b, a))) continue;
      taken.add(key(a, b)); all.push(...a.map(v => v / 20), 0, ...b.map(v => v / 20), l);
    }
    list.push([f, begin, all.length / 8 - begin]);
  }
  return { data: new Float32Array(all), list };
}

// ---------------- the look ----------------
let mine = {}, runs = [], close = [], woods = [], edges = { data: null, n: 0 };
function measure(town) { const { reach, info } = town; runs = town.visible(info.solidStarts, reach * END); close = town.visible(info.solidStarts, reach * 1.5); woods = town.grow ? town.visible(info.treeStarts, reach * (END - 0.6)) : []; }
function walls(town, list) {
  const { gl } = town, US = gl.UNSIGNED_SHORT; gl.bindVertexArray(mine.walls);
  for (const [a, b] of list) {
    const from = town.firstCorner[a], n = town.firstCorner[b] - from; gl.bindBuffer(gl.ARRAY_BUFFER, town.b.corners); gl.vertexAttribIPointer(1, 4, US, 8, from * 8); gl.vertexAttribIPointer(2, 4, US, 8, from * 8 + 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, mine.survey); gl.vertexAttribIPointer(3, 4, US, 8, from * 8); gl.vertexAttribIPointer(4, 4, US, 8, from * 8 + 8); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
}
function roofs(town, list) { const { gl } = town; gl.bindVertexArray(mine.roofs); for (const [a, b] of list) gl.drawElements(gl.TRIANGLES, town.firstRoof[b] - town.firstRoof[a], gl.UNSIGNED_INT, town.firstRoof[a] * 4); }
function trees(town) {
  const { gl } = town, near = town.visible(town.info.treeStarts, town.reach * 0.9); gl.bindVertexArray(mine.trees);
  for (const [a, b] of woods) {
    const many = near.some(([c, d]) => c < b && d > a) ? 26 : 7; gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeAt); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 0, a * 4); gl.bindBuffer(gl.ARRAY_BUFFER, town.b.treeLook); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 0, a * 2);
    gl.drawArraysInstanced(gl.POINTS, 0, many, b - a);
  }
}
// The edges of the event areas, whenever the map has new ones.
function borders(town, gl) {
  const data = town.map.getSource('areas')?.serialize().data; if (!data?.features || data === edges.data) return; const all = [];
  for (const { geometry: g } of data.features) for (const p of g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]) for (const r of p) { let l = 0; r.forEach((c, i) => { if (!i) return; const a = town.steps(...r[i - 1]), b = town.steps(...c), n = Math.hypot(a[0] - b[0], a[1] - b[1]) / 4; all.push(a[0] / 4, a[1] / 4, 0, l, b[0] / 4, b[1] / 4, 0, l + n); l += n; }); }
  edges = { data, n: all.length / 8 }; gl.bindBuffer(gl.ARRAY_BUFFER, mine.edges); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all), gl.DYNAMIC_DRAW);
}
function strings(town, gl, buffer, from, n) { gl.bindVertexArray(mine.strings); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, from * 32); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, from * 32 + 16); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); }
function dyes(town) {
  const c = INK[town.look.night ? 'night' : 'day'], { gl, m } = town, all = { uFull: ['uniform1f', town.reach], ...points(town), uMetre: ['uniform1f', Math.hypot(m[0], m[4]) * 2 * gl.drawingBufferWidth], uPull: ['uniform1f', pull(town)], uStart: ['uniform2f', ...(town.me[0] ? town.me : town.at)], uRun: ['uniform1f', town.reach / 4 * END * 1.6] };
  for (const [k, name] of Object.entries({ empty: 'uEmpty', wall: 'uWall', roof: 'uRoof', low: 'uLow', high: 'uHigh', land: 'uLand', road: 'uRoad', fast: 'uFast', shore: 'uShore', tree: 'uTree', fest: 'uFest', festBack: 'uFestBack' })) all[name] = numbers(c[k]); all.uFront = all.uHigh; return all;
}

export default {
  id: 'dots', name: 'Laser dots', opening: 1600, alive: false, masks: false, leaves: [...LEAVES, 'area-edge'],
  get map() { const night = document.documentElement.classList.contains('night'); return { ...MARK, area: { 'fill-color': night ? '#FFC52E' : '#FFB81C', 'fill-opacity': night ? 0.03 : 0.07 } }; },
  ink: {
    night: { '--condo': '#B98D78', '--nightlife': '#5D4A66', '--event': '#FFC52E', '--pill': '#0A1216EE', '--pill-ink': '#F4FBFF', '--pill-line': '#4F879499', '--name': '#F4FBFF', '--name-halo': '#05090CF2', '--number': '#E4F0F5', '--number-halo': '#05090CF2', '--arrow': '#7FA0AC', '--haze': '#05090CFF', '--land': '#05090C' },
    day: { '--nightlife': '#BBA3E8', '--event': '#FFB81C', '--pill': '#FFFFFF', '--pill-ink': '#0E1F2A', '--pill-line': '#0E1F2A33', '--name': '#0E1F2A', '--name-halo': '#F6F8F8F7', '--number': '#0E1F2A', '--number-halo': '#F6F8F8F2', '--arrow': '#8FA2AB', '--haze': '#F6F8F8FF', '--land': '#F6F8F8' },
  },
  programs: { ground: GROUND, gap: GAP, wall: WALL, roof: ROOF, shape: SHAPE, sands: SANDS, tree: TREE, string: STRING, beam: LAMP },
  prepare(town, gl) {
    marina.place(town); gl.bindVertexArray(null); const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }, vao = (each, fill) => { const v = gl.createVertexArray(); gl.bindVertexArray(v); fill?.(); for (const i of each) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); } return v; };
    const { data, list } = pipes(town); mine = { survey: buffer(survey(town)), pipe: buffer(data), pipes: list, edges: buffer() }; edges = { data: null, n: 0 };
    mine.walls = vao([1, 2, 3, 4], () => { gl.bindBuffer(gl.ARRAY_BUFFER, town.b.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); });
    mine.roofs = vao([], () => { gl.bindBuffer(gl.ARRAY_BUFFER, town.b.corners); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_SHORT, 8, 0); gl.bindBuffer(gl.ARRAY_BUFFER, mine.survey); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_SHORT, 8, 4); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, town.b.index); });
    mine.trees = vao([2, 3]); mine.strings = vao([1, 2]); gl.bindVertexArray(null);
  },
  before(town) { measure(town); },
  ground(town) { town.mask(); town.use('ground', dyes(town)); town.full(); },
  draw(town, gl, now) {
    const all = dyes(town), dark = !!now.night; borders(town, gl);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); town.use('gap', all); walls(town, close); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('wall', all); walls(town, runs); gl.disable(gl.CULL_FACE); town.use('roof', all); roofs(town, runs); town.shapes('shape', all); marina.draw(town, 'sands', all);
    // Single points keep the brightest (night) or the darkest (day) of what's there.
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendEquation(dark ? gl.MAX : gl.MIN); gl.blendFunc(gl.ONE, gl.ONE);
    if (woods.length) { town.use('tree', all); trees(town); }
    for (const [f, from, n] of mine.pipes) { const [x, y] = f.at, { m } = town, W = m[3] * x + m[7] * y + m[15]; if (W < -700 || W > town.reach * END) continue; town.use('string', { ...all, uMid: ['uniform4f', x, y, f.high, 1], uThick: ['uniform1f', all.uPt[1] * 1.6], uBead: all.uHigh }); strings(town, gl, mine.pipe, from, n); }
    if (edges.n) { town.use('string', { ...all, uMid: ['uniform4f', 0, 0, 1, 1], uThick: ['uniform1f', all.uPt[1] * 2.9], uBead: dark ? all.uFest : all.uFest }); strings(town, gl, mine.edges, 0, edges.n); }
    gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND); gl.depthMask(true);
    beams(town, late(town, now), until(town, END - 0.4), all);
  },
};
