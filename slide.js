// The list slides off the map when you pull it down and back when you pull it up, so you can see the whole map. With the phone on its side it goes to the right.
// While your finger has it, it's exactly where your finger is. Let go and it goes the rest of the way by itself, and a finger can catch it on its way.
// The arrow at its top does the same with one tap. On <html>: full = the map reaches under the list, held = a finger has the list, away = only its edge is left.
// How that looks is in mobile.css. What the map does meanwhile is in map.js, see stretch().
import { slidesOff } from './screen-logic.js?v=9baf62d1';

const MS = 500, EASE = 'cubic-bezier(.32,.72,0,1)';   // the timing of an iPhone's own sheets
const TAP = 10;                                       // a finger that moved less than this many pixels only wanted to tap
const page = document.documentElement, has = c => page.classList.contains(c), set = (c, on) => page.classList.toggle(c, on);
const calm = matchMedia('(prefers-reduced-motion: reduce)'), sideways = matchMedia('(orientation: landscape)');
const wait = ms => new Promise(r => setTimeout(r, ms));

// sheet: the list   grip: its arrow   map(): the map, or null   ready(): may it slide right now?   done(): it has stopped
export function slider({ sheet, grip, map, ready, done }) {
  let run = 0, moving = false, drag = null, quiet = 0;   // quiet: until then a tap is only the end of a pull
  const px = name => parseFloat(getComputedStyle(page).getPropertyValue(name)) || 0;
  const way = () => (sideways.matches ? sheet.offsetWidth : sheet.offsetHeight) - px('--strip') - px('--safe');   // all of its way
  const at = () => { const m = new DOMMatrix(getComputedStyle(sheet).transform); return sideways.matches ? m.m41 : m.m42; };
  const put = x => { sheet.style.transform = `translate${sideways.matches ? 'X' : 'Y'}(${x}px)`; };
  const beside = () => sideways.matches ? { w: sheet.offsetLeft + px('--lap') } : { h: sheet.offsetTop + px('--lap') };   // how much of the map you see next to the open list
  const stretch = (change, small) => map() ? map().stretch(change, small) : change();
  const grow = () => { if (!has('full')) stretch(() => set('full', true)); };   // first the map, so there's always map behind the list

  // The rest of the way, by itself. Where that ends is in mobile.css.
  async function finish(off, ms = calm.matches ? 0 : MS) {
    const mine = ++run;
    drag = null; moving = true; grow();
    sheet.style.transition = ms ? `transform ${ms}ms ${EASE}` : 'none'; sheet.style.transform = '';
    set('held', false); set('away', off); grip.setAttribute('aria-expanded', !off);
    if (off && sheet.contains(document.activeElement)) grip.focus({ preventScroll: true });
    await (map()?.glide(off ? {} : beside(), ms) ?? wait(ms));
    if (mine !== run) return;   // a finger caught it, or it goes the other way now
    moving = false; sheet.style.transition = '';
    if (!off) stretch(() => set('full', false), true);
    map()?.goOn(); done();
  }
  // From now on the finger has it.
  function take(along) {
    run++; moving = false; map()?.stay(); grow();
    Object.assign(drag, { on: true, along, from: at(), all: way(), was: has('away') }); drag.at = drag.from;
    sheet.style.transition = 'none'; put(drag.from); set('held', true);
  }
  function release(e) {
    const d = drag, t = e.timeStamp; drag = null;
    if (!d?.kept && !d?.on) return;
    quiet = performance.now() + 400;
    if (d.on) {
      const last = d.past.filter(p => t - p[0] < 100), [a, b] = [last[0], last.at(-1)], speed = b?.[0] > a?.[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
      finish(slidesOff({ at: d.at, all: d.all, speed, was: d.was }));
    }
    if (e.type === 'touchend' && d.far < TAP && !d.caught) d.button?.click();   // a shaky tap still counts as one. The browser doesn't send its own any more
  }

  const finger = ({ clientX: x, clientY: y }) => sideways.matches ? [x, y] : [y, x];   // along the way, and across it
  sheet.addEventListener('touchstart', e => {
    release(e);   // a second finger: the first one lets go
    if (e.touches.length > 1 || !ready()) return;
    const [along, across] = finger(e.touches[0]), box = e.target.closest('.scroll, #notes'), caught = moving;
    drag = { first: along, across, far: 0, past: [], caught, button: e.target.closest('button, a'), box: box && box.scrollHeight > box.clientHeight ? box : null };
    if (caught) take(along);
  }, { passive: true });
  sheet.addEventListener('touchmove', e => {
    if (!drag) return;
    const [along, across] = finger(e.touches[0]), far = Math.abs(along - drag.first), aside = Math.abs(across - drag.across);
    drag.far = Math.max(drag.far, far);
    if (!drag.on) {
      // Only along its way. And a long list scrolls first: it comes along only when you pull it down from its very top.
      const right = has('away') ? along < drag.first : along > drag.first, scrolls = !sideways.matches && !has('away') && drag.box?.scrollTop > 0, ours = right && far > aside && !scrolls && e.cancelable;
      if (ours && far >= 1) { e.preventDefault(); drag.kept = true; }   // from the first pixel: once an iPhone has begun to scroll, it doesn't stop for us any more
      if (Math.max(far, aside) < 4) return;
      if (!ours) { drag = null; return; }
      take(along);
    }
    e.preventDefault();
    drag.past.push([e.timeStamp, along]);
    drag.at = Math.min(drag.all, Math.max(0, drag.from + along - drag.along)); put(drag.at);
  }, { passive: false });
  for (const type of ['touchend', 'touchcancel']) sheet.addEventListener(type, release, { passive: true });
  sheet.addEventListener('click', e => { if (e.isTrusted && performance.now() < quiet) { e.stopPropagation(); e.preventDefault(); } }, true);
  grip.onclick = () => { if (ready()) finish(!has('away')); };

  const stop = () => { if (moving || drag?.on) finish(has('away'), 0); };   // the phone turned: no way to go any more, only the end
  sideways.addEventListener('change', stop);
  return { stop };
}
