// sculpt.js: a clay shape -> a mesh, in plain JavaScript (no three.js, no GPU).
//
// Surface nets over a grid, with one Newton step onto the true surface and normals taken from the
// field (so pieces melt smoothly), and contact shading worked out from the field and baked into
// vertex colours. Adapted from claymation's claykit.js sculpt() and occlusion():
//   claymation, Copyright (c) 2026 Narinthon Yangngam, MIT License, github.com/fournarin/claymation
//   The full licence is in ../kit/LICENSE-claymation.txt.

import { handmade, boxes } from './shapes.js';

// f: a shape from shapes.js. bounds: [x0, y0, z0, x1, y1, z1], by default the shape's own box.
// detail: grid cells per puppet unit (a thin part needs 4 or more cells across).
// Returns { positions, normals, colors, indices, cell, clipped } with typed arrays.
export function sculpt(f, { bounds = null, detail = 64, maxSamples = 4e6, ao = 1, aoReach = 0.25, floor = null, others = [] } = {}) {
  const b = bounds || boxes.pad(f.box, 2 / detail);
  const [x0, y0, z0, x1, y1, z1] = b;
  const vol = (x1 - x0) * (y1 - y0) * (z1 - z0);
  const cell = Math.max(1 / detail, Math.cbrt(vol / maxSamples));
  const nx = Math.ceil((x1 - x0) / cell) + 1, ny = Math.ceil((y1 - y0) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 1;
  const field = new Float32Array(nx * ny * nz), at = (i, j, k) => i + nx * (j + ny * k);
  // A coarse pass every S cells; fine samples only near the surface (a distance field can't jump).
  const S = 4, cx = Math.ceil((nx - 1) / S) + 1, cy = Math.ceil((ny - 1) / S) + 1, cz = Math.ceil((nz - 1) / S) + 1;
  const coarse = new Float32Array(cx * cy * cz);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) coarse[i + cx * (j + cy * k)] = f(x0 + i * S * cell, y0 + j * S * cell, z0 + k * S * cell);
  const far = cell * S * 1.2;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = coarse[Math.min(cx - 1, Math.round(i / S)) + cx * (Math.min(cy - 1, Math.round(j / S)) + cy * Math.min(cz - 1, Math.round(k / S)))];
    field[at(i, j, k)] = Math.abs(c) > far ? c : f(x0 + i * cell, y0 + j * cell, z0 + k * cell);
  }
  // If the shape touches the edge of the grid, it was cut off.
  let clipped = false;
  for (let k = 0; k < nz && !clipped; k++) for (let j = 0; j < ny && !clipped; j++) for (let i = 0; i < nx; i++) {
    if ((i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) && field[at(i, j, k)] < 0) { clipped = true; break; }
  }

  const vid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), cid = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [], nrm = [], idx = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = field[at(i + C[c][0], j + C[c][1], k + C[c][2])]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, bb] of E) {
      if ((v[a] < 0) === (v[bb] < 0)) continue;
      const t = v[a] / (v[a] - v[bb]);
      sx += C[a][0] + (C[bb][0] - C[a][0]) * t; sy += C[a][1] + (C[bb][1] - C[a][1]) * t; sz += C[a][2] + (C[bb][2] - C[a][2]) * t; n++;
    }
    let px = x0 + (i + sx / n) * cell, py = y0 + (j + sy / n) * cell, pz = z0 + (k + sz / n) * cell;
    const e = cell * 0.25;
    let gx = f(px + e, py, pz) - f(px - e, py, pz), gy = f(px, py + e, pz) - f(px, py - e, pz), gz = f(px, py, pz + e) - f(px, py, pz - e);
    const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
    const d = f(px, py, pz);
    if (Math.abs(d) < cell) { px -= gx * d; py -= gy * d; pz -= gz * d; }
    vid[cid(i, j, k)] = pos.length / 3;
    pos.push(px, py, pz); nrm.push(gx, gy, gz);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = field[at(i, j, k)] < 0;
    const quads = [
      [field[at(i + 1, j, k)] < 0, [cid(i, j - 1, k - 1), cid(i, j, k - 1), cid(i, j, k), cid(i, j - 1, k)]],
      [field[at(i, j + 1, k)] < 0, [cid(i - 1, j, k - 1), cid(i - 1, j, k), cid(i, j, k), cid(i, j, k - 1)]],
      [field[at(i, j, k + 1)] < 0, [cid(i - 1, j - 1, k), cid(i, j - 1, k), cid(i, j, k), cid(i - 1, j, k)]],
    ];
    for (const [other, q] of quads) {
      if (inside === other) continue;
      const a = vid[q[0]], bb = vid[q[1]], c = vid[q[2]], dd = vid[q[3]];
      if (a < 0 || bb < 0 || c < 0 || dd < 0) continue;
      if (inside) idx.push(a, bb, c, a, c, dd); else idx.push(a, c, bb, a, dd, c);
    }
  }
  const positions = new Float32Array(pos), normals = new Float32Array(nrm);
  const colors = ao > 0 ? occlusion(f, positions, normals, { strength: ao, reach: aoReach, floor, others }) : null;
  return { positions, normals, colors, indices: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), cell, clipped };
}

// Contact shading from the field: creases, under arms, where a piece meets the floor, and where it
// presses against `others` (neighbouring pieces, in the same coordinates).
function occlusion(f, pos, nrm, { strength = 1, reach = 0.25, floor = null, others = [] }) {
  const out = new Float32Array(pos.length);
  const field = (x, y, z) => {
    let d = f(x, y, z);
    if (floor != null) d = Math.min(d, y - floor);
    for (const g of others) d = Math.min(d, g(x, y, z));
    return d;
  };
  for (let v = 0; v < pos.length; v += 3) {
    let occ = 0, w = 1;
    for (let i = 1; i <= 5; i++) {
      const h = reach * i / 5;
      occ += w * Math.max(0, h - field(pos[v] + nrm[v] * h, pos[v + 1] + nrm[v + 1] * h, pos[v + 2] + nrm[v + 2] * h)) / reach;
      w *= 0.62;
    }
    const a = Math.max(0.25, 1 - strength * occ * 1.35);
    out[v] = a; out[v + 1] = a * 0.985 + 0.01 * (1 - a); out[v + 2] = a * 0.97;
  }
  return out;
}

// A shape -> a sculpted piece with the hand-made touch. The span-based sizes follow claymation's piece().
export function sculptPiece(f, { seed = 1, lumps = 1, dents = 2, detail = 64, floor = null, ao = 1, others = [] } = {}) {
  const b = f.box, span = Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  const shaped = lumps > 0 || dents > 0 ? handmade(f, { seed, size: Math.max(0.12, span * 0.35), amount: 0.006 * lumps + span * 0.008 * lumps, dents, dentSize: span * 0.22 }) : f;
  return sculpt(shaped, { detail, ao, aoReach: Math.max(0.08, span * 0.28), floor, others });
}
