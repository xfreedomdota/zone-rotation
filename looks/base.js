// A COPY of ../../town3d.js for the mock-ups, so the app itself doesn't change. New here: the town can wear a look, see "Looks" below and looks/plain.js.
// The 3D town: buildings, their shadows, trees, the haze in the distance and the lights over events.
// MapLibre draws the ground and the roads, then hands the graphics chip over to this file for everything that stands up.
// Positions are in steps of 25 cm from the town's top left corner, heights in metres. Made by tools/build_town.py.
//
// What each part is for:
//   corners  every corner of every outline once, with the number of its building. A wall is two corners in a row, a roof is triangles between corners
//   solids   a small table (kept as a picture on the graphics chip) with each building's middle, foot, top, colour and kind of front
//   hood     "neighbourhood": how tall the town is, as a picture of 5 m squares. Blurred, it says how closed in a spot is, so streets between towers get darker
//   air      far things fade into the haze, all by the same rule. Behind the haze nothing is drawn, so nothing can jump in or out

// How far you can see, as a multiple of how far the camera is from the middle of the picture (but never less than 520 m).
// The haze starts at NEAR, hides most at FAR and everything at END. Trees stop earlier.
export const NEAR = 1.5, FAR = 3.9, END = 4.7, LAST_TREE = 3.4;
// Buildings between you and the spot you look at get lower from TO (of the distance to that spot) to FROM, down to less than half their height.
export const FROM = 0.6, TO = 0.92, LOWEST = 0.45;

export const GLSL = '#version 300 es\nprecision highp float; precision highp int; precision highp usampler2D;\n';
// Shared by everything: towers can be pressed down, and buildings in front get lower the closer they are to you, so they don't fill the picture.
export const HEIGHT = `
uniform mat4 uMatrix; uniform float uTall, uSink, uFocus, uLowest;
float press(float h) { return h < 40. ? h : 40. + (h - 40.) * uTall; }
float low(float far) { return mix(1., mix(uLowest, 1., smoothstep(${FROM}, ${TO}, far / uFocus)), uSink); }`;
export const SOLID = `
uniform usampler2D uSolids;
struct Solid { vec2 mid; float foot, top; uvec4 look; };   // look: kinds, venue + front, and the middle of everything it stands together with
Solid solid(uint id) { ivec2 at = ivec2((id * 2u) & 255u, id >> 7); uvec4 a = texelFetch(uSolids, at, 0); return Solid(vec2(a.xy), float(a.z) * .1, float(a.w) * .1, texelFetch(uSolids, at + ivec2(1, 0), 0)); }
uint front(Solid s) { return (s.look.y >> 8) & 7u; }
bool shown(Solid s) { return s.look.y < 32768u; }   // not shown: a landmark that has its own shape
`;
// What stands on each other gets lower as one. uDuck: buildings that would hide the spot you look at go down further (see makeWay).
export const GROUP = `
uniform sampler2D uDuck;
float sunk(Solid s, uint id) { return min(low((uMatrix * vec4(vec2(s.look.zw), 0., 1.)).w), texelFetch(uDuck, ivec2(id & 255u, id >> 8), 0).r); }
`;
// Two corners in a row are a wall, unless they belong to different buildings, one of them is only in the roof, or nobody can see that wall.
export const EDGE = `layout(location=0) in vec2 aCorner; layout(location=1) in uvec4 aFrom; layout(location=2) in uvec4 aTo;
bool wall(Solid s) { return shown(s) && aFrom.z == aTo.z && ((aFrom.w | aTo.w) & 32768u) == 0u && (aFrom.w & 16384u) == 0u; }`;
export const PAINT = `
uniform sampler2D uKinds; uniform vec4 uEvent; uniform float uLit[24]; uniform vec3 uPlain;
vec4 paint(uvec4 look, vec2 mid) {   // colour, and how strongly it is a type
  float lit = uLit[look.y & 255u];
  if (lit > 0.) return vec4(mix(uPlain, uEvent.rgb, lit), 1.);
  vec4 a = texelFetch(uKinds, ivec2(look.x & 255u, 0), 0), b = texelFetch(uKinds, ivec2(look.x >> 8, 0), 0);   // a place that's closed now has no colour: alpha 0
  if (a.a == 0.) a = b;
  float own = fract(sin(dot(mid, vec2(.0127, .0311))) * 437.58);   // neighbours differ a little
  return vec4(mix(uPlain * (.93 + .07 * own), a.rgb * (.975 + .05 * own), a.a), a.a);
}`;
// Light from the sun's side, less on the other sides: the same rule for walls, roofs and trees.
export const LIGHT = 'uniform vec3 uSun; uniform vec2 uLight; float shine(vec3 face) { return uLight.x + uLight.y * (.5 + .5 * dot(face, uSun)); }';
export const AIR = `
uniform vec4 uHaze, uFar; uniform vec3 uSky;   // uFar: from where, almost all, all
float thick(float d) { return uHaze.a * smoothstep(uFar.x, uFar.y, d) + (1. - uHaze.a) * smoothstep(uFar.y * .8, uFar.z, d); }
vec3 distance_(float d) { return mix(uHaze.rgb, uSky, .22 * smoothstep(uFar.x, uFar.z, d)); }
vec3 air(vec3 c, float d) { return mix(c, distance_(d), thick(d)); }`;
export const HOOD = `
uniform sampler2D uTown; uniform vec2 uTownSize; uniform float uShut;
float within(vec2 at) { vec2 past = max(-at, at - uTownSize); return 1. - smoothstep(0., 120., max(past.x, past.y)); }   // 1 in our town, 0 from 30 metres outside: past its edge a picture only repeats its last dots, as endless stripes
float hood(vec2 at, float blur) { return textureLod(uTown, at / uTownSize, blur).r * 255. * within(at); }`;

export const WALL = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${PAINT}${LIGHT}
out vec4 vColor; out vec2 vWindow, vAt; out vec3 vInfo; flat out vec4 vWall; flat out uint vFront; flat out float vLine;
const vec2 BAY[6] = vec2[6](vec2(2.7, 3.5), vec2(3.4, 3.1), vec2(3.2, 3.9), vec2(6.5, 5.), vec2(7., 3.4), vec2(9., 9.));   // how wide and high one window's place is, per kind of front
void main() {
  Solid s = solid(aFrom.z);
  if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), along = b - a;
  float longM = max(length(along), 1e-3) * .25, down = sunk(s, aFrom.z), foot = press(s.foot) * down, high = press(s.top) * down, z = mix(foot, high, aCorner.y);
  vAt = mix(a, b, aCorner.x);
  gl_Position = uMatrix * vec4(vAt, z, 1.);
  vec2 out_ = vec2(along.y, -along.x) * .25 / longM;
  bool blind = (aFrom.w & 8192u) > 0u;   // shared with the neighbour: no windows, and no light edge
  vFront = blind ? 5u : front(s); vLine = blind ? 0. : 1.;
  vec2 bay = BAY[vFront];
  vColor = paint(s.look, s.mid); vColor.rgb *= shine(vec3(out_, 0.));
  vWindow = vec2(aCorner.x * max(1., floor(longM / bay.x + .35)), z / bay.y);   // whole windows only, none cut at a corner
  vInfo = vec3(z, high - z, gl_Position.w);
  vWall = vec4(out_, fract(dot(s.mid, vec2(.0137, .0071)) + dot(out_, vec2(.31, .17))) * 61., down);
}`, `${GLSL}${AIR}${HOOD}
in vec4 vColor; in vec2 vWindow, vAt; in vec3 vInfo; flat in vec4 vWall; flat in uint vFront; flat in float vLine;
uniform vec4 uGlass, uLamp, uEdge; uniform float uNight;
out vec4 color;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
const vec4 PANE[6] = vec4[6](vec4(.27, .73, .3, .78), vec4(.17, .83, .32, .8), vec4(.07, .93, .24, .86), vec4(.06, .94, .3, .7), vec4(0., 1., .42, .82), vec4(0.));   // the glass inside that place: left, right, bottom, top
const vec2 GLOW[6] = vec2[6](vec2(.3, .6), vec2(.34, .68), vec2(.36, .72), vec2(.3, .5), vec2(.5, .3), vec2(0.));   // how many are lit, how bright on average
void main() {
  vec3 c = vColor.rgb;
  if (vFront < 5u) {
    vec4 p = PANE[vFront]; vec2 glow = GLOW[vFront], w = max(fwidth(vWindow), 1e-4), f = fract(vWindow), id = floor(vWindow);
    float seen = 1. - smoothstep(.2, .55, max(w.x, w.y)), whole = (p.y - p.x) * (p.w - p.z);   // from far away, windows blend into one tone
    float pane = mix(whole, band(f.x, p.x, p.y, w.x * .75) * band(f.y, p.z, p.w, w.y * .75), seen), own = hash(id + vWall.z);
    c = mix(c, uGlass.rgb, uGlass.a * pane * mix(1., .72 + .56 * own, seen));
    if (uNight > 0.) {
      // Offices light up by the floor and in groups, homes one by one. Nobody's lamp is as bright as the next.
      float row = hash(vec2(id.y * 1.7, vWall.z)), group = hash(vec2(floor((id.x + row * 9.) / 4.), id.y * 3.1 + vWall.z));
      float on = vFront == 2u ? step(.34, row) * step(.45, group) * (.45 + .55 * hash(vec2(group * 91., row * 57.))) : step(1. - glow.x, own) * (.3 + .76 * fract(own * 57.3));
      c = mix(c, uLamp.rgb, uLamp.a * uNight * pane * mix(glow.x * glow.y, on, seen) * (1. - .42 * vColor.a));
    }
  }
  float shut = clamp((min(hood(vAt + vWall.xy * 60., 2.8), 60.) * vWall.w - vInfo.x) / 40., 0., 1.);   // the street in front, between tall neighbours
  c *= 1. - uShut * (.6 * shut + .55 * (1. - smoothstep(0., 9., vInfo.x)));
  c = mix(c, uEdge.rgb, vLine * uEdge.a * (1. - smoothstep(0., 1.4, vInfo.y / max(fwidth(vInfo.y), .02))));
  color = vec4(air(c, vInfo.z), 1.);
}`];

export const ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${PAINT}
layout(location=0) in uvec4 aCorner; out vec4 vColor; out vec4 vPlace; flat out float vDown; flat out vec2 vMid;
void main() {
  Solid s = solid(aCorner.z); vDown = sunk(s, aCorner.z);
  if (!shown(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float h = press(s.top + float(aCorner.w & 8191u) * .1) * vDown;
  gl_Position = uMatrix * vec4(vec2(aCorner.xy), h, 1.);
  vColor = paint(s.look, s.mid); vPlace = vec4(vec2(aCorner.xy) - s.mid, h, gl_Position.w); vMid = s.mid;
}`, `${GLSL}${LIGHT}${AIR}${HOOD} in vec4 vColor; in vec4 vPlace; flat in float vDown; flat in vec2 vMid; out vec4 color;
void main() {
  vec3 at = vec3(vPlace.xy * .25, vPlace.z), face = normalize(cross(dFdx(at), dFdy(at)) + vec3(0., 0., 1e-9)); if (face.z < 0.) face = -face;
  float shut = clamp((min(hood(vMid + vPlace.xy, 1.4), 70.) * vDown - vPlace.z) / 26., 0., 1.);   // at the foot of a tower that stands on this roof, or next to it
  color = vec4(air(vColor.rgb * shine(face) * (1. - uShut * shut), vPlace.w), 1.);
}`];

