// Pure functions: no screen, no GPS. Tested in logic.test.mjs.
const MIN = 60000;
const DAY = 24 * 60 * MIN;
export const NEAR_MIN = 10;      // alert when a place is about this many minutes away
export const PLACE_KM = 0.6;     // alert about a tricky place when this close
const AFTER_MIN = 30;            // an event stays in the list this long after its end: people are still leaving
const NIGHT_OUT = 21, DAWN = 6;  // a night out starts at 9 pm or later, and is over by 6 am (a guess: Marquee closes at 6)
const QUIET_MIN = 3;             // at least this long between two boxes about events

export const sgDate = d => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' });
export const at = (day, time) => new Date(`${day}T${time}:00+08:00`);
const sgHour = d => (d.getUTCHours() + 8) % 24;   // 0 to 23. Singapore is 8 hours ahead of UTC all year
export const addDays = (day, n) => sgDate(new Date(+at(day, '12:00') + n * DAY));

export function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Short trips are mostly town roads (20 km/h). Longer ones use more expressway,
// so the average rises to 45 km/h. A guess, to be tuned on real shifts.
export function driveMin(a, b) {
  const road = km(a, b) * 1.35;
  const share = Math.min(1, Math.max(0, (road - 3) / 7));
  return Math.max(1, Math.round(road / (20 + 25 * share) * 60));
}

// Only nights at these clubs are events. The other clubs are places under Nightlife (tools/places/nightlife.json), without a yellow light.
const CLUBS = ['celavi', 'marquee', 'zouk', 'dashi', 'cherry'];
export const isEvent = e => !e.club || CLUBS.includes(e.club);

// Turn events into single nights between two dates.
export function occurrences(events, firstDay, days) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(firstDay, i);
    for (const e of events) {
      if (day < e.from || day > e.to) continue;
      // A cancelled night (off) isn't shown itself, and hides whatever that club had that day.
      if (e.off || e.club && events.some(x => x.off && x.club === e.club && day >= x.from && day <= x.to)) continue;
      if (e.days) {
        // A weekly night, like a club's Fridays. A named event at the same club replaces it.
        if (!e.days.includes(at(day, '12:00').getUTCDay()) && !e.eves?.includes(day)) continue;
        if (events.some(x => !x.days && x.club && x.club === e.club && day >= x.from && day <= x.to)) continue;
      }
      const start = e.start ? at(day, e.start) : null;
      let end = e.end ? at(day, e.end) : null;
      if (start && end && end <= start) end = new Date(+end + DAY);
      out.push({ ...e, day, start, end, key: `${e.id}|${day}` });
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || (a.start ?? Infinity) - (b.start ?? Infinity));
}

// Today's list, plus last night's events that run past midnight. A night out with no known end, like Zouk, stays until 6 am.
export function highlights(events, now) {
  const today = sgDate(now);
  return occurrences(events, addDays(today, -1), 2).filter(o => {
    if (o.end) return +o.end + AFTER_MIN * MIN > +now;
    return o.day === today || o.start && sgHour(o.start) >= NIGHT_OUT && sgHour(now) < DAWN;
  });
}

export function phase(o, now) {
  if (o.start && now < o.start) return 'later';
  if (!o.start || !o.end) return 'today';
  if (now >= o.end) return 'over';
  return o.end - now <= 30 * MIN ? 'ending' : 'on';
}

// It has started, and as far as we know it isn't over yet. Only these light up on the map, and only these get an alert.
export const ongoing = (o, now) => !!o.start && ['today', 'on', 'ending'].includes(phase(o, now));

// Dark colours from 7 pm to 7 am.
export const isNight = d => sgHour(d) >= 19 || sgHour(d) < 7;

