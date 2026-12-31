// The map: ground and roads (MapLibre with free OpenFreeMap tiles), the 3D town (town3d.js), the names (labels.js)
// and the camera, which follows you like a car's navigation: tilted, looking the way you drive.
import { Town, hex } from './town3d.js?v=ee58594d';
import { Labels, rounded, smallest, EXPRESSWAYS } from './labels.js?v=ee58594d';
import { cutOut } from './edge.js?v=ee58594d';
import { KINDS, isOpen, keepTrying, openNow, weekMinute } from './screen-logic.js?v=ee58594d';

const HOLD = 30000;                     // after a touch, the map waits this long before it follows you again
const START = { lng: 103.8545, lat: 1.2895 };   // Marina Bay, until the phone knows where you are
const OPENING = { center: [START.lng, START.lat], zoom: 15.2, pitch: 58, bearing: -24 };   // what you see first
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const angle = wider => 2 * Math.atan(wider / 3) * 180 / Math.PI;   // the map's lens in degrees. 1 is MapLibre's usual one
const wait = ms => new Promise(r => setTimeout(r, ms));
const smooth = x => x * x * (3 - 2 * x);
const nothing = { type: 'FeatureCollection', features: [] };

/* ---------- ground and roads ---------- */

const PX = 78271.517;   // metres per pixel at zoom 0, so roads can be drawn at their real width
const cls = (...c) => ['match', ['get', 'class'], c, true, false];
const not = (k, v) => ['!=', ['get', k], v];
// A line that is `m` metres wide up close, and never thinner than `min` pixels.
const wide = (m, min, extra = 0) => {
  const link = v => ['case', ['==', ['get', 'ramp'], 1], v * 0.62, v];
  return ['interpolate', ['exponential', 2], ['zoom'], 11, link(min * 0.5 + extra * 0.4), 14, link(Math.max(min, m * 2 ** 14 / PX) + extra * 0.7), 20, link(m * 2 ** 20 / PX + extra * 3)];
};
const ROADS = [   // [name, classes, real width in metres, thinnest line, edge colour, fill colour, from zoom]
  ['service', ['service'], 4.5, 0.6, '--road-edge', '--road', 14.6],
  ['minor', ['minor', 'busway', 'raceway'], 7.5, 1, '--road-edge', '--road', 13],
  ['tertiary', ['tertiary'], 9.5, 1.6, '--road-edge', '--road', 12],
  ['main', ['primary', 'secondary'], 12, 2.4, '--road-edge', '--road', 10],
  ['highway', ['motorway', 'trunk'], 14, 3, '--highway-edge', '--highway', 9],
];
const name = ['coalesce', ['get', 'name:en'], ['get', 'name']];

