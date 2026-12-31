// REAL: the town as a drone's normal camera sees it. Everything is computed: no photos, no downloads.
// How it works: before each picture the sun looks at the town once (a shadow map), at night the street lamps are drawn into a small light picture.
// Then ground, walls, roofs, machines, landmarks and trees are shaded once, all with the same light, haze and film curve.
import { HEIGHT, SOLID, GROUP, EDGE, FORM, FULL, HOOD, COMMON } from '../base.js?v=ee58594d';
import * as marina from './marina.js?v=ee58594d';
import { HEAD, KIT, MARKS, PLACE, SHADOW, Lamps, Sun, canvas, characters, crowns, dice, facing, grain, hills, layers, pick, put, split, sunView, trees, wallMarks, walls } from './camera.js?v=ee58594d';

/* ---------- light, film and colours ---------- */

const SUN = [3.72, 3.36, 2.94], SKY = [0.5, 0.61, 0.82], TO_SUN = [-0.664, 0.242, 0.707];   // the sun stands in the west-south-west, 45 degrees high. Shade is lit by the sky, so it's bluish
const FALL = [-TO_SUN[0] / TO_SUN[2] * 4, -TO_SUN[1] / TO_SUN[2] * 4];                       // how far a shadow runs per metre of height, in steps of 25 cm
const numbers = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255), v3 = c => `vec3(${c.map(v => v.toFixed(5)).join()})`;
const exposed = s => numbers(s).map(v => { const y = Math.min(0.97, v ** 2.2), a = 2.51 - 2.43 * y, b = 0.03 - 0.59 * y; return (-b + Math.sqrt(b * b + 4 * a * 0.14 * y)) / (2 * a); });   // the film curve backwards
const seen = s => v3(exposed(s).map((v, i) => v / (SUN[i] * TO_SUN[2] + SKY[i])));   // a material that has exactly this colour in the photo when it lies in the sun
const glow = s => v3(exposed(s)), list = (name, all) => `const vec3 ${name}[${all.length}] = vec3[](${all.map(seen).join()});\n`;

const WALLS = ['#d8d4ca', '#cfc3aa', '#c4c4c0', '#aca69b', '#c9ad9b', '#a9705a', '#aebcc4', '#b7c2b0', '#8f6552', '#77797b', '#a39e93', '#dcd9d2', '#8c99a0', '#bfae8e', '#5d6165', '#c7bdb2'];
const ROOFS = ['#b4b0a6', '#a2a19c', '#5f6061', '#8b857b', '#7d8a7b', '#6d8a76', '#96695a', '#cbcac4', '#9c5440', '#87493a', '#ae6b4c', '#57595c', '#8a959d', '#62796b', '#74706a', '#bdb6a6'];

const CAMERA = `
const vec3 SUN = ${v3(SUN)}, SKY = ${v3(SKY)};
uniform vec4 uFar; uniform float uOpen, uNight; uniform vec2 uFrom;
vec3 film(vec3 x) { x *= 1.3; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14); return mix(vec3(.022, .026, .032), vec3(.975, .97, .955), pow(clamp(x, 0., 1.), vec3(1. / 2.2))); }
vec3 mist() { return mix(${glow('#c6d2db')}, ${glow('#222a34')}, uNight); }
float unseen(vec2 at) { if (uOpen >= 1.) return 0.; float r = length(at - uFrom) * .25, edge = uOpen * uOpen * 5200.; return smoothstep(edge * .45 - 60., edge + 20., r) * (1. - smoothstep(.85, 1., uOpen)); }   // at the opening the haze clears from the driver outwards, or from the middle of the picture if the driver isn't in it
// The air between you and it: a little from the middle of the picture on, everything at the far end.
vec3 haze(vec3 c, float d, vec2 at) {
  float k = 1. - (1. - .42 * (1. - exp(-pow(d / (uFocus * 3.1), 2.2)))) * (1. - smoothstep(uFar.x * 1.6, uFar.z * .96, d));
  return mix(c, mist(), max(k, unseen(at)));
}
vec3 tinted(vec3 c, vec4 place) {   // the colour of an open place lies over it like a thin film: material, windows and stains stay
  float a = max(place.a, 0.), l = dot(c, vec3(.3, .6, .1)), grey = min(a * 2., .8); a *= mix(a > .8 ? .8 : .42, .3, uNight);
  return mix(mix(c, vec3(l), grey), pow(place.rgb, vec3(2.2)) * (.075 + 2.25 * min(l, .3)), a);
}\n`;
const GRAIN = 'uniform sampler2DArray uGrain; vec4 grain(vec2 at) { return texture(uGrain, vec3(at, 0.)); }\n';
// The light of the street lamps on this spot of the ground, as a picture of what's on screen.
const STREET = `uniform sampler2D uPools;
float street(vec4 p) { vec2 q = p.xy / p.w * .5 + .5, e = smoothstep(vec2(0.), vec2(.04), q) * smoothstep(vec2(0.), vec2(.04), 1. - q); return p.w > 0. ? texture(uPools, q).r * e.x * e.y : 0.; }\n`;

/* ---------- walls ---------- */

