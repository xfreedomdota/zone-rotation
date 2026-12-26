// The edge of our 3D town. Around it, the map shows its own plain buildings. This takes them out where our town stands, so the two never stand in each other.
//
// The map comes in square pieces called "tiles". A tile is a small binary file (vector tile, version 2: github.com/mapbox/vector-tile-spec).
// It's made of parts, and each part starts with two numbers: what it is, and how long it is. Buildings of the same height are joined into one part,
// often a thousand at once and on both sides of the edge. So leaving out whole parts isn't enough: they're gone through building by building.

const LAYER = 3, NAME = 1, PIECE = 2, SHAPE = 4, SIZE = 5;   // the numbers of the parts we need

// Reads numbers one by one. They use 7 bits of each byte; the 8th says that there's more to come.
const reader = bytes => ({
  at: 0,
  next() {
    let value = 0, worth = 1, byte;
    do { if (this.at >= bytes.length) throw new Error('This tile ends too early'); byte = bytes[this.at++]; value += (byte & 127) * worth; worth *= 128; } while (byte > 127);
    return value;
  },
});
const written = value => { const out = []; for (; value > 127; value = Math.floor(value / 128)) out.push(value % 128 + 128); return [...out, value]; };
function join(pieces) {
  const all = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) { all.set(p, at); at += p.length; }
  return all;
}

// Goes through the parts. `see` gets the number and the content of each one, and may give back new content, or null to leave the part out.
function rewrite(bytes, see) {
  const r = reader(bytes), out = [];
  while (r.at < bytes.length) {
    const from = r.at, head = r.next(), long = r.next();
    if (head % 8 !== 0 && head % 8 !== 2) throw new Error('This tile has parts we don\'t know');
    if (head % 8 === 0) { out.push(bytes.subarray(from, r.at)); continue; }   // just one number: it stays
    const content = bytes.subarray(r.at, r.at += long), now = see(head >> 3, content);
    if (now === content) out.push(bytes.subarray(from, r.at));
    else if (now) out.push(written(head), written(now.length), now);
  }
  return join(out);
}
// The first part with this number: its content, or the number it holds.
function find(bytes, wanted) {
  const r = reader(bytes);
  while (r.at < bytes.length) {
    const head = r.next(), long = r.next(), from = r.at;
    if (head % 8) r.at += long;
    if (head >> 3 === wanted) return head % 8 ? bytes.subarray(from, r.at) : long;
  }
}

// A shape is a row of rings, and a ring is a row of points, each written as the step from the point before.
// Rings that run the other way around are holes (a courtyard); they belong to the ring before them.
// A building across our edge is in our town whole, so the plain one goes. Except on the west and north side: our town's file can't hold places beyond those, so there the plain one stays.
// `also`: small places of ours further out, the petrol stations. Only the plain building whose middle lies in one of them goes.
function around(shape, [left, top, right, bottom], also) {
  const r = reader(shape), out = [], step = () => { const n = r.next(); return n % 2 ? -(n + 1) / 2 : n / 2; }, back = n => written(n < 0 ? -2 * n - 1 : 2 * n);
  let x = 0, y = 0, lastX = 0, lastY = 0, stays = true;
  while (r.at < shape.length) {
    r.next(); x += step(); y += step();   // "start here"
    const x0 = x, y0 = y, from = r.at;
    let ours = false, beyond = false, area = 0, allX = 0, allY = 0, points = 0;
    const look = () => { ours ||= x > left && x < right && y > top && y < bottom; beyond ||= x < left || y < top; allX += x; allY += y; points++; };
    look();
    for (let n = r.next() >> 3; n > 0; n--) {   // "then go along these points"
      const px = x, py = y;
      x += step(); y += step(); look(); area += px * y - x * py;
    }
    r.next();   // "and back to the start"
    if (area + x * y0 - x0 * y > 0) stays = (!ours || beyond) && !also.some(([l, t, r, b]) => allX > l * points && allX < r * points && allY > t * points && allY < b * points);
    if (stays) { out.push(written(9), back(x0 - lastX), back(y0 - lastY), shape.subarray(from, r.at)); lastX = x; lastY = y; }
  }
  return join(out);
}

// Where our town, [west, south, east, north], lies in a tile: 0 is the tile's left or top side, 1 its right or bottom side.
export function placeInTile([west, south, east, north], zoom, column, row) {
  const across = lng => (lng + 180) / 360 * 2 ** zoom - column, down = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** zoom - row;
  return [across(west), down(north), across(east), down(south)];
}

// The tile without the buildings that our town has.
export function withoutTown(tile, [left, top, right, bottom], ...also) {
  return rewrite(tile, (what, layer) => {
    if (what !== LAYER || new TextDecoder().decode(find(layer, NAME)) !== 'building') return layer;
    if (left < 0 && top < 0 && right > 1 && bottom > 1) return null;   // our town fills this tile
    const size = find(layer, SIZE) ?? 4096, big = box => box.map(v => v * size), town = big([left, top, right, bottom]), others = also.map(big);
    return rewrite(layer, (what, piece) => {
      if (what !== PIECE) return piece;
      let some = false;
      const now = rewrite(piece, (what, shape) => { if (what !== SHAPE) return shape; const rest = around(shape, town, others); some = rest.length > 0; return rest; });
      return some ? now : null;
    });
  });
}

// From now on, the tiles that our town reaches into come through here. MapLibre lets a page do that with addresses that start with a word of its own.
// Whatever goes wrong here, the map gets the tile as it was: a plain building too many is better than a hole in the map.
export function cutOut(lib, map, box, also = []) {
  const WORD = 'around://';
  const place = url => { const [, zoom, column, row] = /\/(\d+)\/(\d+)\/(\d+)\.\w+$/.exec(url) ?? []; return zoom >= 14 ? [box, ...also].map(b => placeInTile(b, +zoom, +column, +row)) : []; };   // from further away, no plain buildings are drawn
  lib.addProtocol('around', async ({ url }, { signal }) => {
    const answer = await fetch(url.slice(WORD.length), { signal });
    if (!answer.ok) throw Object.assign(new Error(answer.statusText), { status: answer.status });   // map.js asks again later
    const tile = await answer.arrayBuffer();
    try { return { data: withoutTown(new Uint8Array(tile), ...place(url)).buffer }; } catch (e) { console.warn('Plain buildings stay in this tile:', e); return { data: tile }; }
  });
  map.setTransformRequest((url, kind) => ({ url: kind === 'Tile' && place(url).some(([left, top, right, bottom]) => left < 1 && right > 0 && top < 1 && bottom > 0) ? WORD + url : url }));
  map.refreshTiles('town');   // the ones that are here already
}