function layers(c) {
  const town = l => ({ source: 'town', 'source-layer': l }), line = { 'line-cap': 'round', 'line-join': 'round' };
  const fill = (id, layer, filter, color) => ({ id, type: 'fill', ...town(layer), ...(filter ? { filter } : {}), paint: { 'fill-color': c(color) } });
  const road = ['transportation', ['all', not('brunnel', 'tunnel')]];
  const press = h => ['case', ['>', h, 40], ['+', 40, ['*', 0.45, ['-', h, 40]]], h];   // like in our town: above 40 metres, less than half of the height is shown, so towers don't hide the roads
  const text = { 'text-font': ['Noto Sans Bold'], 'text-max-angle': 40, 'text-padding': 6 }, halo = { 'text-color': c('--name'), 'text-halo-color': c('--name-halo'), 'text-halo-width': 1.6 };
  return [
    { id: 'land', type: 'background', paint: { 'background-color': c('--land') } },
    fill('sand', 'landcover', cls('sand'), '--sand'),
    fill('grass', 'landcover', cls('grass', 'farmland', 'wetland'), '--park'),
    fill('park', 'park', null, '--park'),
    fill('gardens', 'landuse', cls('cemetery', 'garden', 'playground', 'zoo', 'theme_park'), '--park'),
    fill('wood', 'landcover', cls('wood'), '--wood'),
    fill('pitch', 'landuse', cls('pitch', 'track', 'stadium'), '--pitch'),
    fill('water', 'water', not('brunnel', 'tunnel'), '--water'),
    { id: 'canal', type: 'line', ...town('waterway'), filter: not('brunnel', 'tunnel'), layout: line, paint: { 'line-color': c('--water'), 'line-width': wide(8, 1) } },
    { id: 'tunnel', type: 'line', ...town('transportation'), filter: ['all', ['==', ['get', 'brunnel'], 'tunnel'], cls('motorway', 'trunk', 'primary', 'secondary')], layout: { 'line-join': 'round' }, paint: { 'line-color': c('--highway'), 'line-width': wide(9, 1.4), 'line-dasharray': [1.2, 1.2], 'line-opacity': 0.45 } },
    ...ROADS.map(([id, classes, m, min, edge, , from]) => ({ id: `${id}-edge`, type: 'line', ...town(road[0]), minzoom: from, filter: [...road[1], cls(...classes)], layout: line, paint: { 'line-color': c(edge), 'line-width': wide(m, min, 1.6) } })),
    ...ROADS.map(([id, classes, m, min, , color, from]) => ({ id, type: 'line', ...town(road[0]), minzoom: from, filter: [...road[1], cls(...classes)], layout: line, paint: { 'line-color': c(color), 'line-width': wide(m, min) } })),
    { id: 'lanes', type: 'line', ...town(road[0]), minzoom: 15.6, filter: [...road[1], cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary'), not('ramp', 1)], paint: { 'line-color': c('--lane'), 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 0.7, 19, 5], 'line-dasharray': [5, 7] } },
    { id: 'rain', type: 'fill', source: 'rain', paint: { 'fill-color': c('--rain'), 'fill-opacity': 0.13 } },
    { id: 'area', type: 'fill', source: 'areas', paint: { 'fill-color': c('--event'), 'fill-opacity': 0.16 } },
    { id: 'area-edge', type: 'line', source: 'areas', layout: line, paint: { 'line-color': c('--event'), 'line-width': 3 } },
    // Planned road closures: solid is closed now, dashed closes soon.
    { id: 'closed-later', type: 'line', source: 'closed', filter: ['!', ['get', 'on']], paint: { 'line-color': c('--trouble'), 'line-width': wide(6, 2), 'line-dasharray': [2, 1.6] } },
    { id: 'closed', type: 'line', source: 'closed', filter: ['get', 'on'], layout: line, paint: { 'line-color': c('--trouble'), 'line-width': wide(12, 3) } },
    { id: 'arrows', type: 'symbol', ...town(road[0]), minzoom: 15.4, filter: [...road[1], ['==', ['get', 'oneway'], 1], cls('primary', 'secondary', 'tertiary', 'minor')], layout: { 'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-image': 'arrow', 'icon-size': 0.5, 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': 0.9 } },
    // The map's own names are only a spare, for when ours don't load: see spare().
    { id: 'small-names', type: 'symbol', ...town('transportation_name'), minzoom: 15.2, filter: cls('minor', 'service'), layout: { visibility: 'none', ...text, 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': name, 'text-size': 12, 'text-pitch-alignment': 'viewport' }, paint: halo },
    { id: 'names', type: 'symbol', ...town('transportation_name'), minzoom: 13.4, filter: cls('primary', 'secondary', 'tertiary', 'trunk'), layout: { visibility: 'none', ...text, 'symbol-placement': 'line', 'symbol-spacing': 340, 'text-field': name, 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 16, 13.5], 'text-pitch-alignment': 'viewport' }, paint: halo },
    { id: 'expressways', type: 'symbol', ...town('transportation_name'), minzoom: 10, filter: ['match', ['get', 'ref'], EXPRESSWAYS, true, false], layout: { visibility: 'none', ...text, 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'ref'], 'text-size': 12, 'text-rotation-alignment': 'viewport', 'icon-image': 'shield', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 5, 1, 5], 'icon-rotation-alignment': 'viewport' }, paint: { 'text-color': '#fff' } },
    // The 3D town goes in here, right below this one.
    // Plain buildings from the map tiles: outside the town box (the Expo, or on the way home), and until the 3D town is here.
    { id: 'elsewhere', type: 'fill-extrusion', ...town('building'), minzoom: 14, paint: { 'fill-extrusion-color': c('--building'), 'fill-extrusion-height': press(['coalesce', ['get', 'render_height'], 8]), 'fill-extrusion-base': press(['coalesce', ['get', 'render_min_height'], 0]), 'fill-extrusion-opacity': 0.92 } },
    { id: 'districts', type: 'symbol', ...town('place'), minzoom: 10, maxzoom: 14.6, filter: cls('suburb', 'quarter'), layout: { visibility: 'none', 'text-field': name, 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-padding': 14 }, paint: { 'text-color': c('--name'), 'text-halo-color': c('--name-halo'), 'text-halo-width': 1.8, 'text-opacity': 0.9 } },
  ];
}

// The two small drawings on the roads: the one-way arrow and the badge behind an expressway's name.
function pictures(map, c) {
  const draw = (w, h, f) => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.canvas.width = w; x.canvas.height = h; f(x); return x.getImageData(0, 0, w, h); };
  const put = (id, image, options) => { if (map.hasImage(id)) map.removeImage(id); map.addImage(id, image, options); };
  put('arrow', draw(44, 24, x => { x.strokeStyle = c('--arrow'); x.lineWidth = 5; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(4, 12); x.lineTo(38, 12); x.moveTo(29, 4); x.lineTo(39, 12); x.lineTo(29, 20); x.stroke(); }), { pixelRatio: 2 });
  put('shield', draw(40, 32, x => { x.fillStyle = '#4b5661'; x.beginPath(); rounded(x, 1, 1, 38, 30, 8); x.fill(); x.strokeStyle = '#ffffffb0'; x.lineWidth = 2; x.stroke(); }), { pixelRatio: 2, stretchX: [[12, 28]], stretchY: [[10, 22]], content: [6, 4, 34, 28] });
}

// For a look with masks: true the ground isn't drawn in colours but in marks, and the look paints it itself, see base.js.
const MARKS = { land: '#000000', sand: '#003300', grass: '#005900', park: '#005900', gardens: '#005900', wood: '#009900', pitch: '#006b00', water: '#00ff00', canal: '#00ff00', tunnel: '#0000ff', service: '#800000', minor: '#800000', tertiary: '#ff0000', main: '#ff0000', highway: '#0000ff' };
const paintOf = (l, masks) => masks && MARKS[l.id] ? Object.fromEntries(Object.entries(l.paint).map(([k, v]) => [k, /color/.test(k) ? MARKS[l.id] : v])) : l.paint;
const unseen = (id, look) => /^(elsewhere)$/.test(id) && !!look || !!look?.masks && /-edge$|^lanes$/.test(id) && id !== 'area-edge' || !!look?.leaves?.includes(id);   // what a look doesn't want to see

/* ---------- the map ---------- */

export async function setupMap(box, places = [], hooks = {}, { ground = null } = {}) {   // ground: the folder with our own ground, for a page that can't load the free one from OpenFreeMap
  const lib = window.maplibregl;
  if (!lib) return null;
  const css = () => { const s = getComputedStyle(document.documentElement); return n => s.getPropertyValue(n).trim(); };
  let c = css(), map;
  // Our own ground: its tiles are packed in two files: the town, and what you see around it or from very far away. The second one is only fetched once you look there.
  const read = (file, how) => keepTrying(async () => { const r = await fetch(new URL(file, ground)); if (!r.ok) throw new Error(r.status); return r[how](); });
  const index = ground && read('index.json', 'json'), packs = [];
  lib.addProtocol('ground', async ({ url }) => {
    const at = (await index)[url.slice('ground://'.length)];
    if (!at) return { data: new ArrayBuffer(0) };
    const pack = await (packs[at[0]] ??= read(at[0] ? 'far.bin' : 'near.bin', 'arrayBuffer'));
    return { data: pack.slice(at[1], at[1] + at[2]) };
  });
  try {
    map = new lib.Map({
      container: box, ...OPENING, maxPitch: 72, minZoom: 10.5, maxZoom: 19, pixelRatio: Math.min(2, window.devicePixelRatio || 1),
      canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' }, attributionControl: false, fadeDuration: 300, dragRotate: true, maxBounds: [[103.55, 1.13], [104.15, 1.52]],
      style: { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: { town: ground ? { type: 'vector', tiles: ['ground://{z}/{x}/{y}'], minzoom: 10, maxzoom: 14 } : { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }, areas: { type: 'geojson', data: nothing }, rain: { type: 'geojson', data: nothing }, closed: { type: 'geojson', data: nothing } }, layers: layers(c) },
    });
  } catch { return null; }   // no 3D graphics on this phone
  await new Promise(ok => { if (map.isStyleLoaded()) ok(); else map.once('styledata', ok); });
  pictures(map, c);
  // With a wide lens MapLibre shows less detail in the distance, and works all the roads out again. Ours only gets wide while the list slides, see lens(), so it does here
  // what it does with its usual lens: the same detail everywhere, and less in the distance only when the map is tilted by more than 60 degrees.
  function steady() {
    map.setSourceTileLodParams(9.314, 3, 'town');   // its own usual numbers
    const ground = map.getSource('town'), detail = ground.calculateTileZoom;
    ground.calculateTileZoom = (zoom, flat, high, middle) => map.getPitch() > 60 ? detail(zoom, flat, high, middle, angle(1)) : zoom;
  }
  steady();
  // While street names fade in or out, MapLibre wants to draw every time the screen refreshes, 60 to 120 times a second. 30 is enough and keeps the phone cool.
  // Only when you move the map yourself, or it flies, it draws as fast as it can.
  const paint = map.triggerRepaint.bind(map); let asked = 0, soon = 0, gliding = 0;
  map.triggerRepaint = () => {
    const left = map.isMoving() || gliding ? 0 : 30 - (performance.now() - asked);
    if (left > 0) { soon ||= setTimeout(() => { soon = 0; map.triggerRepaint(); }, left); return; }
    asked = performance.now(); paint();
  };

  // A piece of the ground that didn't load (a tunnel, a weak signal) is asked for again after ten seconds, or as soon as the phone is back online.
  let missing = [], again = 0;
  function retry() {
    clearTimeout(again); again = 0;
    if (lost) return;   // everything is asked for again anyway when the graphics come back
    const ground = map.getSource('town'), tiles = missing; missing = [];
    if (tiles.includes(null)) ground.setUrl(ground.url);   // the list of tiles itself didn't load
    else if (tiles.length) map.refreshTiles('town', tiles);
  }
  map.on('error', e => { if (e.sourceId !== 'town') return; missing.push(e.tile?.tileID.canonical ?? null); again ||= setTimeout(retry, 10000); });
  window.addEventListener('online', retry);

  // The 3D town. town.json (small) says where everything is, so names and your arrow can already show.
  // The buildings are a file of 4 MB and come last: on a slow line they'd hold up the roads.
  let town = null, labels = null, info = null, spots = [];
  const get = (file, how) => keepTrying(async () => { const r = await fetch(new URL(`town/${file}`, import.meta.url), { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r[how](); });
  // When our own names aren't there after 15 seconds, the map's names help out. They leave as soon as ours arrive.
  let helping = false;
  const spare = on => { helping = on; if (!lost) for (const id of ['small-names', 'names', 'expressways', 'districts']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); }, late = setTimeout(spare, 15000, true);
  async function openTown() {
    info = await get('town.json', 'json');
    town = new Town(info); labels = new Labels(box, map, town);
    Object.assign(city, { town, labels });
    if (!lost) { map.addLayer(town, 'elsewhere'); map.addLayer(town.carpet, 'rain'); }
    themed = ''; setPlaces(places); tell(); start(); nameStreets().catch(e => console.warn('Our street names did not load', e));
    await Promise.race([new Promise(ok => map.once('idle', ok)), wait(10000)]);
    town.load(await get('town.bin', 'arrayBuffer'));
    map.on('render', function drawn() { if (town.seen) { map.off('render', drawn); onlyAround(); } });
    show();
  }
  function setPlaces(list) {
    places = list;
    if (!town) return;
    spots = list.map((p, i) => { const [x, y] = town.steps(...p.at); return { ...p, ...(p.short && { no: undefined }), id: `p${i}`, text: p.short ?? p.name, x, y, lng: p.at[0], lat: p.at[1] }; });
    show();
  }
  // Until our town is drawn, the map's own plain buildings stand everywhere. Then they fade out, and come back around our town only.
  function onlyAround() {
    if (look) return map.setLayoutProperty('elsewhere', 'visibility', 'none');
    const see = much => map.setPaintProperty('elsewhere', 'fill-extrusion-opacity', much);
    cutOut(lib, map, info.box, info.also); see(0);
    map.on('sourcedata', function back(e) { if (e.sourceId === 'town' && e.isSourceLoaded) { map.off('sourcedata', back); see(0.92); } });
  }
  // The map's own names lie under our buildings and labels, and stop at the edge of the picture, which would cut them in half. So they stay off, and labels.js puts them where you can read all of it.
  // For our town the places are worked out already (town/streets.json). For the streets around it, which come with the map, that happens here, as soon as you're close enough to see them.
  async function nameStreets() {
    const [w, s, e, n] = info.box, read = (sourceLayer, filter) => map.querySourceFeatures('town', { sourceLayer, filter }), RANK = { trunk: 0, primary: 0, secondary: 0, tertiary: 1, minor: 2, service: 3 };
    labels.know(await get('streets.json', 'json')); clearTimeout(late); spare(false);
    let last = 0, tiles = 0, known = '';
    const look = () => {
      const { lng, lat } = map.getCenter(), zoom = map.getZoom(), least = smallest(zoom), far = zoom < 14.7, near = Math.min(lng - w, e - lng, lat - s, n - lat) < 0.007 * 2 ** Math.max(0, 16 - zoom);   // 800 metres from close by, and further when you see more
      const key = [near, least, far, zoom | 0, Math.round(lng * 100), Math.round(lat * 100), tiles].join();
      if (key === known || map.isMoving() && performance.now() - last < 1000) return;
      known = key; last = performance.now();
      if (far) labels.areas = [...new Map(read('place', cls('suburb', 'quarter')).map(f => [f.properties['name:en'] ?? f.properties.name, f.geometry.coordinates]))].map(([text, at]) => { const [x, y] = town.steps(...at); return { id: `area ${text}`, text, x, y }; });
      labels.beyond(near ? read('transportation_name').flatMap(({ properties: p, geometry: g }) => {
        const sign = EXPRESSWAYS.includes(p.ref), text = sign ? p.ref : p['name:en'] ?? p.name, rank = sign ? 0 : RANK[p.class];
        return text && (sign || rank <= least) && /Line/.test(g.type) ? (g.type === 'LineString' ? [g.coordinates] : g.coordinates).map(line => ({ text, rank, line: line.map(at => town.steps(...at)) })) : [];
      }) : []);
    };
    map.on('sourcedata', e => { if (e.sourceId === 'town' && e.tile) tiles++; });
    map.on('move', look); map.on('idle', look); look();
  }
  // The phone may drop the page's graphics while it's in the background. MapLibre rebuilds its own layers; the town goes back in here.
  let lost = false, gone = 0;
  map.on('webglcontextlost', () => { lost = true; clearTimeout(gone); gone = setTimeout(() => hooks.gone?.(true), 10000); });
  map.on('webglcontextrestored', () => map.once('style.load', () => { lost = false; clearTimeout(gone); hooks.gone?.(false); pictures(map, c); steady(); if (town && !map.getLayer('town')) { map.addLayer(town, 'elsewhere'); map.addLayer(town.carpet, 'rain'); town.worn.clear(); town.sheets.clear(); town.seenMap = null; town.own = null; } spare(helping); themed = ''; show(); start(); }));
  let now = { events: [], roads: [], closed: [], rain: [], off: new Set(), night: false, at: Date.now() }, picked = null, themed = '';
  const city = { map, setPlaces, town: null, labels: null };   // the last two come with the town

  /* Colours */
  let look = null, worn = null;
  function theme() {
    c = css();
    const doors = info?.doors ?? [], minute = weekMinute(now.at), open = doors.map(([, times]) => isOpen({ open: times }, minute));   // a building only has its colour while a place in it is open
    const key = ['--land', '--building', '--club', '--event', '--pill', '--road', '--rain', '--bar', '--glass'].map(c).join() + now.night + [...now.off].join() + open.map(Number).join('') + (look?.id ?? '');
    if (key === themed) return;
    themed = key;
    const [r, g, b] = hex(c('--land')), dark = 0.3 * r + 0.6 * g + 0.1 * b < 0.35;   // a design may be dark all day
    for (const l of layers(c)) if (map.getLayer(l.id)) {
      for (const [k, v] of Object.entries(paintOf(l, look?.masks))) if (/color/.test(k) || look || worn) map.setPaintProperty(l.id, k, look?.map?.[l.id]?.[k] ?? v);
      if (!/names|expressways|districts/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', unseen(l.id, look) ? 'none' : 'visible');
    }
    worn = look;
    pictures(map, c);
    const plain = [0, 0, 0, 0], kinds = [plain, ...KINDS.map(k => [...hex(c(`--${k}`)).slice(0, 3), now.off.has(k) ? 0 : k === 'condo' ? 0.5 : k === 'landmark' ? 0.36 : 0.88])];
    town?.setColors(c, dark, [...kinds, ...doors.map(([k], i) => open[i] ? kinds[k] : plain)]);
    labels?.colors(c);
  }

  /* What's on the map: only what's going on or open right now. app.js picks the events. */
  function show(next = {}) {
    now = { ...now, ...next };
    if (lost) return;
    theme();
    const { events, roads, off } = now, wet = off.has('rain') ? [] : now.rain, seen = off.has('event') ? [] : events, items = [], areas = [];
    if (town) { town.lit.fill(0); town.beams = []; }
    for (const e of seen) {
      const v = info?.venues[e.place], at = v?.at ?? [e.lng, e.lat], ring = v?.shape ?? (!v && e.radius ? [circle(at, e.radius)] : null);
      if (ring) areas.push({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: ring.map(r => [[...r, r[0]]]) } });
      if (!town) continue;
      const [x, y] = town.steps(...at), high = v?.high ?? 0;
      if (v?.lit) town.lit[v.lit] = 1;
      town.beams.push({ at: [x, y], high, strong: 0.75 });
      items.push({ id: `e${e.id}`, kind: 'event', text: e.short ?? e.name, on: true, rank: 0, x, y, high, min: e.min, place: e.place, lng: at[0], lat: at[1], event: e });
    }
    map.getSource('areas')?.setData({ type: 'FeatureCollection', features: areas });
    map.getSource('rain')?.setData({ type: 'FeatureCollection', features: wet.map(z => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...z.shape, z.shape[0]]] } })) });
    map.getSource('closed')?.setData({ type: 'FeatureCollection', features: (off.has('road') ? [] : now.closed).map(({ line, on }) => ({ type: 'Feature', properties: { on }, geometry: { type: 'LineString', coordinates: line } })) });
    if (!labels) return;
    town.setRain(wet);
    for (const z of wet) { const [x, y] = town.steps(z.lng, z.lat); items.push({ id: `w${z.id}`, kind: 'rain', text: z.level === 'heavy' ? 'Heavy rain' : 'Rain', rank: 0, x, y, high: 60, lng: z.lng, lat: z.lat }); }
    if (!off.has('road')) for (const [i, r] of roads.entries()) { const [x, y] = town.steps(r.lng, r.lat); items.push({ id: `r${r.id ?? i}`, kind: 'road', text: r.name, rank: 0, x, y, high: 0, lng: r.lng, lat: r.lat }); }
    // A place where something is on keeps its own name too, unless the yellow label already says it, like Zouk at Zouk.
    const said = (e, p) => Math.hypot(e.x - p.x, e.y - p.y) < 800 && [e.text, e.event.name].some(t => t.toLowerCase().includes(p.name.toLowerCase())), yellow = items.filter(i => i.kind === 'event');
    for (const p of spots) if (!off.has(p.kind) && openNow(p, now.at) && !yellow.some(e => said(e, p))) items.push({ ...p, no: off.has('number') ? null : p.no });
    if (picked) {
      // The place you tapped may already have a label (an event sits on its venue's roof), then that one is highlighted.
      const [x, y] = town.steps(picked.lng, picked.lat), called = i => [i.text, i.event?.name].includes(picked.name), near = i => Math.hypot(i.x - x, i.y - y);
      const same = items.filter(i => called(i) && near(i) < 4000).sort((a, b) => near(a) - near(b))[0];
      if (same) same.picked = true; else if (picked.name) items.push({ id: 'picked', kind: picked.kind ?? 'landmark', text: picked.name, rank: 0, x, y, high: 0, picked: true, lng: picked.lng, lat: picked.lat });
    }
    labels.numbers = !off.has('number');
    room();
    labels.set(items);
    map.triggerRepaint();
  }
  // What covers the map: the list (its edge is --over or --over-right, --more is an iPhone's bar at the bottom), an iPhone's camera when it lies on its side (--over-left),
  // and the round buttons. Names and minute tags stay clear of them.
  function room() {
    if (!labels) return;
    const s = getComputedStyle(box), at = box.getBoundingClientRect();
    const over = name => parseFloat(s.getPropertyValue(name)) || 0, { w, h } = size(), part = goal ?? seen();
    labels.cover = { left: over('--over-left'), right: over('--over-right') + over('--more-right') + w - part.w, bottom: over('--over') + over('--more') + h - part.h };
    labels.buttons = [...box.parentElement.querySelectorAll('button')].map(b => b.getBoundingClientRect()).filter(r => r.width).map(r => ({ x: r.x - at.x - 4, y: r.y - at.y - 4, w: r.width + 8, h: r.height + 8 }));
    labels.later = 0;   // place them again with the next picture
  }
  const circle = ([lng, lat], m) => Array.from({ length: 48 }, (_, i) => [lng + Math.cos(i / 24 * Math.PI) * m / 111290, lat + Math.sin(i / 24 * Math.PI) * m / 110600]);

  /* Camera */
  let drawn = false;
  map.once('idle', () => { drawn = true; });
  let mode = 'near', tilted = true, following = true, busy = 0, back = 0, me = null, leg = null, turn = 0, close = 16.7, pace = 0, frame = 0, last = 0, fitted = 0, token = 0;
  const tell = () => { if (labels) labels.driving = following && tilted && mode === 'near'; hooks.state?.({ following, view: mode, tilt: tilted }); };
  // The part of the map you can see, in pixels from its top left corner. null: all of it. It's less only while the list slides over the map, see stretch().
  let win = null, goal = null;   // goal: where that is going to
  const size = () => ({ w: box.clientWidth, h: box.clientHeight }), seen = () => win ?? size();
  // How far the middle of the picture lies from the middle of the map. `top` moves it down: you sit low on the screen, so there's more road ahead of you to see.
  const inset = (top = 0) => { const { w, h } = size(), part = seen(); return { top: part.h * top, bottom: h - part.h, left: 0, right: w - part.w }; };
  const pad = () => inset(mode === 'near' && tilted ? 0.36 : 0);
  const where = t => { if (!leg) return null; const k = Math.min(1, (t - leg.from.t) / leg.ms); return { lng: leg.from.lng + (leg.to.lng - leg.from.lng) * k, lat: leg.from.lat + (leg.to.lat - leg.from.lat) * k, done: k === 1 }; };
  const shortest = d => ((d % 360) + 540) % 360 - 180;
  function camera(at) {
    if (mode === 'town') return townView();
    if (!me) return { ...OPENING, ...(tilted ? {} : { pitch: 0, bearing: 0 }), padding: inset() };
    return { center: [at.lng, at.lat], zoom: tilted ? close : 16, pitch: tilted ? 58 : 0, bearing: tilted ? turn : 0, padding: pad() };
  }
  const inTown = ([x, y]) => !info || x > info.box[0] - 0.01 && x < info.box[2] + 0.01 && y > info.box[1] - 0.01 && y < info.box[3] + 0.01;
  function townView() {
    const points = [...(me ? [[me.lng, me.lat]] : []), ...now.events.map(e => [e.lng, e.lat])].filter(inTown);
    if (points.length < 2) return { center: [103.8475, 1.2895], zoom: 13.2, pitch: tilted ? 40 : 0, bearing: 0, padding: inset() };
    const b = points.reduce((b, p) => b.extend(p), new lib.LngLatBounds(points[0], points[0])), fit = map.cameraForBounds(b, { padding: { top: 60, bottom: 44, left: 56, right: 72 }, maxZoom: 15 });
    return { center: fit.center, zoom: fit.zoom - (tilted ? 0.15 : 0), pitch: tilted ? 40 : 0, bearing: 0, padding: inset() };
  }
  // While a finger or the mouse button is down on the map, the camera waits. If it kept moving, every drag and pinch would be cut off.
  let pressed = 0;
  const pressing = () => pressed && performance.now() - pressed < 5000;
  map.getCanvasContainer().addEventListener('pointerdown', () => { pressed = performance.now(); }, true);
  for (const e of ['pointerup', 'pointercancel']) window.addEventListener(e, () => { pressed = 0; }, true);

  const start = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); } };
  // Moves you and the camera a little, 30 times a second at most to keep the phone cool. In "Whole town" you hardly move on the screen, so 4 times is enough.
  // Stops by itself when nothing changes.
  function step(t) {
    frame = 0;
    const dt = t - last;
    if (lost) return;
    if (dt < (mode === 'town' ? 240 : 30)) { frame = requestAnimationFrame(step); return; }
    last = t;
    const at = where(t);
    if (!at) return;
    const heading = me?.heading;
    if (labels) { const [x, y] = town.steps(at.lng, at.lat); labels.me = { x, y, heading }; town.me = [x, y]; }
    let still = at.done;
    if (following && !busy && !cut && !pressing() && mode === 'near') {
      const ease = 1 - Math.exp(-dt / 700), off_ = heading == null ? 0 : shortest(heading - turn), v = me?.speed ?? 0;
      pace = v > (pace > 1 ? 11 : 14) ? 2 : v > (pace ? 6 : 8) ? 1 : 0;   // from 30 and from 50 km/h you see a bit further. It comes closer again only once you're clearly slower, so the map doesn't go to and fro
      const goal = [16.7, 16.5, 16.2][pace];
      turn += off_ * ease; close += (goal - close) * ease * 0.6;
      still &&= Math.abs(off_) < 0.4 && Math.abs(goal - close) < 0.01;
      map.jumpTo(camera(at));
    } else {
      if (!map.isMoving()) labels?.draw();   // only your arrow moved
      if (mode === 'town' && following && !busy && !cut && !pressing() && t - fitted > 30000 && inTown([at.lng, at.lat]) && offScreen(at)) { fitted = t; settle(); }
    }
    if (!still) frame = requestAnimationFrame(step);
  }
  // Are you about to leave the part of the map that you can see?
  function offScreen(at) {
    const { x, y } = map.project([at.lng, at.lat]), { w, h } = size(), { left, right, bottom } = labels?.cover ?? inset();
    return x < left + 20 || y < 20 || x > w - right - 20 || y > h - bottom - 20;
  }
  // Glides to where the camera should be, then goes on following.
  async function settle(ms = 900) {
    if (sliding) { cut = true; return; }
    const mine = ++token, at = where(performance.now()) ?? START, to = camera(at);
    busy++;
    if (calm.matches) map.jumpTo(to);
    else {
      map.easeTo({ ...to, duration: ms, easing: smooth, essential: true });   // this first ends the move before it, so only then listen for the end of this one
      await new Promise(ok => { map.once('moveend', ok); setTimeout(ok, ms + 400); });
    }
    busy--;
    if (mine === token) start();
  }
  function hold(ms = HOLD) { clearTimeout(back); following = false; tell(); if (me) back = setTimeout(city.back, ms); }   // without a position there's nobody to go back to
  const touched = () => { token++; aim = null; stopSwoop(); hold(); };
  for (const e of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart']) map.on(e, x => { if (x.originalEvent) touched(); });
  map.on('resize', () => { room(); if (following && !busy && !cut) { const at = where(performance.now()); if (at || mode === 'town') map.jumpTo(camera(at ?? START)); } });
  map.on('click', e => { const it = labels?.at(e.point); if (it) { city.goTo({ lng: it.lng, lat: it.lat, name: it.text, kind: it.kind }); hooks.pick?.(it); } });
  map.getCanvas().addEventListener('keydown', () => hold());
  map.getCanvasContainer().addEventListener('wheel', touched, { capture: true, passive: true });

  city.show = show;
  // Puts a look on. calm: without its opening moment.
  city.wear = (next, quiet = false) => { look = next; town?.wear(next, quiet || calm.matches); themed = ''; show(); };
  city.me = fix => {
    const t = performance.now(), at = where(t), first = !leg, moved = me ? Math.hypot((fix.lng - me.lng) * 111290, (fix.lat - me.lat) * 110600) : 0;
    // Parked: the position still wanders a few metres. The map stays put, so the phone can rest.
    if (me && moved < (Number.isFinite(fix.speed) ? 30 : 12) && !(fix.speed > 1)) { if (me.speed) { me.speed = 0; start(); } return; }
    let heading = fix.heading;
    // Standing still, a phone doesn't know which way it's pointing. Without a speed, a jump of more than 8 metres tells us.
    if (!Number.isFinite(heading) || fix.speed < 1.5) heading = moved > 8 && !Number.isFinite(fix.speed) ? (Math.atan2((fix.lng - me.lng) * 111290, (fix.lat - me.lat) * 110600) * 180 / Math.PI + 360) % 360 : me?.heading ?? null;
    const gap = me ? Math.min(2500, Math.max(250, t - me.t)) : 1;
    // A jump of more than a kilometre is a lost signal coming back, not driving.
    leg = { from: { ...(at && moved < 1000 ? at : fix), t }, to: { lng: fix.lng, lat: fix.lat }, ms: moved < 1000 ? gap * 1.05 : 1 };
    me = { lng: fix.lng, lat: fix.lat, heading, speed: Number.isFinite(fix.speed) ? fix.speed : moved / gap * 1000, t };
    if (first) {
      clearTimeout(back); following = true; tell(); turn = heading ?? 0;
      if (drawn) settle(1600); else map.jumpTo(camera(fix));   // nothing to see yet, so no gliding: that would load the same ground twice
    }
    start();
  };
  city.goTo = async ({ lng, lat, name: text, kind, view }) => {
    const mine = ++token; stopSwoop();
    picked = { lng, lat, name: text, kind }; hold(); show();
    const found = labels?.items.find(i => i.picked);
    if (found) ({ lng, lat } = found);
    aim = view ?? [lng, lat]; if (sliding) cut = true; else flyThere();
    await wait(calm.matches ? 50 : 2300);
    if (mine === token && !sliding) aim = null;   // you're there
    return mine === token;
  };
  let aim = null;   // where the map is flying to: a spot, or an area like [south, west, north, east]
  function flyThere() {
    const there = { ...(aim.length > 2 ? around(aim) : { center: aim, zoom: 16.7, padding: inset(0.3) }), pitch: tilted ? 60 : 0, bearing: tilted ? map.getBearing() : 0 };
    calm.matches ? map.jumpTo(there) : map.flyTo({ ...there, duration: 2200, curve: 1.25, essential: true });
  }
  // As big as the area fits next to the list. The map may be turned, and in 3D what's near looks bigger and what's far looks flatter.
  function around([south, west, north, east]) {
    const turn = tilted ? map.getBearing() * Math.PI / 180 : 0, a = Math.abs(Math.cos(turn)), b = Math.abs(Math.sin(turn)), x = (east - west) * 111290, y = (north - south) * 110600, { w, h } = size(), { left, right, bottom } = labels?.cover ?? inset();
    const metres = Math.max((x * a + y * b) * (tilted ? 1.2 : 1.05) / (w - left - right), (x * b + y * a) * (tilted ? 0.65 : 1.05) / (h - bottom));   // for one pixel
    return { center: [(west + east) / 2, (south + north) / 2], zoom: Math.log2(78271 / metres), padding: { top: 0, bottom, left, right } };
  }
  function follow() { clearTimeout(back); following = true; aim = null; if (picked) { picked = null; show(); } tell(); }   // a name you tapped goes back to normal
  city.back = () => { stopSwoop(); follow(); settle(); };
  city.free = () => { clearTimeout(back); stopSwoop(); token++; following = false; tell(); };   // the camera stays where the page puts it
  city.view = v => { mode = v === 'town' ? 'town' : 'near'; city.back(); };
  city.tilt = on => { tilted = !!on; if (town) { town.shadows = tilted; } city.back(); };

  /* The list slides off the map and back, see slide.js. First the map gets bigger behind it, and when the list is back it gets smaller again.
     Nothing you see may jump then: it keeps its place and its size. So the taller the map gets, the wider its lens, and the camera stays where it is. */
  let sliding = false, cut = false, glides = 0, deep = 0;   // cut: the camera was on its way somewhere, or was sent somewhere. It goes there when the list has stopped, see goOn()
  function pause() {
    if (swooping) { stopSwoop(); follow(); cut = true; }
    if (!sliding) { if (busy || map.isMoving()) cut = true; deep = map.transform.farZ / map.transform.cameraToCenterDistance; }
    sliding = true;
  }
  function lens(part) {
    const top = map.getPadding().top / seen().h, eye = map.transform;
    win = part;
    const wider = size().h / seen().h;
    map.setVerticalFieldOfView(angle(wider));
    const at = following && !cut && mode === 'near' && where(performance.now());
    map.jumpTo(at ? camera(at) : { padding: inset(top) });
    // How far MapLibre draws is only right for its usual lens. With a wider one it would cut off everything in the distance.
    if (wider > 1) eye.overrideNearFarZ(size().h / 50, deep * eye.cameraToCenterDistance); else eye.clearNearFarZOverride();
  }
  // `change` makes the map bigger or smaller. all: from now on you see all of it.
  city.stretch = (change, all = false) => {
    pause();
    const part = seen(); change(); goal = null; win = all ? null : part;
    map.resize(); lens(win); room(); map.redraw();   // in one go, so there's never an empty picture
  };
  // The camera moves over to the part you're going to see: { w }, { h } or {} for all of the map. A new glide, or the finger that catches the list again, ends the one before.
  city.glide = (part, ms) => new Promise(done => {
    pause();
    const run = ++glides, from = seen(), to = { ...size(), ...part }, began = performance.now();
    goal = to; gliding++; room();
    const end = there => { gliding--; done(there); }, tick = t => {
      if (run !== glides) return end(false);
      const k = ms && !calm.matches ? Math.min(1, Math.max(0, (t - began) / ms)) : 1, far = 1 - (1 - k) ** 4;
      lens({ w: from.w + (to.w - from.w) * far, h: from.h + (to.h - from.h) * far });
      if (k < 1) return requestAnimationFrame(tick);
      if (to.w === size().w && to.h === size().h) win = goal = null;
      room(); end(true);
    };
    requestAnimationFrame(tick);
  });
  city.stay = () => { pause(); glides++; };
  // The list has stopped: now finish what it cut off.
  city.goOn = () => { const late = cut; cut = sliding = false; if (late && aim) flyThere(); else if (following && (late || mode === 'town')) settle(); };

  /* The sci-fi fly-over: up, across to the event, once around it while the city rises, and back. */
  let swooping = null;
  function stopSwoop() { if (!swooping) return; swooping.off = true; swooping = null; busy--; if (town) { town.ring = null; town.tall = 0.45; town.sink = 1; } }
  city.swoop = async ({ lng, lat, place }) => {
    if (lost || !town?.v || !tilted || swooping || sliding) return false;
    const run = swooping = { off: false }, v = info.venues[place], [x, y] = town.steps(...(v?.at ?? [lng, lat])), mine = ++token, target = v?.at ?? [lng, lat];
    clearTimeout(back); following = false; tell(); busy++;
    const none = inset(0.22), from = map.getBearing(), began = performance.now(), IN = 3400, ROUND = 6200, OUT = 1500;
    const tick = t => {
      if (run.off) return;
      const k = t - began, up = smooth(Math.min(1, Math.max(0, (k - 900) / 2400))) * (1 - smooth(Math.min(1, Math.max(0, (k - IN - ROUND) / OUT))));
      town.tall = 0.45 + 0.55 * up; town.sink = 1 - up; town.ring = calm.matches ? null : { at: [x, y], time: k / 2600, strong: up * 0.9 };
      map.triggerRepaint();
      if (k < IN + ROUND + OUT) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const there = { center: target, zoom: 16.1, pitch: 66, padding: none };
    if (calm.matches) { map.jumpTo({ ...there, bearing: from }); await wait(IN + ROUND); }
    else {
      map.flyTo({ ...there, bearing: from + 20, duration: IN, curve: 1.35, essential: true }); await wait(IN);
      if (!run.off) { map.easeTo({ ...there, bearing: from + 95, duration: ROUND, easing: k => k, essential: true }); await wait(ROUND); }
    }
    if (run.off) return false;   // a touch stopped it, and the map already follows again
    busy--; swooping = null;
    if (mine !== token) { town.ring = null; town.tall = 0.45; town.sink = 1; return false; }
    follow(); turn = me?.heading ?? turn;
    await settle(1800);
    town.ring = null; town.tall = 0.45; town.sink = 1; map.triggerRepaint();
    return true;
  };
  show(); tell();
  city.ready = openTown().catch(e => console.warn('The 3D town did not load', e));
  return city;
}
