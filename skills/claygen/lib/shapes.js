// shapes.js: clay shapes as signed distance functions, with their own bounds.
//
// A shape is a function (x, y, z) -> distance (negative inside) that also carries `.box`, the
// [x0, y0, z0, x1, y1, z1] it fits in. Operators carry the box through, so a piece never needs
// bounds written by hand. Units are "puppet units": model a character about 1 tall; claygen scales
// it to its real height when it bakes the GLB.
//
// The primitives and the smooth blend are Inigo Quilez's widely used distance functions
// (iquilezles.org/articles/distfunctions). The selection, the coil, spiral, skin and handmade
// operators, and the hash noise follow claymation's claykit.js:
//   claymation, Copyright (c) 2026 Narinthon Yangngam, MIT License, github.com/fournarin/claymation
//   The full licence is in ../kit/LICENSE-claymation.txt.

const box = (f, b) => { f.box = b; return f; };
const around = (cx, cy, cz, rx, ry, rz) => [cx - rx, cy - ry, cz - rz, cx + rx, cy + ry, cz + rz];
const pad = (b, p) => [b[0] - p, b[1] - p, b[2] - p, b[3] + p, b[4] + p, b[5] + p];
const join = (...bs) => [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? Math.min : Math.max)(...bs.map((b) => b[i])));
const meet = (a, b) => [0, 1, 2, 3, 4, 5].map((i) => (i < 3 ? Math.max : Math.min)(a[i], b[i]));
const boxOfPoints = (pts) => join(...pts.map((p) => [p[0], p[1], p[2], p[0], p[1], p[2]]));
const corners = (b) => { const out = []; for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) out.push([x, y, z]); return out; };

export const sd = {
  sphere: (cx, cy, cz, r) => box((x, y, z) => Math.hypot(x - cx, y - cy, z - cz) - r, around(cx, cy, cz, r, r, r)),

  ellipsoid: (cx, cy, cz, rx, ry, rz) => box((x, y, z) => {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    const k0 = Math.hypot(px, py, pz), k1 = Math.hypot(px / rx, py / ry, pz / rz);
    return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  }, around(cx, cy, cz, rx, ry, rz)),

  // A rolled coil from a to b, radius ra at a and rb at b: limbs, beaks, stems, horns.
  capsule: (a, b, ra, rb = ra) => box((x, y, z) => {
    const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2], pax = x - a[0], pay = y - a[1], paz = z - a[2];
    const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz || 1)));
    return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h);
  }, pad(boxOfPoints([a, b]), Math.max(ra, rb))),

  // A block with rounded edges (half sizes). Clay has no sharp edges: keep r > 0.
  box: (cx, cy, cz, hx, hy, hz, r = 0.02) => box((x, y, z) => {
    const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  }, around(cx, cy, cz, hx, hy, hz)),

  // A ring lying flat in xz.
  torus: (cx, cy, cz, R, r) => box((x, y, z) => Math.hypot(Math.hypot(x - cx, z - cz) - R, y - cy) - r, around(cx, cy, cz, R + r, r, R + r)),

  // A rounded cylinder standing on y, or lying along x or z (axis): a log, a rolling pin, an axle.
  cylinder: (cx, cy, cz, radius, halfHeight, r = 0.02, axis = 'y') => {
    if (!['x', 'y', 'z'].includes(axis)) throw new Error(`sd.cylinder: axis is 'x', 'y' or 'z', not ${axis}`);
    const puck = (across, along) => {
      const dx = across - radius + r, dy = Math.abs(along) - halfHeight + r;
      return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r;
    };
    if (axis === 'x') return box((x, y, z) => puck(Math.hypot(y - cy, z - cz), x - cx), around(cx, cy, cz, halfHeight, radius, radius));
    if (axis === 'z') return box((x, y, z) => puck(Math.hypot(x - cx, y - cy), z - cz), around(cx, cy, cz, radius, radius, halfHeight));
    return box((x, y, z) => puck(Math.hypot(x - cx, z - cz), y - cy), around(cx, cy, cz, radius, halfHeight, radius));
  },

  // A rounded cone from its base at cy, radius rb, up h to a tip of radius rt.
  cone: (cx, cy, cz, rb, rt, h) => sd.capsule([cx, cy + rb * 0.5, cz], [cx, cy + h - rt, cz], rb, rt),

  // A coil along a path: tails, rims, handles, ropes, hair locks. Tapers from r0 to r1.
  coil: (points, r0, r1 = r0) => {
    const n = points.length - 1, segs = [];
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[i + 1], ra = r0 + (r1 - r0) * (i / n), rb = r0 + (r1 - r0) * ((i + 1) / n);
      segs.push({ f: sd.capsule(a, b, ra, rb), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], bound: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2 + Math.max(ra, rb) });
    }
    return box((x, y, z) => {
      let d = Infinity;
      for (const s of segs) if (Math.hypot(x - s.c[0], y - s.c[1], z - s.c[2]) - s.bound < d) d = Math.min(d, s.f(x, y, z));
      return d;
    }, pad(boxOfPoints(points), Math.max(r0, r1)));
  },

  // A flat spiral of rolled clay lying on y = cy: snail shells, cinnamon rolls, coiled mats.
  spiral: (cx, cy, cz, r0, r1, tube, gap = 0) => {
    const b = (2 * tube + gap) / (Math.PI * 2);
    return box((x, y, z) => {
      const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz), th = Math.atan2(dz, dx) + Math.PI;
      let best = Infinity;
      const n0 = Math.floor((r / b - th) / (Math.PI * 2));
      for (let n = n0 - 1; n <= n0 + 1; n++) {
        const rr = b * (th + n * Math.PI * 2);
        if (rr >= r0 - 1e-6 && rr <= r1 + 1e-6) best = Math.min(best, Math.hypot(r - rr, y - cy) - tube);
      }
      for (const ang of [r0 / b, r1 / b]) best = Math.min(best, Math.hypot(dx - Math.cos(ang - Math.PI) * b * ang, y - cy, dz - Math.sin(ang - Math.PI) * b * ang) - tube);
      return best;
    }, around(cx, cy, cz, r1 + tube, tube, r1 + tube));
  },
};

