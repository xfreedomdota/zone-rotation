// An EXAMPLE look, to copy from. It shows every part a look can have, each as short as possible. Not one of the mock-ups.
import { GLSL, HEIGHT, SOLID, GROUP, EDGE, PAINT, LIGHT, FORM, FULL, COMMON, BEAM } from '../base.js?v=701b8a66';

// Walls: every wall is one flat piece, drawn many times. aCorner.x runs from 0 to 1 along it, aCorner.y from foot (0) to top (1).
const WALL = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${EDGE}${PAINT}${LIGHT}
out vec4 vColor; out vec4 vAt; flat out float vLong;   // vAt: metres along the wall, metres above the ground, metres below the top, how far away
void main() {
  Solid s = solid(aFrom.z);
  if (!wall(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }   // not a wall you could ever see
  vec2 a = vec2(aFrom.xy), b = vec2(aTo.xy), along = b - a;
  float down = sunk(s, aFrom.z), foot = press(s.foot) * down, high = press(s.top) * down, z = mix(foot, high, aCorner.y);   // press and sunk: towers are shown lower than they are, and make way for what you look at. Always use both
  gl_Position = uMatrix * vec4(mix(a, b, aCorner.x), z, 1.);
  vLong = length(along) * .25; vAt = vec4(aCorner.x * vLong, z, high - z, gl_Position.w);
  vColor = paint(s.look, s.mid); vColor.rgb *= shine(vec3(normalize(vec2(along.y, -along.x)), 0.));   // paint: the plain colour, a kind of place's own colour (vColor.a: how much of it), or yellow when an event is on there
}`, `${GLSL} in vec4 vColor; in vec4 vAt; flat in float vLong; uniform vec4 uEdge; out vec4 color;
float line(float d, float wide) { float w = fwidth(d); return 1. - smoothstep(wide * w, (wide + 1.) * w, d); }   // a line that stays equally thin on the screen, wide in pixels
void main() {
  float edge = max(line(vAt.z, 1.2), max(line(vAt.x, .8), line(vLong - vAt.x, .8)) * .5);
  color = vec4(mix(vColor.rgb, uEdge.rgb, edge * uEdge.a), 1.);
}`];
const ROOF = [`${GLSL}${HEIGHT}${SOLID}${GROUP}${PAINT}
layout(location=0) in uvec4 aCorner; out vec4 vColor;
void main() {
  Solid s = solid(aCorner.z); if (!shown(s)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  gl_Position = uMatrix * vec4(vec2(aCorner.xy), press(s.top + float(aCorner.w & 8191u) * .1) * sunk(s, aCorner.z), 1.); vColor = paint(s.look, s.mid);
}`, `${GLSL} in vec4 vColor; out vec4 color; void main() { color = vec4(vColor.rgb * 1.05, 1.); }`];
// Landmarks with their own shape (Flyer, stadiums, Merlion...). aFace: which way a triangle faces, aStuff: what it's made of, see SHAPE in base.js.
const SHAPE = [`${GLSL}${HEIGHT}${FORM}${PAINT}${LIGHT} layout(location=1) in vec4 aFace; layout(location=2) in uint aStuff; uniform uvec4 uLook; out vec3 vColor;
void main() { vec3 p = form(); gl_Position = uMatrix * vec4(uMid.xy + p.xy * 4., p.z, 1.); vColor = paint(uLook, uMid.xy).rgb * shine(normalize(aFace.xyz)); }`, `${GLSL} in vec3 vColor; out vec4 color; void main() { color = vec4(vColor, 1.); }`];
// The ground, painted by rule. uMask: red = roads (.5 small, 1 main), blue = highways, green = water (1), parks (.35), woods (.6). All of it from what the map drew just before.
const GROUND = [FULL, `${GLSL}${COMMON} in vec2 vAt; in vec3 vRay; uniform float uFocus; uniform vec4 uHaze; out vec4 color;
void main() {
  if (vRay.z * uFocus < .02) { color = vec4(uHaze.rgb, 1.); return; }   // above the horizon
  float far = 1. / vRay.z; vec2 at = uHere + vRay.xy * far;   // which spot of the ground this is, in steps of 25 cm
  vec3 m = texture(uMask, vAt).rgb, land = mix(vec3(.93), vec3(.07, .1, .13), uNight), c = land;
  vec2 g = at / 400., w = fwidth(g), l = abs(fract(g - .5) - .5) / w;   // a grid of 100 metres
  c = mix(c, mix(vec3(.75), vec3(.16, .22, .28), uNight), (1. - min(min(l.x, l.y), 1.)) * .7);
  c = mix(c, mix(vec3(.62, .78, .88), vec3(.05, .14, .22), uNight), smoothstep(.75, 1., m.g));
  c = mix(c, mix(vec3(1.), vec3(.3, .38, .45), uNight), smoothstep(.1, .45, m.r));
  c = mix(c, mix(vec3(.5), vec3(.55, .6, .65), uNight), smoothstep(.45, .9, m.b));
  color = vec4(mix(c, uHaze.rgb, smoothstep(2., 4.5, far / uFocus)), 1.);
}`];

export default {
  id: 'plain', name: 'Example',
  masks: true,        // the ground comes as marks instead of colours, and ground() paints it
  opening: 0,         // how long its opening moment lasts, in ms (uOpen then runs from 0 to 1). 0: none
  alive: false,       // true: draw all the time (30 times a second), for something that moves. Costs battery
  leaves: [],         // layers of the map it doesn't want: 'arrows', 'area', 'area-edge', 'tunnel'
  map: {},            // changes to layers over the ground, like { area: { 'fill-opacity': 0.3 } }
  ink: {              // colours by name, over the standard ones in map.css (names on the map use --pill, --pill-ink, --name, --name-halo and the kinds --club, --bar, ...)
    day: { '--building': '#f4f6f8', '--roofline': '#33485a', '--haze': '#dfe6eaff' },
    night: { '--building': '#22303a', '--roofline': '#9cc3e0', '--haze': '#0b1118ff' },
  },
  programs: { ground: GROUND, wall: WALL, roof: ROOF, shape: SHAPE },
  prepare(town, gl) {},             // once, for things of your own: extra shapes, pictures
  before(town, gl, now) {},         // before each picture: draw into a sheet() of your own here, or town.cast() for shadows. now: { night, time, open, w, h, zoom }
  ground(town, gl, now) { town.use('ground'); town.full(); },
  draw(town, gl, now) {             // everything that stands up. Depth is on, blending is off
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);   // walls that face away
    town.use('wall'); town.walls(town.runs);
    gl.disable(gl.CULL_FACE);
    town.use('roof'); town.roofs(town.runs);
    town.shapes('shape');
    town.beam();                    // the yellow light over events
  },
};