// How they're made, see fronts(). Per kind: how wide and high one window's place is, how deep its deepest part is, and how much its glass mirrors.
const KINDS = [[2.7, 3.5, 0.45, 0.05], [3.3, 2.9, 1.5, 0.05], [3.4, 3, 0.9, 0.06], [3.7, 3.1, 1.6, 0.07], [3, 4, 0.12, 0.2], [3.2, 3.9, 0.4, 0.12], [3.3, 3.7, 0.9, 0.1], [2.8, 3.9, 0.55, 0.14], [7, 5, 0.3, 0.09], [7.6, 3.2, 1.8, 0.03], [6, 4, 0.08, 0.03], [4, 4.6, 1.2, 0.08], [4.4, 3.6, 3, 0.03]];
const SHOP = 11, OPEN = 12;
const WALL = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${EDGE}${KIT}${PLACE}${STREET}
uniform float uRim, uNight; out vec3 vAt, vMore; out vec2 vTile, vAlong; flat out vec2 vOut; flat out uvec4 vKit; flat out vec4 vPlace; flat out vec4 vPart; out float vStreet;
const vec4 KINDS[${KINDS.length}] = vec4[](${KINDS.map(k => `vec4(${k.join()})`).join()});
void main() {
  Solid s = solid(aFrom.z); if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), along = b - a; float x = float(gl_VertexID & 1), row = float(gl_VertexID >> 1), metres = max(length(along) * .25, .01);
  vKit = kit(aFrom.z); vOut = vec2(along.y, -along.x) * .25 / metres;
  float down = sunk(s, aFrom.z), foot = press(s.foot) * down, high = press(s.top) * down, rim = (vKit.w & 1u) > 0u || (aFrom.w & 4096u) > 0u ? 0. : uRim * min(1.1, (high - foot) * .12);   // rows: 0 the foot, 1 the top of a low wall around the roof, 2 its inner edge, 3 the roof
  float z = row < .5 ? foot : row < 2.5 ? high + rim : high; vec2 at = mix(a, b, x) - (row > 1.5 ? vOut * 1.4 : vec2(0.));
  gl_Position = uMatrix * vec4(at, z, 1.); gl_Position.z -= gl_Position.w * high * 2e-6;   // where two walls lie in one plane, the higher house wins, or they'd flicker
  bool blind = (aFrom.w & 8192u) > 0u && high - foot < 22.; uint kind = blind ? 10u : vKit.x & 15u; vec2 bay = KINDS[kind].xy;
  vAt = vec3(at, z); vAlong = vec2(x * metres, metres); vMore = vec3(z, high + rim - z, gl_Position.w); vPart = vec4(row, blind ? 1. : 0., down, (aFrom.w & 2048u) > 0u ? 0. : 1.); vPlace = place(s.look);
  vTile = vec2(x * max(1., floor(metres / bay.x + .35)), z / bay.y);   // whole windows only, none cut at a corner
  vStreet = uNight > 0. ? street(uMatrix * vec4(at + vOut * 22., 0., 1.)) : 0.;
}`, `${HEAD}${HEIGHT}${CAMERA}${SHADOW}${HOOD}${GRAIN}
in vec3 vAt, vMore; in vec2 vTile, vAlong; flat in vec2 vOut; flat in uvec4 vKit; flat in vec4 vPlace; flat in vec4 vPart; in float vStreet;
uniform sampler2DArray uFronts; uniform vec3 uEye3; out vec4 color;
${list('WALLS', WALLS)}const vec4 KINDS[${KINDS.length}] = vec4[](${KINDS.map(k => `vec4(${k.join()})`).join()});
const vec3 GLASS[4] = vec3[](vec3(.75, .95, 1.1), vec3(.8, 1.05, .95), vec3(1.05, .95, .82), vec3(.9, .97, 1.02));
void main() {
  float own = float(vKit.w >> 1) / 127., z = vMore.x, up = vMore.y; uint kind = vPart.y > .5 ? 10u : vKit.x & 15u; vec4 k = KINDS[kind];
  vec3 n = vPart.x > 2.5 ? vec3(-vOut, 0.) : vPart.x > 1.5 ? vec3(0., 0., 1.) : vec3(vOut, 0.); vec2 along = vec2(-vOut.y, vOut.x);
  // Its front, or the shops and columns on street level. Every floor of every eight windows takes another piece of the picture, so nothing repeats.
  vec2 dx = dFdx(vTile) * .125, dy = dFdy(vTile) * .125, w0 = fwidth(vTile), uv = vTile * .125 + floor(vec2(own * 61., fract(own * 13.7) * 8.)) * .125; float start = uv.x, small = max(w0.x, w0.y), away = smoothstep(.5, .9, small);
  float other = fract(sin(dot(vec2(floor(vTile.x * .125), floor(vTile.y)) + own * 53., vec2(12.9898, 78.233))) * 43758.5453); vec2 mixed = vec2(start + floor(other * 2.) * .5, (fract(vTile.y) + floor(fract(other * 97.) * 8.)) * .125);   // far away, where every window is smaller than a dot, the plain picture
  float layer = float(kind), base = kind == 1u || kind == 2u && own > .5 ? 3.6 : 4.6;
  bool low = z < base && kind != 10u && kind != 9u && !(kind == 2u && own < .3) && vMore.x + up > 9.;
  if (low) { layer = kind == 1u || kind == 2u ? ${OPEN}. : ${SHOP}.; uv = mixed = vec2(start, (z / base + floor(own * 8.)) * .125); }
  vec4 t = away < 1. ? textureGrad(uFronts, vec3(mixed, layer), dx, dy) : vec4(0.); if (away > 0.) t = mix(t, textureGrad(uFronts, vec3(uv, layer), dx, dy), away); if (away < .5) uv = mixed; if (vPart.x > 1.5 || up < 1.05) t = vec4(.54, 0., 0., 0.);
  vec3 toSun = vec3(dot(uToSun.xy, along), uToSun.z, dot(n, uToSun)); float deep = low ? 1.6 : k.z, sun = max(toSun.z, 0.);
  if (sun > 0.) {
    vec2 off = toSun.xy / max(toSun.z, .22) * deep * t.b / (k.xy * 8.);   // does a balcony or a window's edge stand between here and the sun?
    sun *= 1. - smoothstep(.1, .45, t.b - textureGrad(uFronts, vec3(uv + off, layer), dx, dy).b);
    if (sun > 0.) sun *= sunny(vAt + vec3(n.xy * 1.6, .1), 1.);
  }
  vec2 w = vec2(vAlong.x + own * 340., z); vec4 g = grain(w / vec2(23., 41.)), streak = grain(vec2(w.x / 9., w.y / 170. + own));
  vec3 c = WALLS[vKit.x >> 4] * (t.r * 2.) * (.93 + .16 * own) * (.86 + .28 * g.r) * mix(1., .7 + .6 * streak.b, .3 * (1. - own));
  float shut = clamp((min(hood(vAt.xy + vOut * 60., 2.8), 60.) * vPart.z - z) / 45., 0., 1.), corner = 1. - exp(-z / 3.2), open = (1. - .5 * shut) * (.55 + .45 * corner) * (1. - .55 * t.b);
  vec4 film_ = vPlace; bool line = film_.a != 0. && vPart.w > .5; film_.a = max(film_.a, 0.); vec3 dye = pow(film_.rgb, vec3(2.2)) * .55; c = tinted(c, film_);
  vec3 ambient = mix(SKY * (n.z > .5 ? 1. : .56) + vec3(.27, .25, .22) * (1. - .7 * shut), vec3(.066, .075, .094), uNight);
  vec3 lamps = vec3(1., .985, .95) * vStreet * 1.5 * exp(-max(z - 5., 0.) / 7.) * uNight * (vPart.x > 1.5 ? .1 : 1.);   // street lamps shine from below, so not on top of a low wall
  vec3 lit = c * (SUN * sun * (1. - uNight) + ambient * open + lamps * (1. - .6 * t.b));
  // Glass mirrors the street and the houses across, seldom the sky, so it's mostly dark.
  vec3 eye = normalize(vec3((uEye3.xy - vAt.xy) * .25, uEye3.z - z)), back = reflect(-eye, n); float facing = max(dot(eye, n), 0.), clear = k.w + (1. - k.w) * pow(1. - facing, 5.);
  vec2 way = back.xy / max(length(back.xy), .01); float over = hood(vAt.xy + way * 80., 1.5) * vPart.z, hit = smoothstep(-4., 5., over - (z + 20. * back.z / max(length(back.xy), .05)));
  float wavy = grain(vec2(w.x / 31. + dot(way, along) * 1.7, w.y / 17. + eye.z * 2.)).r;
  vec3 across = mix(vec3(.07, .078, .07), mix(vec3(.2, .2, .2), vec3(.44, .42, .38), smoothstep(.4, .7, wavy)), hit) * (1. - uNight) + vec3(.012) * uNight;
  vec3 tint = GLASS[vKit.w >> 1 & 3u], pane = tint * (.012 + .05 * t.r) * (1. - .985 * uNight) + across * clear * (.7 + .8 * t.r) * tint;
  pane = mix(pane, dye * (.35 + .35 * (1. - uNight)), film_.a * .6);
  // Rooms at night: some cool, some warm, brighter towards the ceiling. An open place is lit in its own colour: a line of light along the roof and a floodlight every eight metres at its foot, nothing in between.
  float even = smoothstep(.35, .8, small); vec3 lamp = mix(vec3(.8, .94, 1.12), vec3(1.12, .96, .78), mix(step(.55, fract(other * 131. + floor(vTile.x) * .618034)), .45, even)) * t.a * t.a * (low ? 1.25 : .65 + 1.25 * mix(fract(vTile.y), .5, even)) * uNight;
  float spots = mix(pow(.5 + .5 * cos(vAlong.x * .785), 4.), .27, smoothstep(1.5, 4., fwidth(vAlong.x)));
  c = mix(lit, pane, t.g) + lamp + dye * film_.a * uNight * step(vPart.x, 2.5) * (.03 + (line ? 1.1 * exp(-up / 1.3) : 0.) + 1.9 * exp(-z / 4.5) * (.18 + .82 * spots)) * (.3 + 1.35 * t.r) * (1. - .8 * t.g) * (1. - .6 * t.b) * (.75 + .5 * g.r);
  c = haze(c, vMore.z, vAt.xy);
  float tall_ = fwidth(up), band = clamp(2.5 * tall_, .12, .7), rim = !line || vPart.x > 2.5 ? 0. : vPart.x > 1.5 ? smoothstep(.12, .35, .125 * (fwidth(vAt.x) + fwidth(vAt.y))) : 1. - smoothstep(band, band + tall_, up);   // an open place has a clean rim of its own colour around the roof, as thick as the picture needs
  if (vPlace.a < 0.) rim *= mix(.75, .4, uNight);   // condos only whisper
  color = vec4(mix(film(c), film_.rgb, rim * (1. - .8 * smoothstep(uFar.x, uFar.y, vMore.z)) * (1. - unseen(vAt.xy))), 1.);
}`];

/* ---------- roofs ---------- */

const ROOF = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${KIT}${PLACE}
layout(location=0) in uvec4 aCorner; out vec4 vAt; out vec2 vIn; flat out uvec4 vKit; flat out vec4 vPlace; flat out vec3 vMid;
void main() {
  Solid s = solid(aCorner.z); if (!shown(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float down = sunk(s, aCorner.z), h = press(s.top + float(aCorner.w & 8191u) * .1) * down; vec2 at = vec2(aCorner.xy);
  gl_Position = uMatrix * vec4(at, h, 1.); vAt = vec4(at, h, gl_Position.w); vIn = at - s.mid; vKit = kit(aCorner.z); vPlace = place(s.look); vMid = vec3(s.mid, down);
}`, `${HEAD}${HEIGHT}${CAMERA}${SHADOW}${HOOD}${GRAIN}
in vec4 vAt; in vec2 vIn; flat in uvec4 vKit; flat in vec4 vPlace; flat in vec3 vMid; uniform sampler2DArray uRoofs; uniform vec3 uEye3; out vec4 color;
${list('ROOFS', ROOFS)}${list('WALLS', WALLS)}
void main() {
  vec3 p = vec3(vIn * .25, vAt.z), n = normalize(cross(dFdx(p), dFdy(p)) + vec3(0., 0., 1e-9)); if (dot(n, vec3((uEye3.xy - vAt.xy) * .25, uEye3.z - vAt.z)) < 0.) n = -n; bool gable = n.z < .3;
  float own = float(vKit.w >> 1) / 127., turn = float(vKit.z) / 255. * 3.14159265; vec2 e = vec2(cos(turn), sin(turn)); bool slope = n.z < .985; if (slope) e = normalize(vec2(n.y, -n.x));   // tiles run along the slope
  mat2 spin = mat2(e.x, -e.y, e.y, e.x); vec2 q = spin * p.xy, uv = q / 64. + vec2(own * 7.1, own * 3.7); float layer = float(vKit.y & 15u);
  vec4 t = texture(uRoofs, vec3(uv, layer)), g = grain(vAt.xy * .25 / 37.), f = grain(q / 11. + own);
  vec2 way = spin * uToSun.xy / uToSun.z / 64.; float shade = max(smoothstep(.1, .25, texture(uRoofs, vec3(uv + way * .7, layer)).b - t.b - .3), smoothstep(.1, .25, texture(uRoofs, vec3(uv + way * 1.6, layer)).b - t.b - .6));
  float stain = slope ? .3 : .35 + .5 * fract(own * 9.7);
  vec3 c = ROOFS[vKit.y >> 4] * (t.r * 2.) * (.86 + .26 * own) * mix(1., .5 + g.r, stain) * mix(1., .72 + .56 * f.g, .5 * stain);
  c = mix(c, ${seen('#a8abab')} * (t.r * 2.), t.g); c = mix(c, mix(${seen('#4a5f30')}, ${seen('#7c8a48')}, f.g) * (t.r * 2.), t.a);
  if (gable) c = WALLS[vKit.x >> 4] * (.93 + .16 * own) * (.86 + .28 * g.r);
  c = tinted(c, vPlace);
  float shut = clamp((min(hood(vAt.xy, 1.4), 70.) * vMid.z - vAt.z) / 26., 0., 1.), sun = max(dot(n, uToSun), 0.) * (gable ? 1. : 1. - shade * .9);
  if (sun > 0.) sun *= sunny(vAt.xyz + vec3(0., 0., .35) + (gable ? n * vec3(3., 3., 0.) : vec3(0.)), 1.);
  c = mix(c, vec3(.052, .057, .066) * (.6 + .8 * g.r) * t.r * 2., .45 * uNight);   // in the dark a camera sees less difference between pale and dark roofs, and none is black
  vec3 ambient = mix(gable ? SKY * .56 + vec3(.27, .25, .22) : SKY, vec3(.23, .25, .295), uNight) * (1. - .55 * shut);
  c = haze(c * (SUN * sun * (1. - uNight) + ambient), vAt.w, vAt.xy); color = vec4(film(c), 1.);
}`];
// Lift houses, tanks and cooling towers on the roofs.
const BOX = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${KIT}${PLACE}
layout(location=0) in vec3 aShape; layout(location=1) in vec3 aFace; layout(location=2) in uvec4 aBox; out vec4 vAt; out vec3 vIn; flat out vec3 vFace; flat out vec2 vOwn; flat out vec4 vPlace;
void main() {
  Solid s = solid(aBox.z); float turn = float(aBox.w >> 10) * .0490874, c = cos(turn), n = sin(turn), down = sunk(s, aBox.z), own = fract(float(aBox.x + aBox.y) * .37); mat2 spin = mat2(c, n, -n, c);
  vec2 half_ = vec2(float((aBox.w >> 5) & 31u), float(aBox.w & 31u)) * 2.; float tall = (2.2 + 2.4 * own) * clamp(down * 1.4 - .16, 0., 1.), h = press(s.top) * down + aShape.z * tall; vec2 at = vec2(aBox.xy) + spin * (aShape.xy * half_);
  gl_Position = uMatrix * vec4(at, h, 1.); vAt = vec4(at, h, gl_Position.w); vIn = vec3(aShape.xy * half_ * .25, aShape.z * tall); vFace = vec3(spin * aFace.xy, aFace.z); vOwn = vec2(own, float(kit(aBox.z).w >> 1) / 127.); vPlace = place(s.look);
}`, `${HEAD}${HEIGHT}${CAMERA}${SHADOW}
in vec4 vAt; in vec3 vIn; flat in vec3 vFace; flat in vec2 vOwn; flat in vec4 vPlace; out vec4 color;
void main() {
  vec3 c = mix(${seen('#b9b6ae')}, ${seen('#8f9294')}, step(.45, vOwn.x)) * (.8 + .3 * vOwn.y); vec2 q = vIn.xy; float w = max(fwidth(q.x) + fwidth(q.y), .001);
  if (vFace.z > .5) { vec2 r = abs(fract(q / 2.6 + .5) - .5) * 2.6; if (vOwn.x > .45) c *= mix(1., .32, (1. - smoothstep(.95 - w, .95 + w, length(r))) * (1. - smoothstep(.6, 1.6, w))); }   // fans in cooling machines
  else c *= mix(1., .62, step(.45, vOwn.x) * smoothstep(.3, .6, vIn.z) * mix(.5, step(.5, fract(vIn.z * 2.2)), 1. - smoothstep(.12, .4, fwidth(vIn.z) * 2.2)));   // slats
  c = tinted(c, vPlace);
  float sun = max(dot(vFace, uToSun), 0.); if (sun > 0.) sun *= sunny1(vAt.xyz + vFace * vec3(2., 2., .3));
  color = vec4(film(haze(c * (SUN * sun * (1. - uNight) + mix(SKY * (vFace.z > .5 ? 1. : .6) * (.6 + .4 * smoothstep(0., 2., vIn.z)), vec3(.2, .218, .255) * (vFace.z > .5 ? 1. : .55), uNight)), vAt.w, vAt.xy)), 1.);
}`];
// Landmarks with their own shape.
const SHAPE = [`${HEAD}${HEIGHT}${FORM}${PLACE}
layout(location=1) in vec4 aFace; layout(location=2) in uint aStuff; uniform uvec4 uLook; out vec4 vAt; out vec3 vFace; out vec2 vGrid; flat out uint vStuff; flat out vec4 vPlace; flat out float vRods;
void main() { vec3 p = form(); vec2 at = uMid.xy + p.xy * 4.; gl_Position = uMatrix * vec4(at, p.z, 1.); vAt = vec4(at, p.z, gl_Position.w); vFace = aFace.xyz; vGrid = vec2(float(aAt.w), float(aAt.z)) * .05; vStuff = aStuff; vPlace = place(uLook); vRods = uMid.z == 50. && aStuff == 4u ? 1. : 0.; }`, `${HEAD}${HEIGHT}${CAMERA}${SHADOW}${GRAIN}
in vec4 vAt; in vec3 vFace; in vec2 vGrid; flat in uint vStuff; flat in vec4 vPlace; flat in float vRods; uniform vec3 uEye3; out vec4 color;
void main() {
  vec3 n = normalize(vFace), eye = normalize(vec3((uEye3.xy - vAt.xy) * .25, uEye3.z - vAt.z)); if (dot(n, eye) < 0.) n = -n;
  vec2 g = vGrid / vec2(vStuff == 6u ? 5.5 : 3., vStuff == 6u ? 5. : 3.5), w = max(fwidth(g), 1e-4), r = (1. - smoothstep(vec2(.06), vec2(.06) + w * 1.5, abs(fract(g - .5) - .5))) * (1. - smoothstep(.2, .6, w)); float seam = max(r.x, r.y);
  vec3 c = ${seen('#c9c7c0')}; float glass = 0.;
  if (vStuff == 0u) c = ${seen('#b9b4a8')}; else if (vStuff == 2u) { c = ${seen('#4d5a60')}; glass = 1.; } else if (vStuff == 3u) c = ${seen('#6a6b6b')}; else if (vStuff == 5u) c = mix(${seen('#3c5128')}, ${seen('#74824a')}, grain(vec2(vGrid.x, vAt.z) / 13.).b) * (.6 + .8 * grain(vec2(vGrid.x, vAt.z) / 31.).g);
  else if (vStuff == 6u) { c = mix(${seen('#5c6a70')}, ${seen('#d2d2cc')}, seam); glass = 1. - seam; } else if (vStuff == 7u) c = ${seen('#c3c4c1')} * (1. - .22 * r.y);
  float rod = 1.; if (vRods > 0.) { float q = vGrid.x / 1.3, e = fwidth(q); rod = mix(1. - smoothstep(.12, .12 + e * 1.5, abs(fract(q) - .5) * .9), .45, smoothstep(.25, .7, e)); c *= mix(.3, 1.15, rod); }   // the tops of the Supertrees are made of thin steel rods
  c *= .88 + .24 * grain(vAt.xy * .25 / 29. + vAt.z / 47.).r; c = tinted(c, vPlace);
  float sun = max(dot(n, uToSun), 0.), corner = 1. - .4 * exp(-vAt.z / 3.); if (sun > 0.) sun *= sunny(vAt.xyz + n * vec3(6., 6., 1.6), 1.5);
  vec3 sky = mix(vec3(.17, .16, .14), SKY, .5 + .5 * n.z), back = reflect(-eye, n);
  vec3 l = c * (SUN * sun * (1. - uNight) + mix(sky, vec3(.026, .031, .042) + vec3(.2, .205, .21) * exp(-vAt.z / 14.) * (vStuff == 5u ? 3.5 : 1.), uNight) * corner);
  l = mix(l, mix(vec3(.05, .055, .055), mist(), smoothstep(-.05, .5, back.z)) * mix(1., .5, uNight) * (.15 + .5 * pow(1. - max(dot(eye, n), 0.), 3.)) + l * .55, glass * .75);
  if (vStuff == 4u) l += vec3(.9, .95, 1.) * mix(.5, (.02 + .2 * rod) * (.45 + .75 * smoothstep(-.6, .5, n.z)), vRods) * uNight; else if (vStuff != 5u) l += vec3(.9, .95, 1.) * .035 * uNight * (vStuff == 2u || vStuff == 6u ? 2.5 : 1.);
  color = vec4(film(haze(l, vAt.w, vAt.xy)), 1.);
}`];

// Marina Bay Sands: glass with white fins to the city, balconies full of plants to the sea, a ship of pale metal with a garden and a pool on top.
const SANDS = [`${HEAD}${HEIGHT}${marina.SANDS}${PLACE}${STREET} out vec4 vAt; out vec3 vFace, vSpot; flat out vec4 vPlace; flat out float vTop; out float vStreet;
void main() { vec3 p = sands(); vec2 at = uMid.xy + p.xy * 4.; gl_Position = uMatrix * vec4(at, p.z, 1.); vAt = vec4(at, p.z, gl_Position.w); vFace = aFace; vSpot = vec3(aSpot.x, aSpot.z < 3.5 ? p.z : aSpot.y, aSpot.z); vPlace = place(uLook); vTop = press(203.) * uDown; vStreet = street(uMatrix * vec4(at + aFace.xy * 80., 0., 1.)); }`, `${HEAD}${HEIGHT}${CAMERA}${SHADOW}${GRAIN}
in vec4 vAt; in vec3 vFace, vSpot; flat in vec4 vPlace; flat in float vTop; in float vStreet; uniform sampler2DArray uFronts; uniform vec3 uEye3; out vec4 color;
void main() {
  vec3 n = normalize(vFace), eye = normalize(vec3((uEye3.xy - vAt.xy) * .25, uEye3.z - vAt.z)); if (dot(n, eye) < 0.) n = -n; float part = floor(vSpot.z + .5); vec2 m = vSpot.xy; vec4 g = grain(m / 19.);
  vec4 t = texture(uFronts, vec3(m / vec2(24., 28.), 7.)), none = vec4(.5, 0., 0., 0.); vec3 c = ${seen('#d3d2cc')}; float warm = .5;
  if (part == 1.) {   // white floors with plants on their edge, dark balconies between them
    float f = fract(m.y / 4.4), w = fwidth(m.y / 4.4), far = smoothstep(.25, .6, w), slab = mix(smoothstep(-w, w, f) * (1. - smoothstep(.3 - w, .3 + w, f)), .3, far), leaf = mix(smoothstep(.3 - w, .3 + w, f) * (1. - smoothstep(.5 - w, .5 + w, f)), .2, far) * smoothstep(.35, .55, grain(vec2(m.x / 150., floor(m.y / 4.4) * .137)).g);
    float room = fract(sin(dot(floor(m / vec2(4., 4.4)), vec2(12.9, 78.2))) * 4375.5), much = fract(room * 71.7), side = fract(m.x / 4.), shut = .3 + .65 * fract(room * 391.);   // rooms at night, with their curtains half shut
    t = vec4(.5, .55 * (1. - slab - leaf), .75 * (1. - slab), mix(step(.68, room) * (.2 + .75 * much * much) * (.6 + .5 * f) * smoothstep(.04, .1, side) * (1. - smoothstep(shut, shut + .06, side)) * (1. - slab), .14, far)); warm = step(.5, fract(room * 97.));
    c = mix(${seen('#6b6f6f')}, c, slab); c = mix(c, ${seen('#5b7a3c')}, leaf);
  }
  else if (part == 2.) { t = none; c = ${seen('#c3c2bc')} * (.88 + .2 * g.r) * (1. - .3 * smoothstep(3.5, 4., abs(mod(m.x, 12.) - 6.)) * step(1., abs(mod(m.x, 12.) - 6.))); }
  else if (part == 4.) { vec2 q = m / vec2(8., 4.), w = fwidth(q), l = (1. - smoothstep(vec2(.025), vec2(.025) + w * 1.5, abs(fract(q - .5) - .5))) * (1. - smoothstep(.2, .5, w)); t = none; c *= (1. - .28 * max(l.x, l.y)) * (.9 + .2 * g.r); }   // the hull: metal plates
  else if (part == 5.) { float bed = smoothstep(.44, .5, grain(vec2(m.x / 210., m.y / 90.)).g) * smoothstep(17.5, 15., abs(m.y)) * (1. - smoothstep(8., 6., m.y + 12.) * step(100., m.x)); t = none; c = mix(${seen('#a99478')} * (.86 + .28 * grain(vec2(m.x / 7., m.y / 90.)).b), mix(${seen('#3f5a2b')}, ${seen('#6f8142')}, g.g) * (.5 + g.b), bed); }   // wooden floor, palms and bushes
  else if (part > 5.) t = none;
  c *= t.r * 2.; vec4 film_ = vPlace; film_.a = part == 6. ? 0. : max(film_.a, 0.) * (part == 5. ? .35 : 1.); vec3 dye = pow(film_.rgb, vec3(2.2)) * .55; float tone = dot(c, vec3(.3, .6, .1)); c = tinted(c, film_);
  float sun = max(dot(n, uToSun), 0.); if (sun > 0.) sun *= sunny(vAt.xyz + n * vec3(5., 5., 1.4), 1.2) * (1. - .8 * t.b);
  vec3 sky = mix(vec3(.24, .22, .2), SKY, .5 + .5 * n.z), l = c * (SUN * sun * (1. - uNight) + mix(sky, vec3(.06, .066, .08), uNight) * (1. - .5 * t.b) * (1. - .4 * exp(-vAt.z / 4.)) + vec3(1., .985, .95) * vStreet * 1.6 * exp(-max(vAt.z - 5., 0.) / 8.) * uNight);
  vec3 back = reflect(-eye, n); float mirror = .16 + .84 * pow(1. - max(dot(eye, n), 0.), 5.);
  vec3 pane = vec3(.02, .024, .028) * (1. - .8 * uNight) + mix(vec3(.13, .14, .14), ${glow('#a9bccb')}, smoothstep(-.1, .4, back.z)) * mirror * (.7 + .8 * t.r) * (1. - .93 * uNight); l = mix(l, mix(pane, dye * mix(.7, .3, uNight), film_.a * .6), t.g);
  if (part == 6.) l = mix(${seen('#3f8f98')} * (SUN * sun + SKY) + ${glow('#b4c6d4')} * mirror * .5, vec3(.05, .19, .21), uNight);
  l += uNight * (mix(vec3(.8, .94, 1.12), vec3(1.12, .96, .78), warm) * t.a * t.a * 1.3 + dye * film_.a * (part == 4. ? .5 : part == 5. ? .3 : .06 + .5 * exp(-(1. - vAt.z / vTop) * 10.) + 1.3 * exp(-vAt.z / 8.) * (.18 + .82 * pow(.5 + .5 * cos(m.x * .785), 4.))) * (.25 + 3. * tone));
  float rim = part == 4. && vPlace.a > .4 ? smoothstep(vTop - 1.5, vTop - 1., vAt.z) : 0.;
  color = vec4(mix(film(haze(l, vAt.w, vAt.xy)), film_.rgb, rim * (1. - unseen(vAt.xy))), 1.);
}`];

/* ---------- trees ---------- */

// A tree top is one flat picture that always faces you, with its own bumps, so the sun can light it from the right side.
const TREE = [`${HEAD}${HEIGHT}${SHADOW}${STREET}
layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec3 uRight, uUp; uniform vec2 uGrow; uniform float uNight; out vec3 vUv; out vec4 vAt; out vec3 vLit; flat out vec4 vOwn;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float far = (uMatrix * vec4(aAt, 0., 1.)).w, r = aLook.x * .05 * uGrow.x * (1. - smoothstep(uGrow.y * .72, uGrow.y, far)); vec4 own = fract(aLook.y * vec4(.173, .37, .71, .113) + aLook.x * .031);
  r *= (mod(aLook.y, 2.) < .5 ? .9 : 1.24) * (.8 + own.y * own.y); float h = r * (.95 + .35 * own.y); vec3 p = (uRight * q.x * (own.z > .5 ? 1. : -1.) + uUp * q.y) * r * 1.12;
  vAt = vec4(aAt + p.xy * 4., max(h + p.z, .1), 0.); gl_Position = uMatrix * vec4(vAt.xyz, 1.); vAt.w = gl_Position.w; vUv = vec3(q.x * .5 + .5, q.y * .5 + .5, floor(own.w * 4.)); vOwn = own; vOwn.w = own.z > .5 ? 1. : -1.;
  vec3 top = vec3(aAt, h + r * .9); vLit = vec3(sunny(top + vec3(uRight.xy * q.x * r * 2., q.y * r * .25), 2.), uNight > 0. ? street(uMatrix * vec4(aAt + p.xy * 5.5, 0., 1.)) : 0., r > .05 ? 1. : 0.);
}`, `${HEAD}${HEIGHT}${CAMERA}
${GRAIN}in vec3 vUv; in vec4 vAt; in vec3 vLit; flat in vec4 vOwn; uniform sampler2DArray uLeaves; uniform sampler2D uMask; uniform vec2 uPixel; uniform vec3 uRight, uUp, uBack, uToSun; out vec4 color;
void main() {
  vec4 t = texture(uLeaves, vUv); float a = clamp((t.a - .5) / max(fwidth(t.a), .02) + .5, 0., 1.) * vLit.z; vec3 under = texture(uMask, gl_FragCoord.xy * uPixel).rgb; a *= 1. - .9 * smoothstep(.36, .5, min(under.r, under.g) - under.b); if (a < .02) discard;   // the line around an event shows through
  vec2 b = (t.rg - .502) * 2.3; vec3 n = normalize(uRight * b.x * vOwn.w + uUp * b.y + uBack * sqrt(max(1. - dot(b, b), .06)) * .8);
  vec3 c = mix(mix(${seen('#3a5429')}, ${seen('#6f7a3a')}, vOwn.x * vOwn.x), ${seen('#4f6a3c')}, .5 * vOwn.y) * (.3 + 1.05 * t.b) * (.62 + .76 * grain(vUv.xy * .9 + vOwn.xy * 7.).b);
  c = mix(c, dot(c, vec3(.3, .6, .1)) * vec3(.88, 1.06, .96), .6 * uNight);
  float sun = clamp(dot(n, uToSun) * .85 + .15, 0., 1.) * vLit.x, open = (.35 + .65 * clamp(n.z * .6 + .5, 0., 1.)) * (.45 + .75 * t.b);
  c *= SUN * 1.25 * sun * (1. - uNight) + mix(SKY * open, vec3(.36, .56, .49) * open + vec3(.9, 1., .98) * vLit.y * 3.4 * clamp(1. - n.z, .25, 1.), uNight);
  color = vec4(film(haze(c, vAt.w, vAt.xy)), a);
}`];

/* ---------- the ground ---------- */

// The map draws marks instead of colours (see MARKS in camera.js). Red: .25 pavement, .5 lane, .66 small road, .83 highway, 1 main road. Green: sand .2, grass .35, pitch .42, wood .6, water 1. Blue: paint on the road.
const GROUND = [FULL, `${HEAD}${HEIGHT}${CAMERA}${SHADOW}${HOOD}${GRAIN}
in vec2 vAt; in vec3 vRay; uniform vec2 uHere, uPixel; uniform vec3 uEye3; uniform sampler2D uMask, uWood, uPools, uMirror; out vec4 color;
void main() {
  if (vRay.z * uFocus < .02) { float up = clamp(-vRay.z * uFocus + .02, 0., 1.); color = vec4(film(mix(mist(), mix(${glow('#8fb2cf')}, ${glow('#0c1118')}, uNight), smoothstep(0., .7, up))), 1.); return; }   // the sky
  float far = 1. / vRay.z, dot_ = far / uFocus; vec2 at = uHere + vRay.xy * far, p = at * .25; vec3 m = texture(uMask, vAt).rgb;
  vec4 slow = grain(p / 190.), mid = grain(p / 43.), fine = grain(p / 9.);
  float blur = log2(max(max(fwidth(at.x), fwidth(at.y)) / 20., 1.)), down = low(far), near = hood(at, max(blur, 1.1)) * down, wide = hood(at, max(blur, 3.6)) * down;
  // What it's made of.
  float apron = hood(at, max(blur, 2.2)) + 2.2 * mid.g + .7 * fine.g, soft = .12 + fwidth(apron), garden = 1. - smoothstep(3.1 - soft, 3.1 + soft, apron);   // paved around the houses, lawn in the open
  vec3 lawn = mix(${seen('#5a6a37')}, ${seen('#798048')}, smoothstep(.25, .8, slow.r * .6 + mid.g * .4)) * (.86 + .28 * fine.r) * (.8 + .4 * mix(mid.b, fine.b, .55)), c = ${seen('#a39f96')} * (.8 + .2 * slow.r + .22 * mid.g) * (.93 + .14 * fine.b);
  lawn = mix(lawn, ${seen('#9a8b69')} * (.85 + .3 * fine.g), smoothstep(.76, .86, slow.g * .55 + mid.r * .45) * .8);   // worn, dry spots
  c = mix(c, lawn, garden);
  vec2 stray = (mid.rg - .5) * 7. + (fine.gr - .5) * 3.; float leafy = texture(uMask, vAt + dFdx(vAt) * stray.x / max(length(dFdx(at)) * .25, .05) + dFdy(vAt) * stray.y / max(length(dFdy(at)) * .25, .05)).g;   // the edge of a wood wanders a few metres
  float calm = 1. - smoothstep(.02, .08, fwidth(m.g)), green = smoothstep(mix(.08, .27, calm), mix(.2, .33, calm), m.g), sand = smoothstep(.1, .2, min(m.g, leafy)) * (1. - green) * calm * step(max(m.g, leafy), .3), wood = smoothstep(.44, .58, leafy) * (1. - smoothstep(.66, .8, leafy)) * (1. - smoothstep(.02, .2, m.r)), water = smoothstep(.7, .95, m.g);
  c = mix(c, ${seen('#c9b894')} * (.88 + .24 * mid.r), sand); c = mix(c, lawn, green); c = mix(c, ${seen('#343c22')} * (.7 + .6 * mid.r), wood);
  // The map one and a half metres to the left, right, back and front: is this really pavement, or just the soft edge of a road? Where does the water end?
  vec2 ox = dFdx(vAt) * clamp(6. / max(length(dFdx(at)), .01), 1.2, 14.), oy = dFdy(vAt) * clamp(6. / max(length(dFdy(at)), .01), 1.2, 14.), e0 = texture(uMask, vAt + ox).rg, e1 = texture(uMask, vAt - ox).rg, e2 = texture(uMask, vAt + oy).rg, e3 = texture(uMask, vAt - oy).rg;
  vec4 paved = 1. - smoothstep(.04, .1, abs(vec4(e0.r, e1.r, e2.r, e3.r) - .25));
  float soft_ = clamp(fwidth(m.r) * .5, .06, .22), side = smoothstep(.02, .24, m.r) * max(max(max(paved.x, paved.y), max(paved.z, paved.w)), smoothstep(.3, .5, m.r)), road = smoothstep(.4 - soft_, .4 + soft_, m.r), main = smoothstep(.7, .8, m.r), high = main * (1. - smoothstep(.86, .95, m.r));
  c = mix(c, ${seen('#b3b0a7')} * (.8 + .34 * mid.g) * (.92 + .16 * fine.r), side);
  vec3 tar = mix(${seen('#6c6d6d')}, ${seen('#595b5d')}, main); tar = mix(tar, ${seen('#6b6d6e')}, high);
  tar *= 1. + (.16 * (slow.g - .5) + .1 * (mid.r - .5) + .12 * (fine.b - .5) - .07 * smoothstep(.55, .78, mid.a)) * mix(1., .6, uNight);
  vec4 shore = vec4(e0.g, e1.g, e2.g, e3.g);
  float wettest = smoothstep(.7, .95, max(max(shore.x, shore.y), max(shore.z, shore.w))), driest = smoothstep(.7, .95, min(min(shore.x, shore.y), min(shore.z, shore.w))); c = mix(c, ${seen('#bdb8ab')} * (.85 + .3 * fine.r), wettest * (1. - water) * (1. - road));   // a bank of stone, a metre and a half wide
  c = mix(c, tar, road); float paint = m.b * road; c = mix(c, ${seen('#dcdcd6')} * (.8 + .3 * fine.g), paint);
  c = mix(c, dot(c, vec3(.3, .6, .1)) * vec3(.92, 1.03, .98), .6 * uNight);   // lamps take the yellow out of the grass
  // Light: sun and shadows, less sky between houses and under trees, lamps at night.
  float shut = .5 * (1. - exp(-near / 9.)) + .3 * (1. - exp(-wide / 34.)), trees = within(at) * smoothstep(.02, .42, textureLod(uWood, at / uTownSize, max(blur - 1., 1.6)).r) * (1. - road);
  float sun = uToSun.z * sunny(vec3(at, .15), 1.1) * (1. - .7 * trees); vec3 sky = SKY * (1. - shut) * (1. - .6 * trees);
  float lamp = texture(uPools, vAt).r;
  vec3 l = c * mix(SUN * sun + sky, vec3(.075, .083, .098) * (1. - .6 * trees) * mix(vec3(1.), vec3(1.55, 2.2, 1.8), max(garden, green) * (1. - side)) + vec3(1., .985, .95) * (4.3 * lamp + .24 * side + .2 * smoothstep(1.5, 7., near) * (1. - garden) * (.4 + 1.2 * mid.r)), uNight);
  if (water > 0.) {
    vec3 eye = normalize(vec3((uEye3.xy - at) * .25, uEye3.z)); float wind = grain(vec2(p.x * .8 + p.y * .45, p.y * 2.1 - p.x * .9) / 640.).r;   // smooth and rough patches, as the wind makes them
    vec2 swell = grain(mat2(.8, .6, -.6, .8) * p / 113.).rg - .5, ripple = (grain(p / 9.7).gb - .5) * (1. - smoothstep(.1, .45, dot_)), wave = swell * .04 + (grain(mat2(.6, -.8, .8, .6) * p / 37.).gr - .5) * .06 * (1. - smoothstep(.7, 2.4, dot_)) + ripple * .13; wave *= .45 + 1.1 * wind;
    vec3 n = normalize(vec3(wave, 1.)), back = reflect(-eye, n); float mirror = .035 + .965 * pow(1. - max(dot(eye, n), 0.), 5.);
    vec4 houses = texture(uMirror, clamp(vAt + ripple * vec2(.012, .07) + swell * vec2(.002, .012), .002, .998)); houses.rgb *= houses.rgb * 4. * mix(1., .5 + 1.7 * smoothstep(.28, .78, grain(p / 17.).b * .7 + grain(p.yx / 53.).b * .3), uNight);   // the houses upside down
    vec3 above = mix(mix(${glow('#b4c6d4')}, ${glow('#7fa3c0')}, smoothstep(.2, .9, back.z)), ${glow('#151b23')}, uNight);
    vec3 deep = ${seen('#66807a')} * mix(SUN * (.35 + .65 * sun) * .6 + SKY * .5, vec3(.022, .027, .034), uNight) * (.8 + .3 * slow.r) * (1.02 - .16 * wind) * (1. + .5 * (ripple.x + ripple.y));
    l = mix(l, deep + (above * (1. - houses.a) + houses.rgb) * min(mirror * mix(3., 5., uNight), mix(1., .7, uNight)), water);
  }
  l *= 1. - .6 * water * (1. - driest);   // the foot of the bank
  color = vec4(film(haze(l, far, at)), 1.);
}`];

/* ---------- pictures into helpers: shadows and lamps ---------- */

const NOTHING = `${HEAD} void main() {}`, INTO = 'uniform mat4 uSunView; uniform vec3 uToSun;\n';
const CAST_WALL = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${EDGE}${KIT}${INTO} uniform float uRim;
void main() {   // walls on the sunny side only count above the roof: that's the low wall around it
  Solid s = solid(aFrom.z); if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; } vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), along = b - a;
  float down = sunk(s, aFrom.z), foot = press(s.foot) * down, high = press(s.top) * down, rim = (kit(aFrom.z).w & 1u) > 0u || (aFrom.w & 4096u) > 0u ? 0. : uRim * min(1.1, (high - foot) * .12);
  gl_Position = uSunView * vec4(mix(a, b, float(gl_VertexID & 1)), gl_VertexID > 1 ? high + rim : dot(vec2(along.y, -along.x), uToSun.xy) > 0. ? high : foot, 1.);
}`, NOTHING];
const CAST_ROOF = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${INTO} layout(location=0) in uvec4 aCorner;
void main() { Solid s = solid(aCorner.z); gl_Position = !shown(s) ? vec4(2., 2., 2., 1.) : uSunView * vec4(vec2(aCorner.xy), press(s.top + float(aCorner.w & 8191u) * .1) * sunk(s, aCorner.z), 1.); }`, NOTHING];
const CAST_BOX = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${INTO} layout(location=0) in vec3 aShape; layout(location=1) in vec3 aFace; layout(location=2) in uvec4 aBox;
void main() {
  Solid s = solid(aBox.z); float turn = float(aBox.w >> 10) * .0490874, c = cos(turn), n = sin(turn), down = sunk(s, aBox.z);
  gl_Position = uSunView * vec4(vec2(aBox.xy) + mat2(c, n, -n, c) * (aShape.xy * vec2(float((aBox.w >> 5) & 31u), float(aBox.w & 31u)) * 2.), press(s.top) * down + aShape.z * (2.2 + 2.4 * fract(float(aBox.x + aBox.y) * .37)) * clamp(down * 1.4 - .16, 0., 1.) + aFace.x * 0., 1.);
}`, NOTHING];
const CAST_SHAPE = [`${HEAD}${HEIGHT}${FORM}${INTO} void main() { vec3 p = form(); gl_Position = uSunView * vec4(uMid.xy + p.xy * 4., p.z, 1.); }`, NOTHING];
const CAST_SANDS = [`${HEAD}${HEIGHT}${marina.SANDS}${INTO} void main() { vec3 p = sands(); gl_Position = uSunView * vec4(uMid.xy + p.xy * 4., p.z, 1.); }`, NOTHING];
const CAST_TREE = [`${HEAD}${HEIGHT}${INTO} layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uGrow;
void main() {   // a flat leafy disc with nine uneven corners
  float r = aLook.x * .05 * uGrow.x * (1. - smoothstep(uGrow.y * .72, uGrow.y, (uMatrix * vec4(aAt, 0., 1.)).w)) * (mod(aLook.y, 2.) < .5 ? .9 : 1.24), i = float(gl_VertexID), a = (i - 1.) * .785398, own = fract(aLook.y * .37 + aLook.x * .031); r *= .8 + own * own;
  vec2 q = gl_VertexID == 0 ? vec2(0.) : vec2(cos(a), sin(a)) * (.82 + .26 * fract(sin(aLook.y * 12.9 + mod(i - 1., 8.) * 78.2) * 437.5)); gl_Position = uSunView * vec4(aAt + q * r * 4., r * (.95 + .35 * own), 1.);
}`, NOTHING];
// What the water mirrors: walls and lamps upside down, in a small picture that's smeared out downwards, as waves do it.
const MIRROR = [`${HEAD}${HEIGHT}${SOLID}${GROUP}${EDGE}${KIT}${PLACE}
uniform vec3 uToSun; uniform float uNight; flat out vec3 vTone; flat out vec2 vOwn; out float vAlong;
${list('WALLS', WALLS)}void main() {
  Solid s = solid(aFrom.z); if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; } vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), along = b - a; float x = float(gl_VertexID & 1), down = sunk(s, aFrom.z); uvec4 k = kit(aFrom.z);
  gl_Position = uMatrix * vec4(mix(a, b, x), -press(gl_VertexID > 1 ? s.top : s.foot) * down, 1.); vAlong = x * length(along) * .05; vOwn = vec2(float(k.w >> 1) / 127., (k.x & 15u) == 10u ? .1 : (k.x & 15u) == 9u ? .35 : 1.);
  vec4 film_ = place(s.look); float sun = max(dot(vec3(along.y, -along.x, 0.) / max(length(along), .01), uToSun), 0.);
  vTone = mix(WALLS[k.x >> 4] * .62 * (${v3(SUN)} * sun + ${v3(SKY)} * .5), vec3(.03), uNight); vTone = mix(vTone, pow(film_.rgb, vec3(2.2)) * mix(.55, .6, uNight), max(film_.a, 0.));
}`, `${HEAD} flat in vec3 vTone; flat in vec2 vOwn; in float vAlong; uniform float uNight; out vec4 color;
void main() { float r = fract(sin(floor(vAlong) * 12.9 + vOwn.x * 311.) * 4375.5), w = fwidth(vAlong); color = vec4(sqrt(min(vTone + uNight * vec3(.95, .97, 1.) * vOwn.y * mix(.17, r * r * r * .42, 1. - smoothstep(.2, .7, w)), 4.) * .25), 1.); }`];
const MIRROR_LAMP = [`${HEAD}${HEIGHT} layout(location=0) in vec4 aLamp; layout(location=1) in vec2 aMore; uniform vec2 uPixel; out float vStrong;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = uMatrix * vec4(aLamp.xy, -8.6, 1.); float d = gl_Position.w / uFocus; vStrong = aMore.y / max(d, .6); gl_Position.xy += q * uPixel * vec2(3.2, 11.) * gl_Position.w; }`, `${HEAD} in float vStrong; out vec4 color; void main() { color = vec4(vec3(.9, .93, .95) * min(vStrong, 1.), .3); }`];
const SMEAR = [FULL, `${HEAD} in vec2 vAt; uniform sampler2D uMirror; uniform float uNight; out vec4 color;
void main() { vec4 c = vec4(0.); float all = 0.; for (int i = -5; i < 6; i++) { float w = exp(-float(i * i) * .1); c += texture(uMirror, vAt + vec2(0., float(i) * mix(.006, .013, uNight))) * w; all += w; } color = c / all; }`];
const POOL = [`${HEAD}${HEIGHT} layout(location=0) in vec4 aLamp; layout(location=1) in vec2 aMore; out vec2 vAt; out float vStrong;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vAt = q * 26.; vStrong = aMore.y; gl_Position = uMatrix * vec4(aLamp.xy + vec2(aLamp.w, -aLamp.z) * aMore.x * 1.6 + vAt * 4., 0., 1.); }`, `${HEAD} in vec2 vAt; in float vStrong; out vec4 color;
void main() { float r = dot(vAt, vAt) / 81., d = length(vAt) / 26.; color = vec4(vStrong * max(pow(1. + r, -1.5) - .035, 0.) * (1. - smoothstep(.75, 1., d)) * .75); }`];
const HEADLAMP = [`${HEAD}${HEIGHT} layout(location=0) in vec4 aLamp; layout(location=1) in vec2 aMore; uniform vec2 uPixel; out vec3 vAt;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = uMatrix * vec4(aLamp.xy + vec2(aLamp.w, -aLamp.z) * aMore.x * 1.2, 8.6, 1.); float d = gl_Position.w / uFocus; vAt = vec3(q, aMore.y * (1. - smoothstep(1.1, 2.4, d))); gl_Position.xy += q * uPixel * 3.4 / sqrt(max(d, .4)) * gl_Position.w; }`, `${HEAD} in vec3 vAt; out vec4 color; void main() { float a = 1. - smoothstep(.1, 1., length(vAt.xy)); color = vec4(vec3(.95, .98, 1.) * a * a * vAt.z * .8, 0.); }`];