// Operators. k is how far pieces melt into each other at a join, in puppet units.
export const op = {
  union: (...f) => box((x, y, z) => { let d = Infinity; for (const g of f) d = Math.min(d, g(x, y, z)); return d; }, join(...f.map((g) => g.box))),
  // Melted together, the join smoothed over k. Keep k under a quarter of the thinner part.
  blend: (k, ...f) => box((x, y, z) => {
    let d = f[0](x, y, z);
    for (let i = 1; i < f.length; i++) { const e = f[i](x, y, z), h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * 0.25; }
    return d;
  }, pad(join(...f.map((g) => g.box)), k * 0.25 + 0.002)),
  // a with b scooped out: mouths, holes, tool lines.
  carve: (k, a, b) => box((x, y, z) => {
    const d1 = a(x, y, z), d2 = -b(x, y, z), h = Math.max(k - Math.abs(d1 - d2), 0) / k;
    return Math.max(d1, d2) + h * h * k * 0.25;
  }, a.box),
  intersect: (a, b) => box((x, y, z) => Math.max(a(x, y, z), b(x, y, z)), meet(a.box, b.box)),
  // A patch pressed onto base (a belly, a muzzle, a cheek), cut to region, `thickness` proud of it.
  skin: (base, region, thickness = 0.03, k = 0.03) => box((x, y, z) => {
    const d1 = base(x, y, z) - thickness, d2 = region(x, y, z), h = Math.max(k - Math.abs(d1 - d2), 0) / k;
    return Math.max(d1, d2) + h * h * k * 0.25;
  }, pad(meet(pad(base.box, thickness), region.box), k)),
  inflate: (f, r) => box((x, y, z) => f(x, y, z) - r, pad(f.box, r)),
  move: (f, dx, dy, dz) => { const b = f.box; return box((x, y, z) => f(x - dx, y - dy, z - dz), [b[0] + dx, b[1] + dy, b[2] + dz, b[3] + dx, b[4] + dy, b[5] + dz]); },
  rotateX: (f, a) => rotated(f, a, (p, c, s) => [p[0], c * p[1] - s * p[2], s * p[1] + c * p[2]]),
  rotateY: (f, a) => rotated(f, a, (p, c, s) => [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]),
  rotateZ: (f, a) => rotated(f, a, (p, c, s) => [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]),
  // Stretch about the origin. Multiplying by the smallest factor keeps the field from growing faster
  // than distance does, so the sculpt's coarse pass never skips a thin part.
  scale: (f, sx, sy, sz) => { const m = Math.min(sx, sy, sz), b = f.box; return box((x, y, z) => f(x / sx, y / sy, z / sz) * m, [b[0] * sx, b[1] * sy, b[2] * sz, b[3] * sx, b[4] * sy, b[5] * sz].map((v, i, a) => (i < 3 ? Math.min(v, a[i + 3]) : Math.max(v, a[i - 3])))); },
  // Volume-keeping squash (sy < 1) or stretch about height y0.
  squash: (f, sy, y0 = 0) => {
    const sx = 1 / Math.sqrt(sy), b = f.box;
    return box((x, y, z) => f(x / sx, y0 + (y - y0) / sy, z / sx) * Math.min(sx, sy), [b[0] * sx, y0 + (b[1] - y0) * sy, b[2] * sx, b[3] * sx, y0 + (b[4] - y0) * sy, b[5] * sx]);
  },
  // Mirror across x = 0 (build one ear, get the other).
  mirrorX: (f) => { const b = f.box; return box((x, y, z) => f(-x, y, z), [-b[3], b[1], b[2], -b[0], b[4], b[5]]); },
};