// Small housings on flat roofs: lifts and water tanks.
export const BOX = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${PAINT}${LIGHT}
layout(location=0) in vec3 aShape; layout(location=1) in vec3 aFace; layout(location=2) in uvec4 aBox;   // aBox: where, on which building, and its size
out vec3 vColor; out float vFar;
void main() {
  Solid s = solid(aBox.z); float turn = float(aBox.w >> 10) * .0490874, c = cos(turn), n = sin(turn), down = sunk(s, aBox.z); mat2 spin = mat2(c, n, -n, c);
  vec2 half_ = vec2(float((aBox.w >> 5) & 31u), float(aBox.w & 31u)) * 2.;
  float h = press(s.top) * down + aShape.z * (2.4 + 2.2 * fract(float(aBox.x + aBox.y) * .37)) * clamp(down * 1.4 - .16, 0., 1.);
  gl_Position = uMatrix * vec4(vec2(aBox.xy) + spin * (aShape.xy * half_), h, 1.);
  vColor = mix(paint(s.look, s.mid).rgb, uPlain, .12) * shine(vec3(spin * aFace.xy, aFace.z)) * mix(.9, 1., aShape.z); vFar = gl_Position.w;
}`, `${GLSL}${AIR} in vec3 vColor; in float vFar; out vec4 color; void main() { color = vec4(air(vColor, vFar), 1.); }`];

export const TREE = [`${GLSL}${HEIGHT}
layout(location=0) in vec4 aShape; layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook;   // aShape.w: how much leaf, 0 for the trunk
uniform vec3 uSun; uniform vec3 uLeaf[2]; uniform vec2 uGrow; out vec3 vColor; out float vFar;
void main() {
  float far = (uMatrix * vec4(aAt, 0., 1.)).w, r = aLook.x * .05 * uGrow.x * (1. - smoothstep(uGrow.y * .72, uGrow.y, far));   // trees shrink away before the last ones, so none jumps in
  float turn = aLook.y * .7, c = cos(turn), s = sin(turn); mat2 spin = mat2(c, s, -s, c);
  float lump = 1. + .3 * aShape.w * (fract(sin(aLook.y * 12.9 + float(gl_VertexID) * 78.2) * 43758.5) - .5);
  vec3 p = vec3(spin * aShape.xy * lump, aShape.z * (.86 + .3 * fract(aLook.y * .37)));
  gl_Position = uMatrix * vec4(aAt + p.xy * r / .25, p.z * r, 1.);
  vec3 face = normalize(vec3(p.xy, (aShape.z - 1.15) * 1.25));
  vColor = mix(mix(uLeaf[0], uLeaf[1], fract(aLook.y * .173)), vec3(.3, .25, .2), 1. - aShape.w) * (.62 + .5 * max(dot(face, uSun), 0.)) * mix(.7, 1.06, smoothstep(.4, 1.9, aShape.z));
  vFar = gl_Position.w;
}`, `${GLSL}${AIR} in vec3 vColor; in float vFar; out vec4 color; void main() { color = vec4(air(vColor, vFar), 1.); }`];

// Famous landmarks have their own shape: a skin of triangles around their real sizes. uMid: where, how high, and 1 if it only gets smaller as a whole, so a wheel stays round, or 2 if it gets lower evenly, so a dome keeps its curve.
export const FORM = `uniform vec4 uMid; uniform float uDown; layout(location=0) in ivec4 aAt;
vec3 form() {
  vec3 p = vec3(aAt.xyz) * .05; float all = press(uMid.z) / uMid.z;
  return uMid.w == 1. ? p * all : vec3(p.xy, (uMid.w > 1. ? p.z * all : press(p.z)) * uDown);
}`;
export const SHAPE = [`${GLSL}${HEIGHT}${FORM}${PAINT}
layout(location=1) in vec4 aFace; layout(location=2) in uint aStuff; uniform uvec4 uLook;
out vec4 vOwn; out vec3 vFace; out vec4 vPlace; out vec2 vGrid; flat out uint vStuff;
void main() {
  vec3 p = form(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z, 1.);
  vOwn = paint(uLook, uMid.xy); vFace = aFace.xyz; vPlace = vec4(p, gl_Position.w); vGrid = vec2(float(aAt.w), float(aAt.z)) * .05; vStuff = aStuff;
}`, `${GLSL}${LIGHT}${AIR}
in vec4 vOwn; in vec3 vFace; in vec4 vPlace; in vec2 vGrid; flat in uint vStuff;
uniform vec4 uGlass, uLamp; uniform vec3 uLeaf[2], uEye; uniform float uNight, uShut; out vec4 color;
void main() {
  vec3 face = normalize(vFace); if (dot(face, uEye - vPlace.xyz) < 0.) face = -face;   // both sides of a skin can be seen
  vec3 own = vOwn.rgb, pale = mix(own, mix(vec3(1.), uLamp.rgb, uNight), mix(.5, .3, uNight)), c = own;
  float glow = uNight * uLamp.a;
  if (vStuff == 1u) c = pale;
  else if (vStuff == 2u) c = mix(mix(own, uGlass.rgb, .55), uLamp.rgb, glow * .42);
  else if (vStuff == 3u) c = own * .6;
  else if (vStuff == 4u) c = mix(pale, uLamp.rgb, glow * .8);
  else if (vStuff == 5u) c = mix(uLeaf[0], uLeaf[1], .35);
  else if (vStuff == 6u) {   // a glass dome with thin ribs
    vec2 g = vGrid / vec2(5.5, 5.), w = max(fwidth(g), 1e-4), f = abs(fract(g - .5) - .5);
    vec2 rib = (1. - smoothstep(vec2(.05), vec2(.05) + w * 1.5, f)) * (1. - smoothstep(.2, .6, w)); 
    c = mix(mix(mix(own, uGlass.rgb, .55), uLamp.rgb, glow * .3), pale, .8 * max(rib.x, rib.y));
  }
  else if (vStuff == 7u) {   // a big smooth roof with fine lines around it
    float g = vGrid.y / 3.5, w = max(fwidth(g), 1e-4), line = (1. - smoothstep(.05, .05 + w * 1.5, abs(fract(g - .5) - .5))) * (1. - smoothstep(.2, .6, w));
    c = mix(own, pale, .1 + .4 * line);
  }
  float light = shine(face) * mix(.88, 1.04, face.z * .5 + .5);
  c *= mix(light, 1., vStuff == 4u || vStuff == 2u ? glow * .6 : 0.) * (1. - uShut * .55 * (1. - smoothstep(0., 9., vPlace.z)));
  color = vec4(air(c, vPlace.w), 1.);
}`];

// Shadows: the same walls, roofs and trees, laid flat on the ground away from the sun.
export const SHADE = 'uniform vec2 uCast; ', DARK = `${GLSL}out vec4 color; void main() { color = vec4(1.); }`;
export const WALL_SHADE = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${SHADE}
void main() {
  Solid s = solid(aFrom.z); if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  gl_Position = uMatrix * vec4(mix(vec2(aFrom.xy), vec2(aTo.xy), aCorner.x) + uCast * press(mix(s.foot, s.top, aCorner.y)) * sunk(s, aFrom.z), 0., 1.);
}`, DARK];
export const ROOF_SHADE = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${SHADE}
layout(location=0) in uvec4 aCorner;
void main() { Solid s = solid(aCorner.z); gl_Position = !shown(s) ? vec4(2., 2., 2., 1.) : uMatrix * vec4(vec2(aCorner.xy) + uCast * press(s.top + float(aCorner.w & 8191u) * .1) * sunk(s, aCorner.z), 0., 1.); }`, DARK];
export const TREE_SHADE = [`${GLSL}${HEIGHT}${SHADE}
layout(location=0) in vec4 aShape; layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uGrow;
void main() { float r = aLook.x * .05 * uGrow.x * (1. - smoothstep(uGrow.y * .72, uGrow.y, (uMatrix * vec4(aAt, 0., 1.)).w)); gl_Position = uMatrix * vec4(aAt + aShape.xy * r / .25 + uCast * aShape.z * r, 0., 1.); }`, DARK];
export const SHAPE_SHADE = [`${GLSL}${HEIGHT}${FORM}${SHADE} void main() { vec3 p = form(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4. + uCast * p.z, 0., 1.); }`, DARK];
// The town from straight above: how tall it is at every spot.
const MAP = [`${GLSL}${SOLID} layout(location=0) in uvec4 aCorner; uniform vec2 uTownSize; out float vTop;
void main() { Solid s = solid(aCorner.z); vTop = shown(s) ? s.top : 0.; gl_Position = vec4(vec2(aCorner.xy) / uTownSize * 2. - 1., 0., 1.); }`, `${GLSL} in float vTop; out vec4 color; void main() { color = vec4(min(vTop, 255.) / 255.); }`];
const SHAPE_MAP = [`${GLSL} layout(location=0) in ivec4 aAt; uniform vec2 uTownSize; uniform vec4 uMid; out float vTop;
void main() { vTop = float(aAt.z) * .05; gl_Position = vec4((uMid.xy + vec2(aAt.xy) * .2) / uTownSize * 2. - 1., 0., 1.); }`, MAP[1]];

// The same for trees: how thick they stand, as soft round spots that add up.
const WOOD = [`${GLSL} layout(location=2) in vec2 aAt; layout(location=3) in vec2 aLook; uniform vec2 uTownSize; out vec2 vSpot;
void main() { vSpot = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = mod(aLook.y, 2.) < .5 ? vec4(2., 2., 2., 1.) : vec4((aAt + vSpot * aLook.x * .4) / uTownSize * 2. - 1., 0., 1.); }`, `${GLSL} in vec2 vSpot; out vec4 color; void main() { color = vec4(.8 * (1. - smoothstep(.25, 1., length(vSpot)))); }`];

// Everything that lies on the ground is laid over the map in one go: the shade under a wood, shadows, darker corners along the walls, and the haze. Above the horizon: the sky.
export const LAY = [`${GLSL}uniform mat3 uGround; out vec2 vAt; out vec3 vRay;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vAt = p * .5 + .5; vRay = uGround * vec3(p, 1.); gl_Position = vec4(p, 0., 1.); }`, `${GLSL}${HEIGHT}${AIR}${HOOD}
in vec2 vAt; in vec3 vRay; uniform sampler2D uPicture, uWood; uniform vec4 uDark, uFloor; uniform vec2 uPixel, uMid; out vec4 color;
void main() {
  if (vRay.z * uFocus < .02) { float up = clamp(-vRay.z * uFocus, 0., 1.); color = vec4(mix(distance_(1e9), uSky, smoothstep(.02, .5, up)), 1.); return; }   // the sky
  float far = 1. / vRay.z; vec2 at = uMid + vRay.xy * far, e = fwidth(at);
  float a = (texture(uPicture, vAt + uPixel * vec2(1.2, .5)).r + texture(uPicture, vAt + uPixel * vec2(-.5, 1.2)).r + texture(uPicture, vAt - uPixel * vec2(1.2, .5)).r + texture(uPicture, vAt - uPixel * vec2(-.5, 1.2)).r) * .25 * uDark.a;
  float blur = log2(max(max(e.x, e.y) / 20., 1.)), down = low(far);
  float shut = .6 * (1. - exp(-hood(at, max(blur, 1.1)) * down / 8.)) + .4 * (1. - exp(-hood(at, max(blur, 3.4)) * down / 34.));
  a = 1. - (1. - a) * (1. - uShut * .8 * shut);
  // Under the trees of a park or a wood the ground is darker and greener, the more of them the darker. Trees along a road don't count.
  vec2 wood = at / uTownSize; float near = max(blur - 1., 0.), many = within(at) * smoothstep(.02, .42, textureLod(uWood, wood, max(near, 2.2)).r), floor_ = uFloor.a * many * mix(.6, 1., textureLod(uWood, wood, max(near, .6)).r);
  float h = thick(far); color = vec4((uFloor.rgb * floor_ * (1. - a) + uDark.rgb * a) * (1. - h) + distance_(far) * h, 1. - (1. - floor_) * (1. - a) * (1. - h));
}`];

// A column of light over each event, always facing you.
export const BEAM = [`${GLSL}${HEIGHT} uniform vec4 uAt; uniform vec2 uSize; out vec2 vAt;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); 
  vec4 p = uMatrix * vec4(uAt.xy, uAt.z + c.y * uAt.w, 1.);
  p.x += (c.x * 2. - 1.) * uSize.x * p.w * mix(1., .55, c.y);
  gl_Position = p; vAt = vec2(c.x * 2. - 1., c.y);
}`, `${GLSL} in vec2 vAt; uniform vec4 uEvent; uniform float uStrong; out vec4 color;
void main() { float a = pow(1. - abs(vAt.x), 1.6) * pow(1. - vAt.y, 1.2) * uStrong; color = vec4(uEvent.rgb * a, a * uEvent.a); }`];
// Rain: thin slanted streaks that hang over the zones where it's raining. They stand still, so they don't distract.
const RAIN = [`${GLSL}${HEIGHT} layout(location=0) in vec3 aDrop; uniform vec3 uShape; uniform vec2 uScreen; out vec2 vAt; out float vFar;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1), lean = vec2(-.2, -.12) * uShape.x / .25;
  float z = aDrop.z / 65535. * uShape.y;
  vec4 a = uMatrix * vec4(aDrop.xy, z, 1.), b = uMatrix * vec4(aDrop.xy + lean, z + uShape.x, 1.), p = mix(a, b, c.y);
  vec2 along = normalize((b.xy / b.w - a.xy / a.w) * uScreen + 1e-5);
  p.xy += vec2(-along.y, along.x) / uScreen * (c.x * 2. - 1.) * uShape.z * p.w;
  gl_Position = p; vAt = c; vFar = p.w / uFocus;
}`, `${GLSL} in vec2 vAt; in float vFar; uniform vec4 uRain; out vec4 color;
void main() { float a = uRain.a * smoothstep(0., .5, vAt.y) * (1. - smoothstep(1.6, 4., vFar)); color = vec4(uRain.rgb * a, a); }`];
// Rings that spread over the ground while the camera circles an event.
export const RING = [`${GLSL}${HEIGHT} uniform vec4 uAt; out vec2 vAt;
void main() { vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = uMatrix * vec4(uAt.xy + vAt * uAt.w / .25, 0., 1.); }`, `${GLSL} in vec2 vAt; uniform vec4 uEvent; uniform float uTime, uStrong; out vec4 color;
void main() {
  float d = length(vAt), a = 0.;
  for (int i = 0; i < 3; i++) { float r = fract(uTime + float(i) / 3.); a += (1. - smoothstep(0., .035, abs(d - r))) * (1. - r); }
  a *= uStrong * step(d, 1.); color = vec4(uEvent.rgb * a, a);
}`];

// A tree: a thin trunk and a round top of three rings and a point. Every tree bends these a little in its own way.
function treeShape() {
  const at = [], tris = [], N = 7;
  const ring = (n, r, z, turn, leaf) => { const from = at.length / 4; for (let i = 0; i < n; i++) { const a = (i + turn) / n * 2 * Math.PI; at.push(Math.cos(a) * r, Math.sin(a) * r, z, leaf); } return from; };
  const band = (a, b, n) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; tris.push(a + i, a + j, b + i, b + i, a + j, b + j); } };
  band(ring(3, 0.13, 0, 0, 0), ring(3, 0.1, 0.7, 0, 0), 3);
  const low = ring(N, 0.62, 0.52, 0, 1), wide = ring(N, 1, 1.05, 0.5, 1), high = ring(N, 0.72, 1.68, 0, 1), foot = at.length / 4; at.push(0, 0, 0.42, 1); const top = at.length / 4; at.push(0, 0, 2.02, 1);
  band(low, wide, N); band(wide, high, N);
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; tris.push(foot, low + j, low + i, top, high + i, high + j); }
  return { at: new Float32Array(at), tris: new Uint16Array(tris) };
}
// A box without a bottom: where each corner is, and which way its side faces.
function boxShape() {
  const out = [];
  for (const [n, u, v] of [[[0, 0, 1], [1, 0], [0, 1]], [[1, 0, 0], [0, 1], null], [[-1, 0, 0], [0, -1], null], [[0, 1, 0], [-1, 0], null], [[0, -1, 0], [1, 0], null]])
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]]) out.push(...(v ? [a, b, 1] : [n[0] + u[0] * a, n[1] + u[1] * a, (b + 1) / 2]), ...n);
  return new Float32Array(out);
}

// For anything that covers the whole screen: vAt runs from 0 to 1 over it, vRay is the ground under each pixel: far = 1 / vRay.z, at = uHere + vRay.xy * far. Below about 0 it's sky.
export const FULL = `${GLSL}uniform mat3 uGround; out vec2 vAt; out vec3 vRay;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vAt = p * .5 + .5; vRay = uGround * vec3(p, 1.); gl_Position = vec4(p, 0., 1.); }`;
// What every program of a look may use besides the blocks above. Only what you really use has to be declared, so take the lines you need.
export const COMMON = 'uniform float uTime, uOpen, uNight; uniform vec2 uHere, uMe, uPixel; uniform vec3 uEye3; uniform sampler2D uMask;\n';

export const hex = s => { const m = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(s.trim()); if (!m) return [0.5, 0.5, 0.5, 1]; const n = parseInt(m[1], 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, m[2] ? parseInt(m[2], 16) / 255 : 1]; };
const between = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

export class Town {
  id = 'town'; type = 'custom'; renderingMode = '3d';
  found = new Map();
  tall = 0.45; sink = 1; ring = null; beams = []; lit = new Float32Array(24); shadows = true;
  // With town.json it knows where everything is, so names and your arrow can already show. The buildings (4 MB) come later, with load().
  constructor(info) { this.info = info; }
  load(bin) {
    const { info } = this, take = (name, Kind) => info.index[name] ? new Kind(bin, info.index[name][0], info.index[name][1] / Kind.BYTES_PER_ELEMENT) : new Kind(0);
    for (const k of ['points', 'count', 'roofCount', 'height', 'label', 'treeAt', 'moreAt', 'moreLift', 'box', 'lead']) this[k] = take(k, Uint16Array);
    for (const k of ['roof', 'kind', 'treeLook', 'more', 'front', 'blind']) this[k] = take(k, Uint8Array);
    this.gaps = take('gaps', Uint32Array); this.shapeAt = take('shapeAt', Int16Array); this.shapeFace = take('shapeFace', Int8Array); this.shapeTris = take('shapeTris', Uint16Array);
    this.numbers = info.numbers.split('\n');
    this.groups = null; this.unpack();
    this.map?.triggerRepaint();
  }
  // Puts the corners and the table of buildings in the order the graphics chip wants. One pass over plain numbers, so the page doesn't freeze.
  unpack() {
    const { points, count, roofCount, height, label, kind, roof, more, moreAt, moreLift, front, box, gaps, blind } = this, n = count.length, extra = moreLift.length;
    const corners = new Uint16Array((points.length / 2 + n + extra + 1) * 4), index = new Uint32Array(roof.length), rows = Math.ceil(n / 128), solids = new Uint16Array(256 * rows * 4);
    this.firstCorner = new Uint32Array(n + 1); this.firstRoof = new Uint32Array(n + 1); this.firstBox = new Uint32Array(n + 1);
    let p = 0, e = 0, r = 0, at = 0, b = 0, g = 0;
    for (let s = 0; s < n; s++) {
      const c = count[s], x = more[s] ?? 0, from = at / 4;
      this.firstCorner[s] = from; this.firstRoof[s] = r; this.firstBox[s] = b;
      for (let i = 0; i <= c; i++) { const q = (p + (i === c ? 0 : i)) * 2; corners[at++] = points[q]; corners[at++] = points[q + 1]; corners[at++] = s; corners[at++] = i === c ? 0 : gaps[g] === p + i ? (g++, 16384) : blind[p + i >> 3] >> (p + i & 7) & 1 ? 8192 : 0; }   // the first corner again at the end closes the outline
      for (let i = 0; i < x; i++, e++) { corners[at++] = moreAt[e * 2]; corners[at++] = moreAt[e * 2 + 1]; corners[at++] = s; corners[at++] = 32768 | moreLift[e]; }   // corners that are only in the roof, like a ridge
      for (let i = roofCount[s]; i > 0; i--, r++) index[r] = from + roof[r] + (roof[r] < c ? 0 : 1);
      while (b * 4 < box.length && box[b * 4 + 2] === s) b++;
      const t = s * 8;
      solids[t] = label[s * 3]; solids[t + 1] = label[s * 3 + 1]; solids[t + 2] = height[s * 2]; solids[t + 3] = height[s * 2 + 1];
      solids[t + 4] = kind[s * 4] | kind[s * 4 + 1] << 8; solids[t + 5] = kind[s * 4 + 2] | (front[s] ?? (height[s * 2 + 1] - height[s * 2] > 450 ? 2 : 1)) << 8; 
      p += c;
    }
    this.firstCorner[n] = at / 4; this.firstRoof[n] = r; this.firstBox[n] = b;
    this.data = { corners, index, solids, rows };   // kept: the phone may drop the page's graphics, then all of this goes to the chip again
  }
  // For everything that stands on each other: one box around it, turned along its longest wall, and its highest top. mate: the next building of the same group.
  group() {
    const { points, count, height, lead, data: { solids } } = this, n = count.length, long = new Float32Array(n), dx = new Float32Array(n), dy = new Float32Array(n).fill(1), turn = new Uint8Array(n), cos = new Float32Array(n), sin = new Float32Array(n), top = new Uint16Array(n);
    const left = new Float32Array(n).fill(1e9), right = new Float32Array(n).fill(-1e9), low = new Float32Array(n).fill(1e9), high = new Float32Array(n).fill(-1e9);
    for (let s = 0, i = 0; s < n; s++) {
      const g = s - (lead[s] || 0) & 65535, end = i + count[s] * 2; let px = points[end - 2], py = points[end - 1], l = long[g];
      if (height[s * 2 + 1] > top[g]) top[g] = height[s * 2 + 1];
      for (; i < end; i += 2) { const qx = points[i], qy = points[i + 1], x = qx - px, y = qy - py, d = x * x + y * y; if (d > l) { l = d; dx[g] = x; dy[g] = y; } px = qx; py = qy; }
      long[g] = l;
    }
    for (let g = 0; g < n; g++) if (long[g]) { const t = Math.round(Math.atan2(dy[g], dx[g]) * 16 / Math.PI) & 15; turn[g] = t; cos[g] = Math.cos(t * Math.PI / 16); sin[g] = Math.sin(t * Math.PI / 16); }
    for (let s = 0, i = 0; s < n; s++) {
      const g = s - (lead[s] || 0) & 65535, c = cos[g], e = sin[g]; let a0 = left[g], a1 = right[g], b0 = low[g], b1 = high[g];
      for (const end = i + count[s] * 2; i < end; i += 2) { const x = points[i], y = points[i + 1], a = x * c + y * e, b = y * c - x * e; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; }
      left[g] = a0; right[g] = a1; low[g] = b0; high[g] = b1;
    }
    const groups = this.groups = new Uint16Array(n * 4), mate = this.mate = new Int32Array(n).fill(-1); this.duck = new Uint8Array(256 * Math.ceil(n / 256)).fill(255); this.ducks = new Map(); this.checked = this.quick = 0; this.was = [0, 0];
    for (let s = 0; s < n; s++) {
      const g = s - (lead[s] || 0) & 65535, c = cos[g], e = sin[g], a = (left[g] + right[g]) / 2, b = (low[g] + high[g]) / 2;
      groups[s * 4] = Math.max(0, a * c - b * e); groups[s * 4 + 1] = Math.max(0, a * e + b * c); groups[s * 4 + 3] = top[g];
      groups[s * 4 + 2] = turn[g] << 12 | Math.min(63, Math.ceil((right[g] - left[g]) / 24)) << 6 | Math.min(63, Math.ceil((high[g] - low[g]) / 24));   // half of its length and width, in steps of 3 m
      if (s !== g) { mate[s] = mate[g]; mate[g] = s; }
      solids[s * 8 + 6] = groups[s * 4]; solids[s * 8 + 7] = groups[s * 4 + 1];
    }
  }
  // Walks from a spot towards the camera and stops at the first building that is higher than the line of sight.
  hidden(x, y, z) {
    if (!this.tallest) return false;
    const [cx, cy, cz] = this.eye, far = Math.hypot(cx - x, cy - y), dx = (cx - x) / far * 20, dy = (cy - y) / far * 20, up = (cz - z) / far * 20;
    for (let n = 0; n < 90; n++) {
      x += dx; y += dy; z += up;
      const h = x > 0 && x < this.townSize[0] && y > 0 && this.tallest[(y / 20 | 0) * this.across + (x / 20 | 0)];
      if (h && this.press(h) * this.lower(x, y) > z && !this.ducking(x, y)) return true;
      if (z > 130) return false;
    }
    return false;
  }
  // ---------------- Looks. A look is an object, see looks/plain.js: { id, name, opening, alive, masks, ink, map, programs, prepare, before, ground, draw } ----------------
  style = null; own = null; worn = new Map(); sheets = new Map(); pinned = null; me = [0, 0]; problem = null;
  wear(style, calm = false) { this.style = style; this.own = null; if (!style) this.cover(); this.opened = calm ? -1e9 : performance.now(); this.map?.triggerRepaint(); }
  // Starts making a look's programs and waits until the graphics card is done, while the picture goes on. After this, wear() doesn't freeze the phone.
  begun = new Map();
  begin(style) { if (!this.begun.has(style)) this.begun.set(style, Object.entries(style.programs ?? {}).map(([name, texts]) => [name, this.make(...texts)])); return this.begun.get(style); }
  async getReady(style) {
    const { gl } = this, ask = gl.getExtension('KHR_parallel_shader_compile'); if (!ask || this.worn.has(style)) return;
    const all = this.begin(style); while (!gl.isContextLost() && !all.every(([, { p }]) => gl.getProgramParameter(p, ask.COMPLETION_STATUS_KHR))) await new Promise(ok => setTimeout(ok, 30));
  }
  dress() {   // makes its programs, once
    const { style, gl } = this; let own = this.worn.get(style);
    for (const place of [5, 6, 9, 10, 11, 12, 13, 14, 15]) { gl.activeTexture(gl.TEXTURE0 + place); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); }   // the last look's: one of another kind there would stop this one from drawing
    gl.activeTexture(gl.TEXTURE0);
    if (!own) { own = Object.fromEntries(this.begin(style).map(([name, made]) => { try { return [name, this.made(made)]; } catch (e) { throw new Error(`${style.id} ${name}: ${e.message}`); } })); this.own = own; style.prepare?.(this, gl); this.worn.set(style, own); this.opened = Math.max(this.opened, this.opened < 0 ? -1e9 : performance.now()); }
    this.own = own; this.cover();
  }
  // This moment: open runs from 0 to 1 while the look opens, time in seconds since it began. pinned holds them still, for pictures.
  moment() {
    const { gl, style } = this, since = performance.now() - this.opened;
    return { night: !!this.look.night, time: this.pinned?.time ?? Math.min(since / 1000, 1e6), open: this.pinned?.open ?? (style.opening ? Math.min(1, since / style.opening) : 1), w: gl.drawingBufferWidth, h: gl.drawingBufferHeight, zoom: this.map.getZoom() };
  }
  // What the map has drawn so far, as a picture on place 4 (uMask). With masks: true it's red for roads (.5 small, 1 main), blue for highways (1, tunnels .4) and green for water (1) and parks (.35, woods .6).
  mask() {
    const { gl } = this, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight; gl.activeTexture(gl.TEXTURE4);
    if (!this.seenMap || this.seenMap.w !== w || this.seenMap.h !== h) { if (this.seenMap) gl.deleteTexture(this.seenMap.t); this.seenMap = { t: this.paper(w, h), w, h }; }
    gl.bindTexture(gl.TEXTURE_2D, this.seenMap.t); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h); gl.activeTexture(gl.TEXTURE0);
  }
  paper(w, h, soft = this.gl.LINEAR) {
    const { gl } = this, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, soft], [gl.TEXTURE_MAG_FILTER, soft], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
    return t;
  }
  // An extra picture to draw into, kept by its name: { t, frame, w, h }. depth: things in front hide things behind.
  sheet(name, w, h, depth = false) {
    const { gl } = this; w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); let s = this.sheets.get(name);
    if (s && s.w === w && s.h === h) return s;
    if (s) { gl.deleteTexture(s.t); gl.deleteFramebuffer(s.frame); if (s.deep) gl.deleteRenderbuffer(s.deep); }
    gl.activeTexture(gl.TEXTURE7); s = { t: this.paper(w, h), frame: gl.createFramebuffer(), w, h, deep: null };
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.t, 0);
    if (depth) { s.deep = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, s.deep); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, s.deep); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0); this.sheets.set(name, s); return s;
  }
  // Only in before(): from now on everything is drawn into this sheet, which starts out empty.
  onto(s, color = [0, 0, 0, 0]) {
    const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame); gl.viewport(0, 0, s.w, s.h); gl.disable(gl.STENCIL_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.colorMask(true, true, true, true); gl.depthMask(true);
    s.deep ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthRange(0, 1); gl.clearColor(...color); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | (s.deep ? gl.DEPTH_BUFFER_BIT : 0)); this.tables();
  }
  bind(place, s) { const { gl } = this; gl.activeTexture(gl.TEXTURE0 + place); gl.bindTexture(gl.TEXTURE_2D, s.t ?? s); gl.activeTexture(gl.TEXTURE0); }   // places 0 to 4, 7 and 8 are taken: 5, 6 and 9 to 15 are yours. Bind them for every picture: another look may have been there
  full() { const { gl } = this; gl.bindVertexArray(this.v.none); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  // The ground: runs right after the map's own ground and roads, before event areas, one-way arrows and everything that stands up.
  carpet = { id: 'carpet', type: 'custom', renderingMode: '2d', render: gl => {
    if (!this.v || !this.look || !this.style?.ground || !this.now || !this.own) return;
    if (!this.runs) this.plan();
    gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
    if (this.style.masks) this.mask();
    this.tables(); this.style.ground(this, gl, this.now); gl.bindVertexArray(null);
  } };
  // To put a landmark of your own in the place of the map's blocks: near() finds the buildings around a spot, hide() takes them away.
  near(lng, lat, metres) { const [x, y] = this.steps(lng, lat), out = []; for (let s = 0; s < this.count.length; s++) if (Math.hypot(this.label[s * 3] - x, this.label[s * 3 + 1] - y) < metres * 4) out.push({ s, x: this.label[s * 3], y: this.label[s * 3 + 1], foot: this.height[s * 2] / 10, top: this.height[s * 2 + 1] / 10, corners: Array.from({ length: this.count[s] }, (_, i) => [this.data.corners[(this.firstCorner[s] + i) * 4], this.data.corners[(this.firstCorner[s] + i) * 4 + 1]]) }); return out; }
  // hide() counts for the look that calls it, in prepare(). The other looks keep the map's own blocks.
  gone = new Map();
  hide(list) { this.gone.set(this.style, [...(this.gone.get(this.style) ?? []), ...list]); this.cover(); }
  cover() {
    const { gl, data: { solids, rows } } = this, want = new Set(this.gone.get(this.style)); let change = false;
    for (const s of new Set([...this.gone.values()].flat())) if (!!(solids[s * 8 + 5] & 32768) !== want.has(s)) { solids[s * 8 + 5] ^= 32768; change = true; }
    if (change && this.solids) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.solids); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, rows, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, solids); }
  }

  onAdd(map, gl) {
    this.worn.clear(); this.begun.clear(); this.sheets.clear(); this.own = null;   // after the phone took the graphics away, everything is made again
    this.map = map; this.gl = gl; this.v = null;   // v: set once the buildings are on the graphics chip
    // The drawing programs get ready in the background, while the file is still on its way.
    if (gl instanceof WebGL2RenderingContext) this.making = Object.entries({ wall: WALL, roof: ROOF, box: BOX, tree: TREE, shape: SHAPE, shapeShade: SHAPE_SHADE, wallShade: WALL_SHADE, roofShade: ROOF_SHADE, treeShade: TREE_SHADE, map: MAP, shapeMap: SHAPE_MAP, wood: WOOD, lay: LAY, beam: BEAM, ring: RING, rain: RAIN }).map(([name, texts]) => [name, this.make(...texts)]);
  }
  make(...texts) {
    const { gl } = this, p = gl.createProgram();
    const parts = texts.map((text, i) => { const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); return s; });
    gl.linkProgram(p); return { p, parts };
  }
  // Are they all ready? Asking a program anything else would make the page wait for it.
  ready() {
    const { gl } = this, ask = gl.getExtension('KHR_parallel_shader_compile');
    return !this.making || !ask || this.making.every(([, { p }]) => gl.getProgramParameter(p, ask.COMPLETION_STATUS_KHR));
  }
  // Sends everything to the graphics chip. Needs WebGL 2; without it there are no buildings, but the map and the names still work.
  build() {
    const { gl, info } = this;
    if (!(gl instanceof WebGL2RenderingContext)) return;
    const buffer = (data, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; };
    const whole = (at, stride, offset) => { gl.enableVertexAttribArray(at); gl.vertexAttribIPointer(at, 4, gl.UNSIGNED_SHORT, stride, offset); };
    gl.bindVertexArray(null);
    const tree = treeShape(), { corners, index, solids, rows } = this.data;
    this.b = { quad: buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1])), corners: buffer(corners), index: buffer(index, gl.ELEMENT_ARRAY_BUFFER), shape: buffer(tree.at), tris: buffer(tree.tris, gl.ELEMENT_ARRAY_BUFFER),
      treeAt: buffer(this.treeAt), treeLook: buffer(this.treeLook), cube: buffer(boxShape()), box: buffer(this.box),
      shapeAt: buffer(this.shapeAt), shapeFace: buffer(this.shapeFace), shapeTris: buffer(this.shapeTris, gl.ELEMENT_ARRAY_BUFFER) };
    this.treeCorners = tree.tris.length;
    this.p = Object.fromEntries(this.making.map(([name, one]) => [name, this.made(one)])); this.making = null;
    const v = Object.fromEntries(['walls', 'roofs', 'boxes', 'trees', 'shapes', 'rain', 'none'].map(k => [k, gl.createVertexArray()]));
    gl.bindVertexArray(v.roofs); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.corners); whole(0, 8, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.b.index);
    gl.bindVertexArray(v.walls); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const at of [1, 2]) { gl.enableVertexAttribArray(at); gl.vertexAttribDivisor(at, 1); }
    gl.bindVertexArray(v.boxes); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.cube);
    for (const [at, offset] of [[0, 0], [1, 12]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, offset); }
    gl.enableVertexAttribArray(2); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(v.trees); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.shape); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.b.tris);
    for (const at of [2, 3]) { gl.enableVertexAttribArray(at); gl.vertexAttribDivisor(at, 1); }
    gl.bindVertexArray(v.shapes); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.b.shapeTris); for (const at of [0, 1, 2]) gl.enableVertexAttribArray(at);
    gl.bindVertexArray(null);
    const picture = (w, h, inside, format, kind, data, soft) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, format, kind, data);
      for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, soft], [gl.TEXTURE_MAG_FILTER, soft === gl.NEAREST ? soft : gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
      return t;
    };
    this.solids = picture(256, rows, gl.RGBA16UI, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, solids, gl.NEAREST);
    this.low = picture(256, this.duck.length / 256, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.duck, gl.NEAREST);
    this.kinds = picture(256, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST); this.dyed = false;   // see setColors
    // How tall the town is, on squares of 5 metres: drawn once from straight above, the tallest building wins.
    const w = this.across = info.cols * info.cell / 20, h = info.rows * info.cell / 20;
    this.townSize = [w * 20, h * 20]; this.frame = gl.createFramebuffer(); this.size = [0, 0]; this.picture = picture(1, 1, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR);
    this.hood = picture(w, h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, null, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.hood, 0);
    gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(this.p.map.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.solids);
    gl.uniform1i(this.p.map.u.uSolids, 0); gl.uniform2f(this.p.map.u.uTownSize, ...this.townSize);
    gl.bindVertexArray(v.roofs); gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_INT, 0);
    gl.useProgram(this.p.shapeMap.p); gl.uniform2f(this.p.shapeMap.u.uTownSize, ...this.townSize);   // the famous landmarks with their real shape, but not a wheel: that gives no shade
    gl.bindVertexArray(v.shapes); gl.disableVertexAttribArray(1); gl.disableVertexAttribArray(2); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.shapeAt);
    for (const f of info.shapes ?? []) if (f.whole !== 1) { gl.uniform4f(this.p.shapeMap.u.uMid, ...f.at, f.high, 0); gl.vertexAttribIPointer(0, 4, gl.SHORT, 8, f.first * 8); gl.drawElements(gl.TRIANGLES, f.count, gl.UNSIGNED_SHORT, f.start * 2); }
    gl.enableVertexAttribArray(1); gl.enableVertexAttribArray(2); gl.bindVertexArray(null);
    gl.blendEquation(gl.FUNC_ADD);
    // The same heights are read back for the block numbers, without waiting for them.
    const plain = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RED && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_BYTE, step = plain ? 1 : 4, wait = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, wait); gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * step, gl.STREAM_READ); gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    gl.readPixels(0, 0, w, h, plain ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.pixelStorei(gl.PACK_ALIGNMENT, 4); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.reading = { wait, step, long: w * h * step, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, this.hood); gl.generateMipmap(gl.TEXTURE_2D); gl.bindTexture(gl.TEXTURE_2D, null);
    // How thick the trees stand, on squares of 10 metres.
    this.wood = picture(w >> 1, h >> 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, null, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.wood, 0);
    gl.viewport(0, 0, w >> 1, h >> 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.useProgram(this.p.wood.p); gl.uniform2f(this.p.wood.u.uTownSize, ...this.townSize);
    gl.bindVertexArray(v.trees); gl.disableVertexAttribArray(0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.b.treeAt); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.treeLook); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 0, 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.treeAt.length / 2); gl.enableVertexAttribArray(0); gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, this.wood); gl.generateMipmap(gl.TEXTURE_2D); gl.bindTexture(gl.TEXTURE_2D, null);
    if (this.wet) this.wet.poured = false;
    this.v = v;
  }
  // The heights from build(), as soon as the graphics chip has them ready.
  read() {
    const { gl, reading } = this;
    if (gl.clientWaitSync(reading.sync, gl.SYNC_FLUSH_COMMANDS_BIT, 0) === gl.TIMEOUT_EXPIRED) { this.map.triggerRepaint(); return; }
    const all = new Uint8Array(reading.long);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, reading.wait); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, all); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(reading.wait); gl.deleteSync(reading.sync); this.reading = null;
    this.tallest = reading.step === 1 ? all : all.filter((_, i) => i % 4 === 0);
  }
  // Which buildings stand between the camera and the spot you look at (yourself, or a place you tapped)? Those duck, so you can see it.
  // Looked up ten times a second with their real outlines. They go down and up slowly, so nothing jumps, and once they're there nothing is drawn any more.
  makeWay(t) {
    const { ducks, duck, mate, gl } = this, [x, y] = this.at, since = (t - this.since) / 1000 || 1, pass = Math.min(0.1, since); this.since = t;
    const speed = Math.hypot(x - this.was[0], y - this.was[1]) / 4 / since, quick = this.quick = Math.max(this.quick * Math.exp(-pass), speed > 60 ? Math.min(4, speed / 60) : 0); this.was = [x, y];   // no car is that fast: the map is flying to a place, so towers may move faster too, until just after
    if (!this.checked || t - this.checked > 90) {
      const goals = this.inTheWay(), jump = !this.checked || Math.hypot(x - this.spot[0], y - this.spot[1]) > 2400;
      this.checked = t; this.spot = [x, y];
      for (const [g, d] of ducks) d.goal = goals.get(g) ?? 1;
      for (const [g, goal] of goals) if (!ducks.has(g)) ducks.set(g, { now: 1, goal, pace: 0, way: 0 });
      if (jump) for (const d of ducks.values()) d.now = d.goal;   // the map was put somewhere else at once, so they're already down
    }
    let moving = false, new_ = false;
    for (const [g, d] of ducks) {
      const left = d.goal - d.now, was = duck[g];
      d.pace = Math.sign(left) === d.way ? Math.min(1, d.pace + pass * 2.5 * (1 + quick)) : 0; d.way = Math.sign(left);   // a soft start, at most 65 m a second, and a soft end
      d.now = Math.abs(left) < 0.004 ? d.goal : d.now + d.way * Math.min(Math.abs(left) * (1 - Math.exp(-pass * (1 + quick) / 0.3)), pass * 65 * (1 + quick) * (0.1 + 0.9 * d.pace) / this.press(this.groups[g * 4 + 3] / 10));
      moving ||= d.now !== d.goal;
      if (Math.round(d.now * 255) !== was) { new_ = true; for (let s = g; s >= 0; s = mate[s]) duck[s] = Math.round(d.now * 255); }
      if (d.now === 1 && d.goal === 1) ducks.delete(g);
    }
    if (new_) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.low); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, duck.length / 256, gl.RED, gl.UNSIGNED_BYTE, duck); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }
    if (moving) this.map.triggerRepaint();
  }
  // [building, how much of its height may stay] for every group that crosses the line of sight.
  inTheWay() {
    const { ducks, mate, groups: g, count, height, firstCorner, data: { corners: c }, eye: [ex, ey, high], at: [x, y] } = this, { cell, cols, rows, solidStarts: starts } = this.info, goals = new Map();
    const long = Math.hypot(x - ex, y - ey), wx = (x - ex) / long, wy = (y - ey) / long;
    if (long < high * 1.4 || this.map.getZoom() < 14.4) return goals;   // seen from above or from far away, nothing is in the way
    const squares = new Set();
    for (let k = 0; k < long + 1000; k += 1000) { const i = (ex + wx * Math.min(k, long)) / cell | 0, j = (ey + wy * Math.min(k, long)) / cell | 0; for (let r = Math.max(0, j - 1); r <= Math.min(rows - 1, j + 1); r++) for (let q = Math.max(0, i - 1); q <= Math.min(cols - 1, i + 1); q++) squares.add(r * cols + q); }
    for (const q of squares) for (let s = starts[q]; s < starts[q + 1]; s++) {
      if (this.lead[s]) continue;   // the first of each group speaks for all
      const X = g[s * 4] - ex, Y = g[s * 4 + 1] - ey, size = g[s * 4 + 2], around = ((size >> 6 & 63) + (size & 63)) * 12, lane = ducks.has(s) ? 48 : 28, along = X * wx + Y * wy;   // 7 m beside the line counts, and 12 m for those that are down already, so they don't go up and down all the time
      if (Math.abs(X * wy - Y * wx) > around + lane || along - around > long || along + around < long * 0.3) continue;
      let goal = 1;
      for (let o = s; o >= 0; o = mate[o]) {
        let far = 0, inside = false;
        for (let i = firstCorner[o] * 4, end = i + count[o] * 4; i < end; i += 4) {
          const ax = c[i] - ex, ay = c[i + 1] - ey, bx = c[i + 4] - ex, by = c[i + 5] - ey, p = ax * wx + ay * wy, u = ax * wy - ay * wx, P = bx * wx + by * wy, U = bx * wy - by * wx;   // p: along the line, u: beside it
          if (u > 0 !== U > 0 && p + (P - p) * u / (u - U) > long) inside = !inside;
          const dp = P - p, du = U - u, t = Math.max(0, Math.min(1, ((long - p) * dp - u * du) / (dp * dp + du * du || 1))); if (Math.hypot(p + dp * t - long, u + du * t) < 8) { inside = true; break; }   // less than 2 m from its wall: it's this building
          if (Math.min(u, U) > lane || Math.max(u, U) < -lane) continue;
          const a = u === U ? 0 : Math.max(0, Math.min((-lane - u) / (U - u), (lane - u) / (U - u))), b = u === U ? 1 : Math.min(1, Math.max((-lane - u) / (U - u), (lane - u) / (U - u))), k = p + (P - p) * a, l = p + (P - p) * b;
          if (Math.min(k, l) < long) far = Math.max(far, Math.min(long, Math.max(k, l)));
        }
        if (inside) { goal = 1; break; }   // it's the building you look at
        if (far) goal = Math.min(goal, Math.max(4, 0.5 * high * (long - far) / long) / this.press(height[o * 2 + 1] / 10));
      }
      if (goal < 0.97) goals.set(s, goal);
    }
    return goals;
  }
  // Is this spot on a building that's down at the moment?
  ducking(x, y) {
    for (const [s, d] of this.ducks) if (d.now < 0.7) { const g = this.groups, size = g[s * 4 + 2]; if (Math.hypot(x - g[s * 4], y - g[s * 4 + 1]) < Math.max(size >> 6 & 63, size & 63) * 12) return true; }
    return false;
  }
  made({ p, parts }) {
    const { gl } = this;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || parts.map(s => gl.getShaderInfoLog(s)).join(' '));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  // Colours come from the page's CSS, so a design only has to change its variables.
  setColors(ink, night, kinds) {
    const c = name => hex(ink(name));
    this.dyes = Uint8Array.from({ length: 1024 }, (_, i) => Math.round((kinds[i >> 2]?.[i & 3] ?? 0) * 255)); this.dyed = false;
    this.look = { night, plain: c('--building'), event: c('--event'), glass: c('--glass'), lamp: c('--lamp'), edge: c('--roofline'), leaf: [c('--tree'), c('--tree2')], dark: c('--shadow'), haze: c('--haze'), rain: c('--rain-streak'), sky: c(ink('--sky') ? '--sky' : '--water') };
    this.map?.triggerRepaint();
  }
  // Fills each rainy zone with streaks, more of them the harder it rains.
  setRain(zones) {
    const key = zones.map(z => z.id + z.level).join();
    if (key === this.wet?.key) return;
    const all = [], runs = [];
    for (const z of zones) {
      const ring = z.shape.map(p => this.steps(...p)), xs = ring.map(p => p[0]), ys = ring.map(p => p[1]), x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(65535, Math.max(...xs)), y1 = Math.min(65535, Math.max(...ys));
      const from = all.length / 3, tries = Math.min(40000, (x1 - x0) * (y1 - y0) / 16 / { light: 700, moderate: 380, heavy: 190 }[z.level]);
      for (let i = 0; i < tries; i++) {
        const x = x0 + Math.random() * (x1 - x0), y = y0 + Math.random() * (y1 - y0);
        let inside = false;
        for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) if (ring[a][1] > y !== ring[b][1] > y && x < (ring[b][0] - ring[a][0]) * (y - ring[a][1]) / (ring[b][1] - ring[a][1]) + ring[a][0]) inside = !inside;
        if (inside) all.push(x, y, Math.random() * 65535);
      }
      runs.push([from, all.length / 3 - from]);
    }
    this.wet = { key, runs, drops: new Uint16Array(all), poured: false };
    this.map?.triggerRepaint();
  }
  pour() {
    const { gl } = this;
    this.b.rain ??= gl.createBuffer(); this.wet.poured = true;
    gl.bindVertexArray(this.v.rain); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.rain); gl.bufferData(gl.ARRAY_BUFFER, this.wet.drops, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribDivisor(0, 1); gl.bindVertexArray(null);
  }
  // World position to screen: MapLibre's own matrix, moved to our corner of the world so the phone's short numbers stay exact.
  aim(args) {
    const m = args.defaultProjectionData.mainMatrix, { origin: [ox, oy], scale, unit } = this.info, out = this.m = new Float64Array(16);
    for (let i = 0; i < 4; i++) {
      out[i] = m[i] / scale; out[4 + i] = m[4 + i] / scale; out[8 + i] = m[8 + i] / scale / unit;
      out[12 + i] = m[i] * ox + m[4 + i] * oy + m[12 + i];
    }
    const { lng, lat } = this.map.getCenter(), [x, y] = this.steps(lng, lat);
    this.focus = out[3] * x + out[7] * y + out[15];
    this.at = [x, y];
    const t = this.map.transform, from = t.getCameraLngLat();
    this.eye = [...this.steps(from.lng, from.lat), t.getCameraAltitude()];
    this.lowest = Math.min(LOWEST, Math.max(0.12, this.eye[2] / 350));   // zoomed in, the camera is lower than the towers: then the ones in front get lower too, or you'd be inside them
  }
  // The other way round: which spot on the ground a point of the screen shows. As three numbers whose third is one divided by the distance; below zero is sky.
  ground() {
    const m = this.m, [x, y] = this.at, a = m[0], b = m[4], c = m[0] * x + m[4] * y + m[12], d = m[1], e = m[5], f = m[1] * x + m[5] * y + m[13], g = m[3], h = m[7], i = m[3] * x + m[7] * y + m[15];
    const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C);
    return [A * k, B * k, C * k, (c * h - b * i) * k, (a * i - c * g) * k, (b * g - a * h) * k, (b * f - c * e) * k, (c * d - a * f) * k, (a * e - b * d) * k];
  }
  steps(lng, lat) {
    const { origin: [ox, oy], scale } = this.info;
    return [((lng + 180) / 360 - ox) * scale, ((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 - oy) * scale];
  }
  // Which 500 m squares are on screen and not behind the haze, as runs of neighbours.
  visible(starts, end) {
    const { cell, cols, rows } = this.info, m = this.m, runs = [], half = cell / 2 + 400, add = (i, sign) => [m[3] + sign * m[i], m[7] + sign * m[4 + i], m[11] + sign * m[8 + i], m[15] + sign * m[12 + i]];
    // The sides of what the camera sees. A square is out when it lies completely behind one of them; its size and height are the same everywhere, so they're worked in once.
    const sides = [add(0, 1), add(0, -1), add(1, 1), add(1, -1), [m[3], m[7], m[11], m[15]], [-m[3], -m[7], -m[11], end - m[15]]].flatMap(([a, b, c, d]) => [a, b, c * 75 + d + (Math.abs(a) + Math.abs(b)) * half + Math.abs(c) * 75]);
    for (let r = 0; r < rows; r++) {
      let open = null;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c, x = (c + 0.5) * cell, y = (r + 0.5) * cell;
        if (starts[i + 1] === starts[i]) continue;
        let inside = true;
        for (let k = 0; k < 18 && inside; k += 3) inside = sides[k] * x + sides[k + 1] * y + sides[k + 2] >= 0;
        if (inside) open ? open[1] = starts[i + 1] : runs.push(open = [starts[i], starts[i + 1]]);
        else open = null;
      }
    }
    return runs;
  }
  use(name, extra) {
    const { gl, look } = this, { p, u } = (this.style && this.own?.[name]) ?? this.p[name], set = (k, f, ...v) => { if (u[k]) gl[f](u[k], ...v); }, { focus } = this;
    gl.useProgram(p);
    set('uMatrix', 'uniformMatrix4fv', false, this.short);
    set('uTall', 'uniform1f', this.tall); set('uSink', 'uniform1f', this.sink); set('uFocus', 'uniform1f', focus); set('uLowest', 'uniform1f', this.lowest);
    set('uPlain', 'uniform3fv', look.plain.slice(0, 3)); set('uEvent', 'uniform4fv', look.event); set('uLit', 'uniform1fv', this.lit);
    set('uSun', 'uniform3f', -0.52, -0.42, 0.74); set('uLight', 'uniform2f', ...(look.night ? [0.52, 0.42] : [0.64, 0.42]));
    set('uHaze', 'uniform4fv', look.haze); set('uFar', 'uniform4f', this.reach * NEAR, this.reach * FAR, this.reach * END, 0); set('uSky', 'uniform3fv', look.sky.slice(0, 3));
    set('uGrow', 'uniform2f', this.grow, this.reach * LAST_TREE);
    set('uSolids', 'uniform1i', 0); set('uTown', 'uniform1i', 1); set('uWood', 'uniform1i', 2); set('uDuck', 'uniform1i', 3); set('uKinds', 'uniform1i', 8); set('uTownSize', 'uniform2f', ...this.townSize); set('uShut', 'uniform1f', look.night ? 0.42 : 0.3);
    if (this.style && this.now) {   // only for looks
      const { time, open, night, w, h } = this.now;
      set('uTime', 'uniform1f', time); set('uOpen', 'uniform1f', open); set('uNight', 'uniform1f', night ? 1 : 0); set('uHere', 'uniform2f', ...this.at); set('uMe', 'uniform2f', ...this.me); set('uPixel', 'uniform2f', 1 / w, 1 / h); set('uEye3', 'uniform3f', ...this.eye); set('uMask', 'uniform1i', 4);
      set('uGround', 'uniformMatrix3fv', false, this.ground()); set('uGlass', 'uniform4fv', look.glass); set('uLamp', 'uniform4fv', look.lamp); set('uEdge', 'uniform4fv', look.edge); set('uLeaf', 'uniform3fv', look.leaf.flatMap(c => c.slice(0, 3)));
    }
    for (const [k, [f, ...v]] of Object.entries(extra ?? {})) set(k, f, ...v);
  }
  walls(runs) {
    const { gl } = this;
    gl.bindVertexArray(this.v.walls); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.corners);
    for (const [a, b] of runs) {
      const from = this.firstCorner[a] * 8;
      gl.vertexAttribIPointer(1, 4, gl.UNSIGNED_SHORT, 8, from); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_SHORT, 8, from + 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.firstCorner[b] - this.firstCorner[a]);
    }
  }
  roofs(runs) {
    const { gl } = this;
    gl.bindVertexArray(this.v.roofs);
    for (const [a, b] of runs) gl.drawElements(gl.TRIANGLES, this.firstRoof[b] - this.firstRoof[a], gl.UNSIGNED_INT, this.firstRoof[a] * 4);
  }
  boxes(runs) {
    const { gl } = this;
    gl.bindVertexArray(this.v.boxes); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.box);
    for (const [a, b] of runs) if (this.firstBox[b] > this.firstBox[a]) { gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_SHORT, 8, this.firstBox[a] * 8); gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, this.firstBox[b] - this.firstBox[a]); }
  }
  trees(runs) {
    const { gl } = this;
    gl.bindVertexArray(this.v.trees);
    for (const [a, b] of runs) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b.treeAt); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 0, a * 4);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b.treeLook); gl.vertexAttribPointer(3, 2, gl.UNSIGNED_BYTE, false, 0, a * 2);
      gl.drawElementsInstanced(gl.TRIANGLES, this.treeCorners, gl.UNSIGNED_SHORT, 0, b - a);
    }
  }
  // The columns of light over events, with your own program or the standard one.
  beam(name = 'beam', extra = {}, wide = 26, tall = 260) {
    const { gl } = this; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.bindVertexArray(this.v.none);
    for (const b of this.beams) { this.use(name, { uAt: ['uniform4f', ...b.at, this.rise(b.high, ...b.at), b.tall ?? tall], uSize: ['uniform2f', wide / gl.canvas.clientWidth, 0], uStrong: ['uniform1f', b.strong], ...extra }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  // The famous landmarks that are in view.
  shapes(name, extra) {
    const { gl, m } = this, seen = (this.info.shapes ?? []).filter(({ at: [x, y], wide, high }) => {
      const r = Math.max(wide, high) * 4, W = m[3] * x + m[7] * y + m[15], X = m[0] * x + m[4] * y + m[12], k = Math.hypot(m[0], m[4]) * r, w = Math.hypot(m[3], m[7]) * r;
      return W - w < this.reach * END && W + w > 0 && Math.abs(X) < W + w + k;
    });
    if (!seen.length) return;
    this.use(name, extra); gl.bindVertexArray(this.v.shapes);
    const { u } = (this.style && this.own?.[name]) ?? this.p[name];   // the same program as in use()
    for (const f of seen) {
      gl.uniform4f(u.uMid, ...f.at, f.high, f.whole); if (u.uLook) gl.uniform4ui(u.uLook, f.kinds[0] | f.kinds[1] << 8, f.venue, 0, 0);
      gl.uniform1f(u.uDown, f.lead < 0 || f.whole === 1 ? 1 : this.sunk(f.lead ?? 0));
      if (u.uEye) gl.uniform3f(u.uEye, (this.eye[0] - f.at[0]) / 4, (this.eye[1] - f.at[1]) / 4, this.eye[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b.shapeAt); gl.vertexAttribIPointer(0, 4, gl.SHORT, 8, f.first * 8);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b.shapeFace); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 4, f.first * 4); gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_BYTE, 4, f.first * 4 + 3);   // the shadows don't use these, but WebGL wants every list to be there
      gl.drawElements(gl.TRIANGLES, f.count, gl.UNSIGNED_SHORT, f.start * 2);
    }
  }
  plan() {
    const zoom = this.map.getZoom();
    this.short = new Float32Array(this.m);
    this.grow = Math.min(1, Math.max(0, (zoom - 14.2) / 0.8));   // trees grow as you come closer
    this.reach = Math.max(this.focus, 520 * 2 ** zoom / 78271.517);
    this.runs = this.seen = this.visible(this.info.solidStarts, this.reach * END);
    const [x, y] = this.at, [w, h] = this.townSize;
    this.nearby = (x > 0 && y > 0 && x < w && y < h) || this.visible(this.info.solidStarts, this.reach * 2.6).length > 0;   // for map.js: only when nothing of this town is near, the map's own plain buildings may stand
    this.woods = this.grow ? this.visible(this.info.treeStarts, this.reach * LAST_TREE) : [];
    this.shade = this.shadows ? between(13.6, 14.6, zoom) : 0;   // shadows come in slowly too
  }
  tables() {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, this.kinds);
    if (!this.dyed) { this.dyed = true; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.dyes); }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.low); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.wood); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.hood); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.solids);
  }
  // Runs before the frame: shadows go into a picture first, so where two overlap it doesn't get darker twice.
  prerender(gl, args) {
    this.aim(args);
    if (this.data && !this.groups) { this.group(); this.map.triggerRepaint(); return; }   // one step per picture, so the page doesn't freeze
    if (this.data && !this.v && !this.ready()) { this.map.triggerRepaint(); return; }
    if (this.data && !this.v) try { this.build(); } catch (e) { this.data = null; console.warn('The 3D town did not load', e); }   // then the plain buildings stay
    if (!this.v || !this.look) return;
    if (this.reading) this.read();
    if (this.wet && !this.wet.poured) this.pour();
    this.plan(); this.makeWay(performance.now());
    if (this.style) {
      if (!this.own) try { this.dress(); } catch (e) { this.problem = e.message; console.error(e.message); this.style = null; return; }
      this.now = this.moment(); this.style.before?.(this, gl, this.now);
      gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (!this.pinned && (this.now.open < 1 || this.style.alive)) this.map.triggerRepaint();
      return;
    }
    this.cast();
  }
  // Everything that stands up, laid flat on the ground away from the sun, as a picture (this.picture, half as wide and high as the screen). A look may call this in before(), with its own direction in steps of 25 cm per metre of height.
  cast(way = [0.62 / 0.25 * (this.look.night ? 0.25 : 1), 0.5 / 0.25 * (this.look.night ? 0.25 : 1)]) {
    const { gl } = this;
    const w = Math.max(1, gl.drawingBufferWidth >> 1), h = Math.max(1, gl.drawingBufferHeight >> 1);
    if (this.size[0] !== w || this.size[1] !== h) { gl.bindTexture(gl.TEXTURE_2D, this.picture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this.size = [w, h]; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.picture, 0);
    gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.shade) {
      const cast = { uCast: ['uniform2f', ...way] };
      this.tables();
      this.use('wallShade', cast); this.walls(this.runs);
      this.use('roofShade', cast); this.roofs(this.runs);
      this.shapes('shapeShade', cast);
      if (this.woods.length) { this.use('treeShade', cast); this.trees(this.woods); }
    }
    gl.bindVertexArray(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  render(gl, args) {
    if (!this.v || !this.look) return;
    if (!this.runs) this.plan();
    const { look } = this;
    if (this.style) {
      if (!this.own || !this.now) return;
      gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); this.tables();
      this.style.draw(this, gl, this.now); gl.depthMask(true); gl.colorMask(true, true, true, true); gl.bindVertexArray(null); this.runs = null; return;
    }
    gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.bindVertexArray(this.v.none);
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    this.tables(); gl.bindTexture(gl.TEXTURE_2D, this.picture);
    this.use('lay', { uFloor: ['uniform4f', ...look.leaf[0].slice(0, 3).map(c => c * (look.night ? 0.55 : 0.72)), look.night ? 0.6 : 0.62], uPicture: ['uniform1i', 0], uDark: ['uniform4f', ...look.dark.slice(0, 3), look.dark[3] * this.shade], uPixel: ['uniform2f', 1 / this.size[0], 1 / this.size[1]], uGround: ['uniformMatrix3fv', false, this.ground()], uMid: ['uniform2f', ...this.at] });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.ring) {
      this.use('ring', { uAt: ['uniform4f', ...this.ring.at, 0, 520], uTime: ['uniform1f', this.ring.time], uStrong: ['uniform1f', this.ring.strong] });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    this.tables();
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);   // walls that face away can't be seen
    this.use('wall', { uGlass: ['uniform4fv', look.glass], uLamp: ['uniform4fv', look.lamp], uNight: ['uniform1f', look.night ? 1 : 0], uEdge: ['uniform4fv', look.edge] });
    this.walls(this.runs);
    gl.disable(gl.CULL_FACE);
    this.use('roof'); this.roofs(this.runs);
    this.use('box'); this.boxes(this.runs);
    const leaf = { uLeaf: ['uniform3fv', look.leaf.flatMap(c => c.slice(0, 3))] };
    this.shapes('shape', { ...leaf, uGlass: ['uniform4fv', look.glass], uLamp: ['uniform4fv', look.lamp], uNight: ['uniform1f', look.night ? 1 : 0] });
    if (this.woods.length) { this.use('tree', leaf); this.trees(this.woods); }
    if (this.beams.length) {
      gl.enable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(this.v.none);
      for (const b of this.beams) {
        this.use('beam', { uAt: ['uniform4f', ...b.at, this.rise(b.high, ...b.at), b.tall ?? 260], uSize: ['uniform2f', 26 / gl.canvas.clientWidth, 0], uStrong: ['uniform1f', b.strong] });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    if (this.wet?.runs.length) {
      const pixel = 78271.517 / 2 ** this.map.getZoom(), long = Math.max(11, pixel * 11), share = Math.min(1, 4 ** (this.map.getZoom() - 15.6));   // seen from high up: fewer, bigger streaks
      gl.enable(gl.BLEND); gl.depthMask(false); gl.bindVertexArray(this.v.rain); gl.bindBuffer(gl.ARRAY_BUFFER, this.b.rain);
      this.use('rain', { uShape: ['uniform3f', long, long * 9, 0.7], uScreen: ['uniform2f', gl.canvas.clientWidth / 2, gl.canvas.clientHeight / 2], uRain: ['uniform4fv', look.rain] });
      for (const [from, n] of this.wet.runs) { gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, false, 0, from * 6); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(n, Math.max(90, Math.round(n * share)))); }
    }
    gl.depthMask(true); gl.bindVertexArray(null);
    this.runs = null;
  }
  // The same sums as in the shaders, for putting names in the right place.
  rise(h, x, y) {
    if (!this.v) return 0;   // no buildings yet, so everything stands on the ground
    const s = this.under(x, y); h = this.press(h);
    return h * (s < 0 ? this.lower(x, y) : this.sunk(s));
  }
  press(h) { return h < 40 ? h : 40 + (h - 40) * this.tall; }
  sunk(s) { const g = this.groups; return Math.min(this.lower(g[s * 4], g[s * 4 + 1]), this.duck[s] / 255); }
  lower(x, y) { const m = this.m; return 1 - (1 - this.lowest) * (1 - between(FROM, TO, (m[3] * x + m[7] * y + m[15]) / this.focus)) * this.sink; }
  // The building at a spot, looked up once. -1: none.
  under(x, y) {
    const key = x * 70000 + y; let best = this.found.get(key);
    if (best !== undefined) return best;
    const { cell, cols, rows, solidStarts: starts } = this.info, { label, groups: g } = this, c = x / cell | 0, r = y / cell | 0; let least = 1e9; best = -1;
    for (let j = Math.max(0, r - 1); j <= Math.min(rows - 1, r + 1); j++) for (let i = Math.max(0, c - 1); i <= Math.min(cols - 1, c + 1); i++) for (let s = starts[j * cols + i]; s < starts[j * cols + i + 1]; s++) {
      const near = Math.abs(label[s * 3] - x) + Math.abs(label[s * 3 + 1] - y);
      if (near < 8 && near - 100 < least) { least = near - 100; best = s; continue; }   // exactly in its middle
      const X = x - g[s * 4], Y = y - g[s * 4 + 1], size = g[s * 4 + 2], long = (size >> 6 & 63) * 12, wide = (size & 63) * 12;
      if (long * wide >= least || Math.abs(X) + Math.abs(Y) > (long + wide) * 1.42) continue;
      const turn = (size >> 12) * Math.PI / 16, C = Math.cos(turn), E = Math.sin(turn);
      if (Math.abs(X * C + Y * E) <= long && Math.abs(Y * C - X * E) <= wide) { least = long * wide; best = s; }   // the smallest one around it
    }
    this.found.set(key, best);
    return best;
  }
  project(x, y, z, w, h) {
    const m = this.m, W = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / W * w / 2 + w / 2, h / 2 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / W * h / 2, W];
  }
  // The other way round: which spot, this high up, is at a point on the screen?
  below(px, py, z, w, h) {
    const m = this.m, u = px / w * 2 - 1, v = 1 - py / h * 2, W = m[11] * z + m[15], a = m[0] - u * m[3], b = m[4] - u * m[7], c = m[1] - v * m[3], d = m[5] - v * m[7], e = u * W - m[8] * z - m[12], f = v * W - m[9] * z - m[13], size = a * d - b * c;
    return [(e * d - b * f) / size, (a * f - e * c) / size];
  }
  // Is a spot within the walls of this building? A building can be a few blocks that stand on each other, all with the same middle.
  owns(s, x, y) {
    const { label, count, firstCorner, mate, lead, data: { corners } } = this;
    for (let i = s - (lead[s] || 0) & 65535; i >= 0; i = mate[i]) {
      if (label[i * 3] !== label[s * 3] || label[i * 3 + 1] !== label[s * 3 + 1]) continue;
      let odd = false;
      for (let q = firstCorner[i] * 4, end = q + count[i] * 4; q < end; q += 4) { const ay = corners[q + 1], by = corners[q + 5]; if (ay > y !== by > y && x < (corners[q + 4] - corners[q]) * (y - ay) / (by - ay) + corners[q]) odd = !odd; }
      if (odd) return true;
    }
    return false;
  }
}
