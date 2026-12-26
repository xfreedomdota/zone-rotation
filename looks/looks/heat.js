// HEAT: the town as the same drone's heat camera sees it. There's no light here, only one number for every surface: 0 is cold, 1 is hot.
// At night warm is light, by day warm is dark: real heat cameras have both.
// How it works: ground, walls, roofs, machines, landmarks and trees only say how warm they are. view() turns that into grey, or into the colour of a place that's open.
// At the end the whole picture goes through LENS once: a bit soft, with a thin ring around hot things, as in a real one.
import { HEIGHT, SOLID, GROUP, EDGE, FORM, FULL, HOOD } from '../base.js?v=9baf62d1';
import * as marina from './marina.js?v=9baf62d1';
import { HEAD, MARKS, PLACE, crowns, facing, grain, put, trees } from './camera.js?v=9baf62d1';

const CAMERA = `
uniform vec4 uFar; uniform float uOpen, uNight;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float box(float x, float a, float b, float w) { return mix(smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)), b - a, smoothstep(.3, .8, w)); }   // 1 from a to b with soft ends. Too small for the screen: its average
// h: how warm. place: the colour of an open place, it only shows where it's warm. d: how far away, the far end is as cold as the sky.
vec3 view(float h, vec4 place, float d) {
  h = clamp(mix(h, 0., smoothstep(uFar.x * 1.4, uFar.z * .96, d)), 0., 1.); bool event = place.a > .8;
  vec3 c = mix(mix(vec3(.969, .969, .961), vec3(.102, .106, .11), h), mix(vec3(.039), vec3(.929, .929, .922), h), uNight);
  vec3 own = event ? place.rgb * mix(.8, 1.05, h) : mix(mix(vec3(.97), place.rgb, min(.15 + 1.35 * h, 1.)) * (1. - .55 * smoothstep(.62, .95, h)), place.rgb * (.28 + .95 * h), uNight);
  c = mix(c, own, event ? 1. : min(max(place.a, 0.) * 1.8, 1.) * smoothstep(mix(.2, .28, uNight), mix(.36, .48, uNight), h));
  return uOpen < 1. ? mix(vec3(.46), c, smoothstep(0., 1., clamp(uOpen * 2.4 - (1. - h) * 1.4, 0., 1.))) : c;   // at the opening the hottest things show first
}\n`;
const GRAIN = 'uniform sampler2DArray uGrain; vec4 grain(vec2 at) { return texture(uGrain, vec3(at, 0.)); }\n';

/* ---------- buildings ---------- */