/* ---------- the pictures for walls and roofs ---------- */

// 13 kinds of front, each 8 windows wide and 8 floors high, 64 dots per window. Red: brightness (128 = the wall's own), green: glass, blue: how deep it lies, alpha: light at night.
// At night a quarter is lit, in broken groups and mostly dim.
function fronts(gl) {
  const { data, box, size } = canvas(512, KINDS.length), r = (l, i, j, k) => dice(l * 64 + j * 8 + i, 300 + k), W = 64;
  const lit = (l, i, j, k = 0) => { const group = r(l, i + k * 0.3 >> 1, j, 5), one = r(l, i, j, 6 + k); return group > 0.58 && one > 0.35 ? (one > 0.94 ? 200 : 40 + 88 * r(l, i, j, 7 + k) ** 1.4) : one > 0.96 ? 90 : 0; };
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const at = (l, x, y, w, h, ...v) => box(l, i * W + x, j * W + y, w, h, v), q = (l, k) => r(l, i, j, k);
    // 0 shophouse: pilasters, a cornice, two tall shutters
    at(0, 0, 0, 64, 64, 128, 0, 70, 0); at(0, 0, 0, 7, 64, 150, 0, 10, 0); at(0, 0, 56, 64, 8, 158, 0, 0, 0); at(0, 0, 52, 64, 4, 112, 0, 60, 0);
    for (const x of [13, 36]) { const shut = q(0, x) > 0.45; at(0, x - 2, 8, 21, 42, 148, 0, 40, 0); at(0, x, 10, 17, 38, shut ? 62 + 40 * q(0, x + 1) : 40, shut ? 0 : 235, 170, shut ? 0 : lit(0, i, j, x > 20 ? 1 : 0)); if (shut) for (let y = 12; y < 46; y += 4) at(0, x, y, 17, 1, 48, 0, 190, 0); }
    // 1 flats along an open corridor: a light parapet, a dark gap, doors and windows behind it
    at(1, 0, 0, 64, 64, 150, 0, 0, 0); at(1, 0, 22, 64, 34, 84, 0, 255, 20); at(1, 8, 22, 13, 30, 58 + 50 * q(1, 1), 0, 255, 14); at(1, 28, 30, 27, 20, 40, 220, 255, lit(1, i, j)); at(1, 0, 20, 64, 2, 170, 0, 0, 0); at(1, 0, 56, 64, 8, 138, 0, 0, 0); if (i % 2 === 0) at(1, 0, 0, 5, 64, 142, 0, 0, 0); at(1, 40, 51, 10, 3, 200, 0, 220, q(1, 2) > 0.2 ? 150 : 30);
    // 2 flats with single windows, ledges and cooling machines, every fourth bay a deep service yard
    at(2, 0, 0, 64, 64, 128, 0, 45, 0); at(2, 0, 0, 64, 2, 108, 0, 60, 0);
    if (i % 4 === 3) { at(2, 6, 0, 52, 64, 74, 0, 255, 0); at(2, 14, 24, 16, 22, 40, 230, 255, lit(2, i, j)); at(2, 0, 2, 64, 5, 140, 0, 20, 0); if (q(2, 3) > 0.5) at(2, 34, 10, 18, 16, 105 + 60 * q(2, 4), 0, 150, 0); }
    else { at(2, 9, 18, 46, 33, 150, 0, 20, 0); at(2, 12, 21, 40, 27, 26 + 70 * q(2, 5) ** 3, 255, 110, lit(2, i, j)); at(2, 31, 21, 2, 27, 140, 0, 60, 0); at(2, 8, 51, 48, 3, 166, 0, 0, 0); if (q(2, 6) > 0.55) at(2, 55, 5, 9, 11, 165, 0, 0, 0); if (q(2, 7) > 0.7) at(2, 12, 34, 19, 14, 130, 60, 110, null); }
    // 3 condo: balconies with glass rails next to plain windows
    if (i % 2) { at(3, 0, 0, 64, 64, 134, 0, 60, 0); at(3, 12, 12, 40, 42, 24 + 80 * q(3, 1) ** 3, 255, 110, lit(3, i, j)); at(3, 31, 12, 2, 42, 150, 0, 70, 0); }
    else { at(3, 0, 0, 64, 64, 60, 0, 255, 0); at(3, 6, 6, 52, 50, 30 + 60 * q(3, 2) ** 2, 215, 255, lit(3, i, j)); at(3, 0, 58, 64, 6, 176, 0, 0, 0); at(3, 0, 0, 64, 4, 176, 0, 0, 0); at(3, 0, 4, 64, 17, 120, 120, 10, 0); at(3, 0, 20, 64, 2, 190, 0, 0, 0); at(3, 0, 0, 4, 64, 160, 0, 0, 0); if (q(3, 3) > 0.6) at(3, 10, 6, 10, 26, 70, 0, 200, 0); }
    // 4 office: all glass, thin frames
    for (const x of [0, 32]) at(4, x, 0, 32, 64, 22 + 60 * q(4, x) ** 2, 255, 90, lit(4, i, j, x >> 5)); at(4, 0, 0, 64, 15, 96, 165, 60, 0); at(4, 0, 14, 64, 2, 132, 0, 0, 0); at(4, 0, 0, 3, 64, 126, 0, 0, 0); at(4, 32, 0, 2, 64, 118, 0, 10, 0); if (q(4, 5) > 0.72) at(4, 3, 40, 29, 24, 120, null, null, null);
    // 5 office: bands of windows between light walls
    at(5, 0, 0, 64, 64, 132, 0, 0, 0); for (const x of [0, 21, 42]) at(5, x, 26, 22, 31, 24 + 70 * q(5, x) ** 2, 255, 200, lit(5, i >> 1, j, x >> 4)); for (const x of [0, 21, 42]) at(5, x, 26, 2, 31, 90, 0, 120, 0); if (i % 3 === 0) at(5, 0, 0, 6, 64, 124, 0, 0, 0); at(5, 0, 24, 64, 2, 152, 0, 0, 0);
    // 6 a deep grid of concrete with the glass far inside
    at(6, 0, 0, 64, 64, 146, 0, 0, 0); at(6, 10, 9, 44, 46, 26 + 60 * q(6, 1) ** 2, 250, 240, lit(6, i, j)); at(6, 31, 9, 2, 46, 96, 0, 230, 0); at(6, 10, 9, 44, 9, 92, 40, 235, 0);
    // 7 upright fins
    at(7, 0, 0, 64, 64, 26 + 50 * q(7, 1) ** 2, 240, 190, lit(7, i >> 1, j)); at(7, 0, 0, 64, 12, 88, 60, 170, 0); for (const x of [0, 16, 32, 48]) at(7, x, 0, 5, 64, 160, 0, 0, 0);
    // 8 a mall: large panels, a few strips of glass
    at(8, 0, 0, 64, 64, 118 + 20 * r(8, i >> 1, j, 1), 0, 20, 0); at(8, 0, 0, 64, 2, 92, 0, 60, 0); if (i % 2 === 0) at(8, 0, 0, 2, 64, 92, 0, 60, 0); if (r(8, i >> 2, j, 2) > 0.45) at(8, 0, 20, 64, 26, 30 + 40 * q(8, 3), 245, 150, lit(8, i, j) * 1.2); if (r(8, i >> 1, j >> 1, 4) > 0.8) at(8, 4, 8, 56, 48, 165, 0, 0, 0);
    // 9 car park: light parapets, dark gaps
    at(9, 0, 0, 64, 64, 140, 0, 0, 0); at(9, 0, 23, 64, 33, 30, 0, 255, 26); at(9, 0, 23, 6, 33, 118, 0, 90, 0); at(9, 24, 50, 14, 3, 120, 0, 240, 150); if (q(9, 1) > 0.6) at(9, 6, 18, 58, 7, 84, 0, 0, 0);
    // 10 no windows: plaster with joints
    at(10, 0, 0, 64, 64, 126, 0, 0, 0); at(10, 0, 0, 64, 1, 110, 0, 30, 0); if (i % 2 === 0) at(10, 0, 0, 1, 64, 114, 0, 30, 0);
    // 11 shops on street level
    at(11, 0, 0, 64, 64, 120, 0, 40, 0); at(11, 6, 2, 58, 42, 34 + 40 * q(11, 1), 235, 190, q(11, 2) > 0.3 ? 70 + 80 * q(11, 3) : 10); for (let k = 0; k < 4; k++) if (q(11, 20 + k) > 0.3) at(11, 9 + k * 13, 2, 5 + 7 * q(11, 24 + k), 8 + 16 * q(11, 28 + k), null, null, null, 16 + 44 * q(11, 32 + k)); at(11, 6, 36, 58, 8, null, null, null, q(11, 2) > 0.3 ? 90 + 60 * q(11, 3) : 12); at(11, 34, 2, 2, 42, 90, 0, 120, 0); at(11, 6, 44, 58, 10, 90 + 120 * q(11, 4), 0, 60, q(11, 5) > 0.55 ? 150 : 0); at(11, 0, 54, 64, 5, 164, 0, 0, 0);
    // 12 open ground floor on columns
    at(12, 0, 0, 64, 64, 44, 0, 255, 34); at(12, 0, 0, 9, 64, 134, 0, 0, 0); at(12, 0, 54, 64, 10, 134, 0, 0, 0); at(12, 30, 49, 12, 3, 160, 0, 220, 190); if (q(12, 1) > 0.5) at(12, 9, 0, 55, 40, 112, 0, 150, 12);
  }
  const speck = hills(512, 128, 2, 71), wide = hills(512, 8, 4, 72); for (let l = 0; l < KINDS.length; l++) for (let i = 0; i < size * size; i++) { const k = (l * size * size + i) * 4; data[k] = Math.min(255, data[k] * (0.86 + 0.16 * speck[i] + 0.12 * wide[i])); }
  return layers(gl, size, KINDS.length, data);
}
// 8 kinds of roof, each 64 metres wide, 8 dots per metre. Red: brightness, green: metal, blue: how high it is (255 = 2 metres), alpha: plants.
const FLAT = [0, 1, 2, 6], TILES = 3, SHEET = 4, GARDEN = 5, PLANT = 6, DECK = 7;
function roofs(gl) {
  const N = 8, { data, box, size } = canvas(512, N), slow = hills(512, 6, 5, 81), rough = hills(512, 64, 3, 82), r = (l, k) => dice(l * 1000 + k, 700);
  const unit = (l, x, y, w, h, high, tone) => { box(l, x, y, w, h, [tone, 235, high, 0]); if (w > 6 && h > 6) box(l, x + w * 0.25, y + h * 0.25, w * 0.5, h * 0.5, [tone * 0.42, 200, high, 0]); };   // a cooling machine with its fan
  const rows = (l, n, k0) => { for (let g = 0; g < n; g++) { const x = r(l, k0 + g * 5) * 512, y = r(l, k0 + g * 5 + 1) * 512, many = 4 + r(l, k0 + g * 5 + 2) * 9 | 0, two = r(l, k0 + g * 5 + 3) > 0.4 ? 2 : 1, up = r(l, k0 + g * 5 + 4) > 0.5; for (let i = 0; i < many; i++) for (let j = 0; j < two; j++) if (r(l, k0 + 900 + g * 31 + i * 3 + j) > 0.12) unit(l, x + (up ? j * 15 : i * 13), y + (up ? i * 13 : j * 15), 9, 9, 130 + 60 * r(l, k0 + g), 118 + 50 * r(l, k0 + 500 + g * 17 + i)); } };
  const pipes = (l, n, k0) => { for (let i = 0; i < n; i++) { const x = r(l, k0 + i * 4) * 512, y = r(l, k0 + i * 4 + 1) * 512, long = 60 + r(l, k0 + i * 4 + 2) * 200, wide = r(l, k0 + i * 4 + 3) > 0.7 ? 6 : 2; i % 2 ? box(l, x, y, long, wide, [122, 110, 50 + wide * 14, 0]) : box(l, x, y, wide, long, [122, 110, 50 + wide * 14, 0]); } };
  for (let i = 0; i < 512 * 512; i++) {
    const x = i % 512, y = i / 512 | 0, s = slow[i], e = rough[i], set = (l, a, h = 0, p = 0) => { const k = (l * 262144 + i) * 4; data[k] = Math.max(0, Math.min(255, a)); data[k + 2] = h; data[k + 3] = p; };
    set(0, 128 + (s - 0.5) * 90 + (e - 0.5) * 34 - (x % 48 === 0 || y % 40 === 0 ? 20 : 0)); set(1, 128 + (x % 8 === 0 ? -26 : (x >> 3) % 3 * 5) + (s - 0.5) * 70 + (e - 0.5) * 40 - (y % 80 === 0 ? 16 : 0));
    set(2, 126 + (s - 0.5) * 110 + (e - 0.5) * 30 - (x % 64 === 0 || y % 64 === 0 ? 22 : 0)); set(3, 128 + (y % 3 === 0 ? -34 : 10) + (x % 4 === 0 ? -8 : 2) + (s - 0.5) * 70 + (e - 0.5) * 60); set(4, 128 + (x % 4 === 0 ? -26 : 7) + (s - 0.5) * 50 - (y % 96 === 0 ? 24 : 0));
    const path = (x + 14 * Math.sin(y / 40) + 512) % 170 < 13 || (y + 10 * Math.sin(x / 33) + 512) % 230 < 12, bush = !path && s + e * 0.5 > 0.82; set(5, path ? 150 : 104 + 60 * e, bush ? 60 + 160 * (e - 0.2) : 0, path ? 0 : 255);
    set(6, 124 + (s - 0.5) * 80 + (e - 0.5) * 30 - (x % 56 === 0 || y % 56 === 0 ? 20 : 0)); set(7, 132 + ((x >> 3) + (y >> 3)) % 2 * 8 - (x % 8 === 0 || y % 8 === 0 ? 14 : 0) + (s - 0.5) * 40);
  }
  for (let i = 0; i < 26; i++) box([0, 1, 2, 6][i % 4], r(9, i * 5) * 512, r(9, i * 5 + 1) * 512, 24 + r(9, i * 5 + 2) * 90, 20 + r(9, i * 5 + 3) * 60, [96 + 70 * r(9, i * 5 + 4), null, null, null]);   // repaired patches
  rows(0, 5, 20); pipes(0, 7, 300); rows(1, 3, 20); pipes(1, 5, 300); rows(2, 15, 20); pipes(2, 14, 300); rows(6, 8, 20); pipes(6, 12, 300);
  for (let i = 0; i < 9; i++) { const x = r(6, 600 + i * 3) * 512, y = r(6, 601 + i * 3) * 512, n = 2 + r(6, 602 + i * 3) * 4 | 0; box(6, x - 4, y - 4, n * 30 + 6, 36, [112, 120, 60, 0]); for (let j = 0; j < n; j++) unit(6, x + j * 30, y, 26, 28, 250, 150); }   // cooling towers
  for (let i = 0; i < 5; i++) { box(5, r(5, i * 4) * 512, r(5, i * 4 + 1) * 512, 60, 34, [150, 60, 0, 0]); box(7, r(7, i * 4) * 512, r(7, i * 4 + 1) * 512, 26 + 40 * r(7, i * 4 + 2), 30, [118, 40, 120, 0]); box(7, r(7, i * 4 + 60) * 512, r(7, i * 4 + 61) * 512, 60, 16, [110, 0, 60, 255]); }
  return layers(gl, 512, N, data);
}
// Which walls and roof a building gets: by its kind of front and size, then by chance, so neighbours differ.
function choose({ front, top, m2, kind, ridge, row }, r) {
  const a = r(1), b = r(2), c = r(3), d = r(4); let f, wall, roof, dye;
  if (front === 0) { f = row > 0.15 ? 0 : 2; wall = row > 0.15 ? pick([0, 1, 4, 5, 6, 7, 11, 13, 15], a) : pick([0, 1, 11, 11, 2, 15, 3], a); }
  else if (front === 1) { f = kind === 5 ? pick([6, 5, 3, 7], b) : kind === 6 ? pick([3, 3, 2, 6], b) : top > 24 ? pick([1, 2, 2, 3, 1], b) : pick([2, 1, 5, 2], b); wall = pick([0, 1, 11, 2, 15, 4, 11, 3, 6], a); }
  else if (front === 2) { f = pick([4, 4, 5, 6, 7, 4, 5], b); wall = pick([9, 2, 12, 3, 14, 10, 0, 9], a); }
  else if (front === 3) { f = pick([8, 8, 5, 4], b); wall = pick([2, 0, 3, 10, 12, 15], a); }
  else if (front === 4) { f = m2 > 700 ? 9 : 10; wall = pick([2, 10, 0, 3], a); }
  else { f = top > 13 ? pick([2, 5, 1, 7], b) : 10; wall = pick([0, 2, 10, 3, 15], a); }
  if (ridge) { roof = front === 0 || front === 1 ? (c > 0.12 ? TILES : SHEET) : SHEET; dye = roof === TILES ? pick([8, 9, 10, 8, 10, 9, 11, 6, 14], d) : pick([12, 13, 11, 1, 6], d); }
  else {
    roof = front === 4 || front === 3 && c > 0.72 ? pick([SHEET, 0, 1], b) : top > 45 ? pick([PLANT, 2, PLANT, 0], c) : m2 > 900 ? pick([2, PLANT, 0, 1, DECK, GARDEN], c) : pick([0, 1, 0, 2, 1, DECK, 0, GARDEN], c);
    dye = roof === 1 ? pick([2, 3, 14, 2, 11], d) : roof === SHEET ? pick([12, 1, 7, 13], d) : roof === GARDEN || roof === DECK ? pick([0, 15, 3, 6], d) : pick([0, 1, 3, 7, 4, 5, 6, 15, 14, 0, 2], d);
  }
  return [f, wall, roof, dye];
}

