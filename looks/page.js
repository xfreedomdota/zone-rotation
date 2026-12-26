// The page with the 3D mock-ups. In the address: ?look=plain &night=1 or 0 &view=quay, marina, town, orchard or stadium
// &still=1 nothing moves by itself &open=0.4 holds the opening moment there &time=12 holds the time &bare=1 no buttons (for pictures)
// On a phone: tap a look at the bottom. At the top: your own location, another place, day or night.
import { setupMap } from '../map.js?v=f2da1e28';
import * as Z from '../logic.js?v=f2da1e28';
import * as N from '../screen-logic.js?v=f2da1e28';
import { newest } from '../fresh.js?v=f2da1e28';

const LOOKS = { light: 'Hologram', wire: 'Wireframe', dots: 'Laser dots', heat: 'Heat camera', real: 'Photorealistic', plain: 'Standard' }, FILES = Object.keys(LOOKS).filter(k => ["camera", "dots", "heat", "light", "marina", "plain", "real", "wire"].includes(k));   // looks/<name>.js, in this order. One that isn't there yet is left out
const q = new URLSearchParams(location.search), $ = id => document.getElementById(id), page = document.documentElement, still = q.has('still') || q.has('open'), calm = matchMedia('(prefers-reduced-motion: reduce)');
const VIEWS = {   // name: [lng, lat, zoom, pitch, bearing], or where you'd be driving
  quay: { me: { lng: 103.8462, lat: 1.2904, heading: 20, speed: 0 } },
  marina: { at: [103.8567, 1.2862, 15.05, 60, -28], turn: true },
  town: { at: [103.8478, 1.2915, 13.7, 50, 0] },
  orchard: { me: { lng: 103.8322, lat: 1.3039, heading: 110, speed: 0 } },
  stadium: { at: [103.8735, 1.3025, 15.3, 58, 35] },
};
const APP = '../', mock = window.mock = { ready: false, problem: null }, today = Z.sgDate(q.has('still') ? new Date('2026-12-26T12:00:00+08:00') : new Date());
page.classList.toggle('bare', q.has('bare'));
const get = async (f, how = 'json') => { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r[how](); };
const library = () => window.maplibregl ?? new Promise(ok => window.addEventListener('load', () => ok()));