// "10:30 pm" and "11 pm". Written by hand, because an iPhone's own way is "11 PM". 12 am and 12 pm are easy to mix up, so those two get words.
export function fmt(d) {
  const h = sgHour(d), m = d.getUTCMinutes();
  if (!m && h % 12 === 0) return h ? '12 noon' : 'midnight';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

// Runs for a week or more, so it isn't news every night.
export const longRun = e => !e.days && addDays(e.from, 6) <= e.to;

export function timeText(o, now) {
  const p = phase(o, now);
  const about = o.endEstimated ? 'about ' : '', from = o.startEstimated ? 'about ' : '';
  if (p === 'today') return o.start ? `Started ${from}${fmt(o.start)}, end time not known` : 'On today, times not known';
  if (p === 'over') return `Ended ${about}${fmt(o.end)}`;
  if (p === 'later') return o.end ? `${from}${fmt(o.start)} to ${about}${fmt(o.end)}`.replace(/^a/, 'A') : `Starts ${from}${fmt(o.start)}`;
  return `Ends ${about}${fmt(o.end)}`;
}

// Everything worth telling the driver from here that hasn't been said yet: tricky places, then events, the nearest first.
export function dueAlerts({ me, now, events, places, said }) {
  const out = [], close = [];
  // Tricky places first: you only pass them once.
  for (const [id, place] of Object.entries(places)) {
    const key = `place|${id}`;
    if (!place.always || said.has(key) || km(me, place) > PLACE_KM) continue;
    out.push({ key, title: place.name, lines: [place.note] });
  }
  for (const o of highlights(events, now)) {
    const place = places[o.place], ending = phase(o, now) === 'ending';
    if (!place || !ongoing(o, now) || longRun(o) && !ending) continue;
    const mins = driveMin(me, place), key = `${o.key}|${ending ? 'end' : 'on'}`;
    if (mins > NEAR_MIN || said.has(key)) continue;
    close.push({ far: km(me, place), event: o, key, title: o.name, lines: [[`${place.name}.`, `${timeText(o, now)}.`], `About ${mins} min away.`, place.note].filter(Boolean) });
  }
  return [...out, ...close.sort((a, b) => a.far - b.far)];
}

// The one box to show right now, or null. `keys` are the alerts it takes care of, `toldAt` is when the last box about events came up.
// A tricky place gets its own box at once. Events that are close at the same time share one, so there's one beep instead of five.
export function nextAlert({ toldAt = 0, ...rest }) {
  const due = dueAlerts(rest), [first] = due;
  if (!first) return null;
  if (!first.event) return { ...first, keys: [first.key] };
  if (rest.now - toldAt < QUIET_MIN * MIN) return null;
  return { ...first, keys: due.map(a => a.key), also: due.length > 1 ? `And ${due.length - 1} more near you.` : '' };
}

// Drop anything malformed so one bad entry can't break the app.
const okDay = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(+new Date(s)) && new Date(s).toISOString().startsWith(s);   // 30 February doesn't exist
const okTime = s => s == null || /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const text = s => typeof s === 'string' && s.trim() ? s.trim().slice(0, 120) : undefined;
const inSingapore = p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat - 1.3) < 0.2 && Math.abs(p.lng - 103.85) < 0.3;
export function cleanData(raw) {
  const places = {}, holidays = {};
  for (const [id, p] of Object.entries(raw?.places ?? {}))
    if (p && text(p.name) && inSingapore(p)) places[id] = { ...p, name: text(p.name), note: text(p.note), radius: p.radius > 0 && p.radius < 3000 ? p.radius : undefined };
  for (const [day, name] of Object.entries(raw?.holidays ?? {})) if (okDay(day) && text(name)) holidays[day] = text(name);
  const eves = Object.keys(holidays).map(d => addDays(d, -1));
  const events = (Array.isArray(raw?.events) ? raw.events : []).filter(e => e && text(e.id) && text(e.name) && inSingapore(places[e.place] ?? {}) &&
    okDay(e.from) && okDay(e.to) && okTime(e.start) && okTime(e.end) && (e.days === undefined || Array.isArray(e.days)))
    .map(e => ({ ...e, name: text(e.name), short: text(e.short), ...(e.days && e.onEves ? { eves } : {}) }));
  return { places, events, holidays };
}

// Road trouble from finder/roads.mjs. Only what the app can draw gets through.
export const cleanRoads = raw => (Array.isArray(raw?.items) ? raw.items : []).filter(r => r && ['block', 'works', 'accident', 'other'].includes(r.type) &&
  inSingapore(r) && typeof r.text === 'string').map(r => ({ ...r, text: r.text.slice(0, 140) }));

const PLAIN = new Set(['concert', 'tour', 'live', 'world', 'asia', 'singapore', 'show', 'with', 'from', 'presents', 'night', 'festival', 'the']);
export const words = s => s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)?.filter(w => !PLAIN.has(w) && !/^20\d\d$/.test(w)) ?? [];
const minutes = time => time.slice(0, 2) * 60 + +time.slice(3);
// Two listings of one show start at about the same time. An afternoon show and an evening show are two events.
const sameTime = (a, b) => !a.start || !b.start || a.startEstimated || Math.abs(minutes(a.start) - minutes(b.start)) < 120;
export const FEED_DAYS = 3;   // found events are dropped if the finder hasn't run for this long

// Adds the events that the finder or the club news found, without listing one twice: a club has one night a day,
// and anything else is the same event if it's close by, shares a word in its name and starts at about the same time.
export function mergeFeed(data, raw, now) {
  const age = now - new Date(raw?.checked ?? NaN);
  if (!(age >= -DAY && age <= FEED_DAYS * DAY)) return data;
  const feed = cleanData({ ...raw, places: { ...raw.places, ...data.places } });
  const events = data.events.map(e => ({ ...e })), places = { ...data.places };
  for (const f of feed.events) {
    const fw = words(f.name), spot = feed.places[f.place];
    const alike = e => e.club && f.club ? e.club === f.club : km(places[e.place], spot) < 0.4 && words(e.name).some(w => fw.includes(w)) && sameTime(e, f);
    const same = !f.off && events.find(e => !e.days && !e.off && e.from <= f.to && e.to >= f.from && alike(e));
    if (!same) { places[f.place] = spot; events.push(f); }
    else if (same.club && f.club) {
      // A time that the club posted itself beats our estimate.
      for (const [time, guess] of [['start', 'startEstimated'], ['end', 'endEstimated']]) if (f[time] && (!same[time] || same[guess] && !f[guess])) { same[time] = f[time]; same[guess] = f[guess]; }
    } else if (!same.start && f.start) Object.assign(same, { start: f.start, end: f.end, endEstimated: f.endEstimated });
  }
  return { ...data, places, events };
}