function rotated(f, a, turn) {
  const c = Math.cos(-a), s = Math.sin(-a), cf = Math.cos(a), sf = Math.sin(a);
  return box((x, y, z) => { const p = turn([x, y, z], c, s); return f(p[0], p[1], p[2]); }, boxOfPoints(corners(f.box).map((p) => turn(p, cf, sf))));
}

// ---------------------------------------------------------------------------------------------------
// Noise and the hand-made touch: lumps of uneven pressure and thumb dents, baked into the shape.

export function hash3(x, y, z, seed) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise3(x, y, z, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf), l = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k, seed);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}

// lumps: uneven pressure all over (size = spacing, amount = depth). dents: n thumb presses.
export function handmade(f, { seed = 1, size = 0.35, amount = 0.012, dents = 0, dentSize = 0.12 } = {}) {
  const pres = [], b = f.box;
  for (let i = 0; i < dents * 8 && pres.length < dents; i++) {
    const p = [b[0] + (b[3] - b[0]) * hash3(i, 1, 7, seed), b[1] + (b[4] - b[1]) * hash3(i, 2, 7, seed), b[2] + (b[5] - b[2]) * hash3(i, 3, 7, seed)];
    if (Math.abs(f(p[0], p[1], p[2])) < dentSize * 0.5) pres.push(p);
  }
  const s = 1 / size;
  return box((x, y, z) => {
    let d = f(x, y, z);
    if (d > amount * 4 + 0.02) return d;
    d += amount * (noise3(x * s, y * s, z * s, seed) * 0.75 + noise3(x * s * 2.3, y * s * 2.3, z * s * 2.3, seed + 9) * 0.25);
    for (const p of pres) { const q = Math.hypot(x - p[0], y - p[1], z - p[2]) / dentSize; if (q < 1) d += amount * 1.6 * (1 - q * q) * (1 - q * q); }
    return d;
  }, pad(b, amount * 1.6 + 0.01));
}

// Where a ray from `from` (inside f, such as the middle of a head) going out along `dir` leaves the
// surface, pushed `sink` back into it: for seating eyes, brows, nostrils and speckles exactly on a
// face instead of guessing their depth. step: how far out it looks first.
export function onSurface(f, from, dir, sink = 0, step = 0.01) {
  if (!(f(...from) < 0)) throw new Error(`onSurface: start inside the shape (the point ${from.join(', ')} is outside)`);
  const l = Math.hypot(...dir), d = dir.map((v) => v / l), at = (t) => f(from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t);
  let lo = 0, hi = step;
  while (at(hi) < 0 && hi < 100) { lo = hi; hi *= 1.5; }
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (at(m) < 0) lo = m; else hi = m; }
  const t = (lo + hi) / 2 - sink;
  return [0, 1, 2].map((k) => from[k] + d[k] * t);
}

// A shape written in another unit (size of ours to one of its own), seen in puppet units.
export const inUnits = (f, size) => (size === 1 ? f : box((x, y, z) => f(x * size, y * size, z * size) / size, f.box.map((v) => v / size)));

export const boxes = { pad, join, meet };