let looks = [], look = null, night = q.has('night') ? q.get('night') !== '0' : Z.isNight(new Date()), city = null, view = q.get('view') in VIEWS ? q.get('view') : 'marina', turning = 0, inked = [];
let asked = null;
async function wear(next, quiet = false) {
  asked = next; for (const b of $('looks').children) b.setAttribute('aria-pressed', b.value === next.id);
  await city.town?.getReady(next); if (asked !== next) return;   // the old look stays until the new one is ready
  look = next; page.dataset.look = next.id; $('use').href = `${APP}?look=${next.id}`; if (!still) try { localStorage.setItem('zone-look3d', next.id); } catch { /* then the page starts with the first look */ }
  page.classList.toggle('night', night);
  for (const k of inked) page.style.removeProperty(k);   // the colours of the look go over the standard ones, see map.css
  inked = Object.entries(next.ink?.[night ? 'night' : 'day'] ?? {}).map(([k, v]) => { page.style.setProperty(k, v); return k; });
  $('sky').textContent = night ? 'Day' : 'Night';
  city.show({ night, at: +Z.at(today, night ? '21:00' : '15:00') }); city.wear(next, quiet);   // what's open at 3 in the afternoon, or at 9 in the evening
}
// Your own location: the map follows you, like in the app. It only asks once you tap the button.
let watch = null;
const say = words => { $('say').textContent = words; }, fine = x => Number.isFinite(x) ? x : null;
function leave() { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; $('mine').setAttribute('aria-pressed', 'false'); }
function follow() {
  cancelAnimationFrame(turning);
  if (watch !== null) return city.back();
  if (!navigator.geolocation) return say('This device has no location.');
  say('Finding you…'); $('mine').setAttribute('aria-pressed', 'true'); let first = true;
  watch = navigator.geolocation.watchPosition(({ coords: c }) => { say(''); city.me({ lat: c.latitude, lng: c.longitude, heading: fine(c.heading), speed: fine(c.speed) }); if (first) { first = false; city.back(); } },
    e => { if (e.code === 1) { leave(); say('Location is blocked. Allow it in your settings, then tap again.'); setTimeout(say, 4000, ''); } else say('Can\'t find your location. Still trying…'); }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}
function show(name) {
  leave(); view = name; cancelAnimationFrame(turning); const { me, at, turn } = VIEWS[name], { map } = city;
  if (me) { city.me(me); city.back(); return; }
  city.free(); map.stop(); map.jumpTo({ center: at.slice(0, 2), zoom: at[2], pitch: at[3], bearing: at[4], padding: { top: 0, bottom: q.has('bare') ? 0 : innerWidth > innerHeight ? 60 : 112, left: 0, right: 0 } });
  if (turn && !still && !calm.matches) { let last = performance.now(); const step = t => { map.setBearing(map.getBearing() + (t - last) * 0.0016); last = t; turning = requestAnimationFrame(step); }; turning = requestAnimationFrame(step); }   // slowly around, until you touch it
}
for (const e of ['pointerdown', 'wheel']) $('map').addEventListener(e, () => cancelAnimationFrame(turning), { capture: true, passive: true });

const update = () => newest(import.meta.url, '../version.txt'); update(); document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
const wanted = q.get('look');
looks = (await Promise.all([...new Set([...(wanted ? [wanted] : []), ...FILES])].map(f => import(`./looks/${f}.js?v=f2da1e28`).then(m => m.default).catch(e => { if (f === wanted) { mock.problem = e.message; $('say').textContent = e.message; } console.warn(`${f}: ${e.message}`); })))).filter(Boolean);
await library();
const [data, places] = await Promise.all([get('../data.json').then(Z.cleanData), get('../town/places.json').then(N.cleanPlaces)]);
city = await setupMap($('map'), places, {}, {});
if (!city) $('say').textContent = 'This phone can\'t show 3D pictures.';
else {
  await city.ready; const { town } = city;
  if (still) town.pinned = { open: +(q.get('open') ?? 1), time: +(q.get('time') ?? 30) };
  for (const l of looks) { const b = document.createElement('button'); b.type = 'button'; b.value = l.id; b.textContent = LOOKS[l.id] ?? l.name; b.onclick = () => wear(l); $('looks').append(b); }
  $('sky').onclick = () => { night = !night; wear(look, true); }; $('mine').onclick = follow;
  $('where').onclick = () => { const all = Object.keys(VIEWS); show(all[(all.indexOf(view) + 1) % all.length]); };
  // What's on tonight at 9 pm, so there's always something lit.
  const t = Z.at(today, '21:00');
  const events = Z.highlights(data.events, t).filter(o => Z.ongoing(o, t)).map(o => { const p = data.places[o.place]; return { id: o.id, place: o.place, name: o.name, short: o.short, lat: p.lat, lng: p.lng, radius: p.radius, min: null }; });
  city.show({ night, events, roads: [], closed: [], rain: [], off: new Set(q.get('off')?.split(',') ?? ['nightlife']) });
  let last = null; try { last = localStorage.getItem('zone-look3d'); } catch { /* no memory: the first look */ }
  wear(looks.find(l => l.id === (wanted ?? last)) ?? looks[0], still); show(view);
  $('say').textContent = '';
  const begun = performance.now(), done = () => { if (town.problem) { mock.problem = town.problem; $('say').textContent = town.problem; return; } if (town.v && town.own && city.map.areTilesLoaded() && !city.map.isMoving() && performance.now() - begun > 2500) { mock.ready = true; return; } setTimeout(done, 100); };
  Object.assign(mock, { city, town, wear, show, looks }); done();
}