/* ---------- the look ---------- */

let own = null;   // what prepare() made

export default {
  id: 'real', name: 'Real', masks: false, opening: 1200, alive: false, leaves: ['tunnel'],
  map: { ...MARKS, get area() { return { 'fill-opacity': document.documentElement.classList.contains('night') ? 0.015 : 0.07 }; },  // the ground of an event: hardly any yellow, over dark ground it turns brown
  },
  ink: {
    day: { '--nightlife': '#BBA3E8', '--event': '#FFB81C', '--arrow': '#dfe0db', '--name': '#26313a', '--name-halo': '#ffffffeb' },
    night: { '--condo': '#B98D78', '--nightlife': '#5D4A66', '--event': '#FFC52E', '--arrow': '#8d9499', '--name': '#dde6ec', '--name-halo': '#0b1015eb' },
  },
  programs: { ground: GROUND, wall: WALL, roof: ROOF, box: BOX, shape: SHAPE, tree: TREE, sands: SANDS, castSands: CAST_SANDS, castWall: CAST_WALL, castRoof: CAST_ROOF, castBox: CAST_BOX, castShape: CAST_SHAPE, castTree: CAST_TREE, pool: POOL, headlamp: HEADLAMP, mirror: MIRROR, mirrorLamp: MIRROR_LAMP, smear: SMEAR },
  prepare(town, gl) { marina.place(town); own = { kit: characters(town, gl, choose), marks: wallMarks(town, gl), fronts: fronts(gl), roofs: roofs(gl), grain: grain(gl), leaves: crowns(gl), sun: new Sun(gl, 2048), lamps: new Lamps(town), night: null }; },
  before(town, gl, { night, w, h, zoom, open }) {
    if (open < (own.open ?? 1)) { const { m, me: [x, y] } = town, row = i => m[i] * x + m[4 + i] * y + m[12 + i], far = row(3); own.from = far > 0 && Math.abs(row(0)) < far && Math.abs(row(1)) < far ? town.me : town.at; } own.open = open;   // where the haze clears from at the opening: chosen once, so nothing jumps
    const { right, up, back } = facing(town), view = sunView(town, FALL), I = 'uniform1i';
    own.extra = { uKit: [I, 5], uShadow: [I, 6], uFronts: [I, 9], uRoofs: [I, 10], uGrain: [I, 11], uPools: [I, 12], uLeaves: [I, 13], uMirror: [I, 14], uSunView: ['uniformMatrix4fv', false, view], uToSun: ['uniform3f', ...TO_SUN], uFrom: ['uniform2f', ...own.from ?? town.me], uShadowDot: ['uniform1f', 0.8 / own.sun.size], uRight: ['uniform3f', ...right], uUp: ['uniform3f', ...up], uBack: ['uniform3f', ...back], uRim: ['uniform1f', zoom > 14.4 ? 1 : 0] };
    own.runs = split(town, town.runs, town.reach * 1.7); town.bind(5, own.kit);
    if (night) {
      own.lamps.look(performance.now()); const light = own.light = town.sheet('light', w / 2, h / 2); town.onto(light);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); town.use('pool', own.extra); own.lamps.draw(); gl.disable(gl.BLEND);
    } else {
      own.light = town.sheet('light', 1, 1); town.tables();
      own.sun.shine(gl, () => {
        town.use('castWall', own.extra); walls(town, town.runs, 4, own.marks); town.use('castRoof', own.extra); town.roofs(town.runs); town.use('castBox', own.extra); town.boxes(own.runs[0]);
        town.shapes('castShape', own.extra); marina.draw(town, 'castSands', own.extra); if (town.woods.length) { town.use('castTree', own.extra); trees(town, town.woods, 10, gl.TRIANGLE_FAN); }
      });
    }
    const wet = town.sheet('mirror', w / 3, h / 8, true); town.onto(wet); town.use('mirror', own.extra); walls(town, own.runs[0]);
    if (night) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); town.use('mirrorLamp', own.extra); own.lamps.draw(); gl.depthMask(true); gl.disable(gl.BLEND); }
    own.wet = town.sheet('smear', w / 3, h / 8); town.onto(own.wet); town.bind(14, wet); town.use('smear', own.extra); town.full();
  },
  hands(town, gl) { town.bind(5, own.kit); town.bind(6, own.sun.t); town.bind(12, own.light); town.bind(14, own.wet); put(gl, 9, own.fronts); put(gl, 10, own.roofs); put(gl, 11, own.grain); put(gl, 13, own.leaves); },   // puts all pictures in their places
  ground(town, gl) { town.mask(); this.hands(town, gl); town.use('ground', own.extra); town.full(); },
  draw(town, gl, { night }) {
    if (town.woods.length) town.mask(); this.hands(town, gl); const [near, rest] = own.runs;
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); town.use('wall', own.extra); walls(town, near, 8, own.marks); walls(town, rest, 4, own.marks); gl.disable(gl.CULL_FACE);
    town.use('roof', own.extra); town.roofs(town.runs); town.use('box', own.extra); town.boxes(town.runs); town.shapes('shape', own.extra); marina.draw(town, 'sands', own.extra);
    if (town.woods.length) { gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, false); town.use('tree', own.extra); trees(town, town.woods, 4, gl.TRIANGLE_STRIP); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, true); }
    if (night) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); town.use('headlamp', own.extra); own.lamps.draw(); gl.depthMask(true); gl.disable(gl.BLEND); }
    town.beam();
  },
};