const WALL = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${EDGE}${PLACE}
out vec3 vMore; out vec2 vTile, vAlong; flat out vec3 vOwn; flat out uint vFront; flat out vec4 vPlace;
const vec2 BAY[6] = vec2[6](vec2(2.7, 3.5), vec2(3.4, 3.1), vec2(3.2, 3.9), vec2(6.5, 5.), vec2(7., 3.4), vec2(9., 9.));   // how wide and high one window's place is, per kind of front
void main() {
  Solid s = solid(aFrom.z); if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), along = b - a; float metres = max(length(along) * .25, .01), down = sunk(s, aFrom.z), foot = press(s.foot) * down, high = press(s.top) * down, z = mix(foot, high, aCorner.y);
  gl_Position = uMatrix * vec4(mix(a, b, aCorner.x), z, 1.); gl_Position.z -= gl_Position.w * high * 2e-6;   // where two walls lie in one plane, the higher house wins
  // Only low walls have no windows.
  vFront = (aFrom.w & 8192u) > 0u && high - foot < 22. ? 5u : front(s); if (vFront == 5u && s.top > 13.) vFront = fract(s.mid.x * .37) < .5 ? 1u : 2u; vec2 bay = BAY[vFront]; vTile = vec2(aCorner.x * max(1., floor(metres / bay.x + .35)), z / bay.y); vAlong = vec2(aCorner.x * metres, metres);
  vMore = vec3(z, high - z, gl_Position.w); vOwn = vec3(fract(sin(dot(s.mid, vec2(.0127, .0311))) * 437.58), dot(normalize(vec2(along.y, -along.x)), vec2(-.92, .39)), dot(along, along)); vPlace = place(s.look);
}`, `${HEAD}${CAMERA}
in vec3 vMore; in vec2 vTile, vAlong; flat in vec3 vOwn; flat in uint vFront; flat in vec4 vPlace; out vec4 color;
void main() {
  vec2 f = fract(vTile), w = max(fwidth(vTile), vec2(.05)), cell = floor(vTile); float z = vMore.x, r = hash(cell + vOwn.x * 97.), small = smoothstep(.3, .8, max(w.x, w.y)); r = mix(r, .5, small);
  // Warmth rises from the street and is gone after three floors. The middle of a wall is warmer than its ends, and the side that had the sun in the afternoon is warmer than the others.
  float rise = exp(-z / 4.5), ends = min(exp(-vAlong.x / 1.8) + exp((vAlong.x - vAlong.y) / 1.8), 1.);
  float h = mix(.37 + .18 * rise, .4 + .3 * rise, uNight) + .1 * (vOwn.x - .5) + mix(.11, .08, uNight) * vOwn.y - .1 * ends - .07 * exp(-vMore.y / 1.5);
  // Floors are warm bands, glass is cold. Every room a bit different.
  float glass = 0.;
  if (vFront == 0u) glass = box(f.y, .16, .8, w.y) * (box(f.x, .14, .43, w.x) + box(f.x, .57, .86, w.x)); else if (vFront == 1u) glass = box(f.y, .3, .84, w.y) * box(f.x, .16, .84, w.x);
  else if (vFront == 2u) glass = box(f.y, .32, .94, w.y); else if (vFront == 3u) glass = box(f.y, .28, .62, w.y) * step(.45, hash(vec2(cell.y, vOwn.x * 31.)));
  h = mix(h, mix(.17 + .12 * r, .13 + .17 * r, uNight) + .45 * rise, glass);
  if (vFront == 4u) h = mix(h, mix(.42, .56, uNight), box(f.y, .36, .9, w.y));   // between the floors of a car park the engines keep it warm
  if (vFront < 2u) h = mix(h, .92, box(f.x, .86, 1., w.x * .7) * box(f.y, .06, .3, w.y * .7) * step(.8, r) * (1. - small));   // cooling machines outside a window
  float top_ = 1. - smoothstep(.9, 1.3 + fwidth(vMore.y), vMore.y); bool event = vPlace.a > .8; if (event) h = max(h, .72); else if (vPlace.a > .3) h = mix(h, .9, top_);   // an open place has a warm edge along its roof
  color = vec4(view(h, vec4(vPlace.rgb, max(vPlace.a, 0.)), vMore.z), 1.); if (event) color.rgb *= 1. - .75 * top_ - .22 * glass;   // an event has a dark one and dark windows, so it keeps its shape
}`];
const ROOF = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${PLACE}
layout(location=0) in uvec4 aCorner; out vec4 vAt; flat out float vOwn; flat out vec4 vPlace; flat out float vDown;
void main() {
  Solid s = solid(aCorner.z); if (!shown(s)) { gl_Position = vec4(2., 2., 2., 1.); return; } float down = sunk(s, aCorner.z), h = press(s.top + float(aCorner.w & 8191u) * .1) * down; vec2 at = vec2(aCorner.xy);
  gl_Position = uMatrix * vec4(at, h, 1.); vAt = vec4(at, h, gl_Position.w); vOwn = fract(sin(dot(s.mid, vec2(.0127, .0311))) * 437.58); vPlace = place(s.look); vDown = down;
}`, `${HEAD}${HOOD}${CAMERA}${GRAIN}
in vec4 vAt; flat in float vOwn; flat in vec4 vPlace; flat in float vDown; out vec4 color;
void main() {   // cold at night, by day heated by the sun, each its own. Here and there a small hot outlet
  vec2 p = vAt.xy * .25; vec3 n = normalize(cross(dFdx(vec3(p, vAt.z)), dFdy(vec3(p, vAt.z))) + vec3(0., 0., 1e-9)); if (n.z < 0.) n = -n; vec4 g = grain(p / 47. + vOwn);
  float h = mix(.45 + .2 * vOwn, .12 + .07 * vOwn, uNight) + (g.r - .5) * mix(.15, .08, uNight) + dot(n.xy, vec2(-.92, .39)) * mix(.22, .06, uNight), near = max(min(hood(vAt.xy, 1.4), 70.) * vDown - vAt.z, 0.);
  h += .14 * (1. - exp(-near / 9.)) * mix(-.6, 1., uNight);   // at the foot of a tower: warm at night, in its shade by day
  vec2 q = p / 6.5 + vOwn * 9., c = floor(q); float w = max(fwidth(q.x) + fwidth(q.y), .02), r = hash(c); h = mix(h, .9, (1. - smoothstep(.09 - w * .6, .09 + w * .6, length(fract(q) - .3 - .4 * vec2(hash(c + 3.1), hash(c + 7.7))))) * step(.86, r) * step(.985, n.z) * (1. - smoothstep(.12, .3, w)));
  color = vec4(view(h, vec4(vPlace.rgb, max(vPlace.a, 0.)), vAt.w), 1.);
}`];
// Machines on the roofs: a lukewarm box with hot fans, on an open place the whole box is hot. They also carry the colour of a condo.
const BOX = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${PLACE}
layout(location=0) in vec3 aShape; layout(location=1) in vec3 aFace; layout(location=2) in uvec4 aBox; out vec3 vIn; flat out vec2 vOwn; flat out vec4 vPlace; out float vFar;
void main() {
  Solid s = solid(aBox.z); float turn = float(aBox.w >> 10) * .0490874, c = cos(turn), n = sin(turn), down = sunk(s, aBox.z), own = fract(float(aBox.x + aBox.y) * .37); vec2 half_ = vec2(float((aBox.w >> 5) & 31u), float(aBox.w & 31u)) * 2.;
  gl_Position = uMatrix * vec4(vec2(aBox.xy) + mat2(c, n, -n, c) * (aShape.xy * half_), press(s.top) * down + aShape.z * (2.2 + 2.4 * own) * clamp(down * 1.4 - .16, 0., 1.), 1.); vIn = vec3(aShape.xy * half_ * .25, aShape.z); vOwn = vec2(own, aFace.z); vFar = gl_Position.w; vPlace = place(s.look);
}`, `${HEAD}${CAMERA}
in vec3 vIn; flat in vec2 vOwn; flat in vec4 vPlace; in float vFar; out vec4 color;
void main() {
  float on = step(.16, vOwn.x), w = fwidth(vIn.x) + fwidth(vIn.y); vec2 q = abs(fract(vIn.xy / 2.6 + .5) - .5) * 2.6;
  float h = vOwn.y > .5 ? .97 - .2 * smoothstep(.75 - w, 1.05 + w, length(q)) * (1. - smoothstep(.5, 1.4, w)) : .72 + .2 * vIn.z, fan = mix(1. - smoothstep(.62 - w, .85 + w, length(q)), .3, smoothstep(.5, 1.4, w)); if (vPlace.a < .3) h = vOwn.y > .5 ? mix(.42, .9, fan) : .44 + .08 * vIn.z; h = mix(.34, h - .1 * fract(vOwn.x * 7.3), on);
  color = vec4(view(h, vec4(vPlace.rgb, vPlace.a < 0. ? .53 : vPlace.a), vFar), 1.);
}`];
const SHAPE = [`${HEAD}${HEIGHT}${FORM}${PLACE} layout(location=1) in vec4 aFace; layout(location=2) in uint aStuff; uniform uvec4 uLook; out vec4 vAt; out vec3 vFace; flat out uint vStuff; flat out vec4 vPlace;
void main() { vec3 p = form(); vec2 at = uMid.xy + p.xy * 4.; gl_Position = uMatrix * vec4(at, p.z, 1.); vAt = vec4(at, p.z, gl_Position.w); vFace = aFace.xyz; vStuff = aStuff; vPlace = place(uLook); }`, `${HEAD}${CAMERA}${GRAIN}
in vec4 vAt; in vec3 vFace; flat in uint vStuff; flat in vec4 vPlace; uniform vec3 uEye3; out vec4 color;
void main() {   // landmarks: smooth and warm at the foot
  vec3 n = normalize(vFace); if (dot(n, vec3((uEye3.xy - vAt.xy) * .25, uEye3.z - vAt.z)) < 0.) n = -n;
  float h = mix(.3 + .14 * n.z, .36 - .1 * n.z, uNight) + mix(.2, .32, uNight) * exp(-vAt.z / 6.) + .09 * dot(n.xy, vec2(-.92, .39)) + .06 * (grain(vAt.xy / 170.).r - .5); if (vStuff == 2u || vStuff == 6u) h -= .12; if (vStuff == 5u) h = .2; if (vStuff == 4u) h += .2; bool event = vPlace.a > .8; if (event) h = max(h, .72);
  color = vec4(view(h, vec4(vPlace.rgb, max(vPlace.a, 0.)), vAt.w), 1.); if (event) color.rgb *= (vStuff == 2u || vStuff == 6u ? .72 : 1.) * (.86 + .14 * dot(n, vec3(-.6, .25, .76)));
}`];
const SANDS = [`${HEAD}${HEIGHT}${marina.SANDS}${PLACE} out vec4 vAt; out vec3 vFace, vSpot; flat out vec4 vPlace; flat out float vTop;
void main() { vec3 p = sands(); vTop = press(203.) * uDown; vec2 at = uMid.xy + p.xy * 4.; gl_Position = uMatrix * vec4(at, p.z, 1.); vAt = vec4(at, p.z, gl_Position.w); vFace = aFace; vSpot = vec3(aSpot.x, aSpot.z < 3.5 ? p.z : aSpot.y, aSpot.z); vPlace = place(uLook); }`, `${HEAD}${CAMERA}${GRAIN}
in vec4 vAt; in vec3 vFace, vSpot; flat in vec4 vPlace; flat in float vTop; uniform vec3 uEye3; out vec4 color;
void main() {   // Marina Bay Sands: warm floors between cold glass, a warm hull, a cool garden and a heated pool on top
  vec3 n = normalize(vFace); if (dot(n, vec3((uEye3.xy - vAt.xy) * .25, uEye3.z - vAt.z)) < 0.) n = -n; float part = floor(vSpot.z + .5), rise = exp(-vAt.z / 5.); vec2 q = vSpot.xy / vec2(4., 4.4), f = fract(q), w = max(fwidth(q), vec2(.05)); vec4 g = grain(vSpot.xy / 60.);
  float h = mix(.4 + .18 * rise, .42 + .28 * rise, uNight) + .1 * dot(n.xy, vec2(-.92, .39));
  if (part < 1.5 || part == 3.) h = mix(h, mix(.2, .2, uNight) + .12 * (hash(floor(q)) - .5) * (1. - smoothstep(.3, .8, max(w.x, w.y))) + .3 * rise, box(f.y, .3, .92, w.y) * (part == 1. ? .8 : 1.));
  if (part == 4.) { h = mix(.34, .46, uNight) + .08 * (g.r - .5) - .06 * n.z; if (vPlace.a > .3) h = mix(h, .9, smoothstep(vTop - 1.6, vTop - 1.1, vAt.z)); } if (part == 5.) h = mix(.5, .2, uNight) + .16 * (g.g - .5); if (part == 6.) h = mix(.12, .66, uNight); if (part == 7.) h = mix(.6, .3, uNight) + .5 * step(.3, n.z) * step(.4, g.b) * .6;
  color = vec4(view(h, vec4(vPlace.rgb, max(vPlace.a, 0.)), vAt.w), 1.);
}`];

/* ---------- trees and the ground ---------- */

const TREE = [`${HEAD}${HEIGHT}
layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec3 uRight, uUp; uniform vec2 uGrow; out vec3 vUv; out float vFar; flat out float vOwn;
void main() {   // flat pictures that always face you
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float far = (uMatrix * vec4(aAt, 0., 1.)).w, r = aLook.x * .05 * uGrow.x * (1. - smoothstep(uGrow.y * .72, uGrow.y, far)) * (mod(aLook.y, 2.) < .5 ? .9 : 1.24); vec4 own = fract(aLook.y * vec4(.173, .37, .71, .113) + aLook.x * .031); r *= .8 + own.y * own.y;
  vec3 p = (uRight * q.x * (own.z > .5 ? 1. : -1.) + uUp * q.y) * r * 1.12; gl_Position = uMatrix * vec4(aAt + p.xy * 4., max(r * (.95 + .35 * own.y) + p.z, .1), 1.); vFar = gl_Position.w; vUv = vec3(q * .5 + .5, floor(own.w * 4.)); vOwn = own.x;
}`, `${HEAD}${CAMERA}
in vec3 vUv; in float vFar; flat in float vOwn; uniform sampler2DArray uLeaves; uniform sampler2D uMask; uniform vec2 uPixel; out vec4 color;
void main() {
  vec4 t = texture(uLeaves, vUv); float a = clamp((t.a - .5) / max(fwidth(t.a), .02) + .5, 0., 1.); vec3 under = texture(uMask, gl_FragCoord.xy * uPixel).rgb; a *= 1. - .9 * smoothstep(.36, .5, min(under.r, under.g) - under.b); if (a < .02) discard;   // the line around an event shows through
  float up = (t.g - .5) * 2.; color = vec4(view(mix(.12 + .06 * vOwn - .05 * up, .29 + .1 * vOwn - .1 * up, uNight) + .15 * (t.b - .55) * mix(-.7, 1., uNight), vec4(0.), vFar), a);   // the top gives its heat to the sky, inside it stays warm
}`];
const GROUND = [FULL, `${HEAD}${HEIGHT}${HOOD}${CAMERA}${GRAIN}
in vec2 vAt; in vec3 vRay; uniform vec2 uHere; uniform sampler2D uMask, uWood; out vec4 color;
void main() {
  if (vRay.z * uFocus < .02) { color = vec4(view(0., vec4(0.), 0.), 1.); return; }   // the sky is the coldest thing there is
  float far = 1. / vRay.z; vec2 at = uHere + vRay.xy * far, p = at * .25; vec3 m = texture(uMask, vAt).rgb; vec4 slow = grain(p / 190.), mid = grain(p / 43.);
  float blur = log2(max(max(fwidth(at.x), fwidth(at.y)) / 20., 1.)), near = hood(at, max(blur, 1.1)) * low(far), apron = hood(at, max(blur, 2.2)) + 2. * mid.g, lawn = 1. - smoothstep(2.6, 3.6, apron);
  float calm = 1. - smoothstep(.02, .08, fwidth(m.g)), green = max(lawn, smoothstep(.1, .3, m.g)), water = smoothstep(.62, .95, m.g), side = smoothstep(.02, .24, m.r), soft_ = clamp(fwidth(m.r) * .5, .06, .22);
  float road = smoothstep(.4 - soft_, .4 + soft_, m.r), main = smoothstep(.7, .8, m.r), high = main * (1. - smoothstep(.86, .95, m.r));
  float grass = mix(.2, .17, uNight), tar = mix(mix(.7, .52, uNight), mix(.8, .72, uNight), main); tar = mix(tar, .88, high);
  float h = mix(mix(.27, .2, uNight), grass, green) + .07 * (slow.r - .5) + .05 * (mid.r - .5); h = mix(h, mix(.3, .3, uNight), side);
  h = mix(h, mix(.14, .29, uNight), within(at) * smoothstep(.05, .5, textureLod(uWood, at / uTownSize, max(blur - 1., 1.6)).r) * (1. - side) * .8);   // under trees
  h += .1 * (1. - exp(-near / 7.)) * (1. - road);   // walls warm the ground at their foot
  h = mix(h, tar + .05 * (mid.g - .5) + .05 * (slow.g - .5) - .2 * m.b * high, road); h = mix(h, .035 + .02 * (slow.r - .5), water);
  color = vec4(view(h, vec4(0.), far), 1.);
}`];
// The whole picture once more: edges a bit soft, and a thin ring around whatever is warmer than what's next to it. Yellow stays sharp, by day with a dark ring.
const LENS = [FULL, `${HEAD} in vec2 vAt; uniform sampler2D uMask; uniform vec2 uPixel; uniform float uDot, uNight; out vec4 color;
vec3 at(vec2 q) { return texture(uMask, vAt + q * uPixel * uDot).rgb; } float yellow(vec3 c) { return smoothstep(.1, .55, min(c.r, c.g) - c.b); }
void main() {
  vec3 c = at(vec2(0.)), soft = (c + at(vec2(.8, .35)) + at(vec2(-.35, .8)) + at(vec2(-.8, -.35)) + at(vec2(.35, -.8))) * .2, wide = vec3(0.); float ring = 0., own = yellow(c);
  for (int i = 0; i < 8; i++) { float a = float(i) * .7853982 + .2, r = i % 2 == 0 ? 2.1 : 4.4; vec3 s = at(vec2(cos(a), sin(a)) * r); wide += s * .125; if (i % 2 == 0) ring += yellow(s) * .25; }
  float now = dot(soft, vec3(.3, .6, .1)), round_ = dot(wide, vec3(.3, .6, .1)), hot = mix(1. - min(now, round_), max(now, round_), uNight);
  soft = mix(soft + (now - round_) * mix(.55, .85, uNight) * smoothstep(.35, .75, hot), c, own);
  color = vec4(mix(soft, vec3(.29, .19, 0.), (1. - uNight) * smoothstep(0., .5, ring) * (1. - own) * .9), 1.);
}`];

let own = null;   // what prepare() made

export default {
  id: 'heat', name: 'Heat', masks: false, opening: 1200, alive: false, leaves: ['tunnel'],
  map: { ...MARKS, get area() { return { 'fill-opacity': document.documentElement.classList.contains('night') ? 0.012 : 0.05 }; } },
  ink: {
    day: { '--nightlife': '#BBA3E8', '--event': '#FFB81C', '--arrow': '#d9d9d6', '--name': '#141516', '--name-halo': '#fffffff2' },
    night: { '--condo': '#B98D78', '--nightlife': '#5D4A66', '--event': '#FFC52E', '--arrow': '#3b3c3d', '--name': '#f2f2ef', '--name-halo': '#0a0a0af2' },
  },
  programs: { ground: GROUND, wall: WALL, roof: ROOF, box: BOX, shape: SHAPE, sands: SANDS, tree: TREE, lens: LENS },
  prepare(town, gl) { marina.place(town); own = { grain: grain(gl), leaves: crowns(gl) }; },
  before(town, gl, { w }) {
    const { right, up } = facing(town);
    own.extra = { uGrain: ['uniform1i', 11], uLeaves: ['uniform1i', 13], uRight: ['uniform3f', ...right], uUp: ['uniform3f', ...up], uDot: ['uniform1f', w / town.map.getCanvas().clientWidth] };
  },
  hands(gl) { put(gl, 11, own.grain); put(gl, 13, own.leaves); },
  ground(town, gl) { town.mask(); this.hands(gl); town.use('ground', own.extra); town.full(); },
  draw(town, gl) {
    if (town.woods.length) town.mask(); this.hands(gl);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('wall', own.extra); town.walls(town.runs); gl.disable(gl.CULL_FACE);
    town.use('roof', own.extra); town.roofs(town.runs); town.use('box', own.extra); town.boxes(town.runs); town.shapes('shape', own.extra); marina.draw(town, 'sands', own.extra);
    if (town.woods.length) { gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, false); town.use('tree', own.extra); trees(town, town.woods, 4, gl.TRIANGLE_STRIP); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, true); }
    town.mask(); gl.disable(gl.DEPTH_TEST); gl.depthMask(false); town.use('lens', own.extra); town.full(); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
  },
};
