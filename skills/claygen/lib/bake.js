// bake.js: a model file -> a GLB and a description of it.
//
// Runs the model's build(), sculpts every piece, and writes one node per part (in its hierarchy,
// with pivots), a "<part>.clay" child holding that part's meshes (so a squash scales only the
// part's own clay, never its children), and clips as STEP animations sampled on twos.

import { sd, op, onSurface, noise3, boxes, inUnits } from './shapes.js';
import { sculptPiece } from './sculpt.js';
import { Part, piece, bead, sampleClip, walkCycle, ease, bendOf } from './puppet.js';
import { GlbBuilder, hexToLinear, minMax, quat } from './glb.js';

// A piece named so it can be found in the model file: its seed, colour and the centre of its bounds.
const pieceName = (pc, unit = 1) => {
  const b = pc.shape.box, c = [0, 1, 2].map((k) => +((b[k] + b[k + 3]) / 2 * unit).toFixed(unit < 1 ? 3 : 2));
  return `piece seed ${pc.opts.seed ?? 1} (#${(pc.colour >>> 0).toString(16).padStart(6, '0')}, at ${c.join(', ')})`;
};

const CLAY_DEFAULTS = { detail: 1, prints: 0.6, scale: 4, boil: 0.004, shine: 0.3, tint: 0.5, wax: 1 };

function sphere(radius, w = 24, h = 16) {
  const pos = [], nrm = [], idx = [];
  for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
    const u = i / w, v = j / h, x = -Math.cos(u * Math.PI * 2) * Math.sin(v * Math.PI), y = Math.cos(v * Math.PI), z = Math.sin(u * Math.PI * 2) * Math.sin(v * Math.PI);
    pos.push(x * radius, y * radius, z * radius); nrm.push(x, y, z);
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = j * (w + 1) + i, b = a + w + 1;
    if (j !== 0) idx.push(a, b, a + 1);
    if (j !== h - 1) idx.push(a + 1, b, b + 1);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), colors: null, indices: new Uint16Array(idx) };
}

// The toolkit for a model written in meters. `size` is about how big the whole model is (its longest side):
// it becomes one puppet unit, so lumps, dents and the clay's marks suit the model whatever its size, while
// every length in the model file is its real one and `detail` is cells per meter. Shapes stay in meters
// until a piece is made of them, so a shape a model file writes itself works too.
function inMeters(kit, size) {
  if (!(size > 0)) throw new Error('meters(size): give about how big the model is, in meters (its longest side)');
  const { root } = kit;
  if (root.metric && root.unit !== size) throw new Error('meters() was called twice with different sizes: call it once and use the toolkit it returns');
  root.unit = size; root.metric = true;
  return {
    ...kit,
    sd: { ...sd, box: (cx, cy, cz, hx, hy, hz, r = 0.02 * size) => sd.box(cx, cy, cz, hx, hy, hz, r),
      cylinder: (cx, cy, cz, radius, halfHeight, r = 0.02 * size, axis = 'y') => sd.cylinder(cx, cy, cz, radius, halfHeight, r, axis) },
    op: { ...op, skin: (base, region, thickness = 0.03 * size, k = 0.03 * size) => op.skin(base, region, thickness, k) },
    onSurface: (f, from, dir, sink = 0) => onSurface(f, from, dir, sink, 0.01 * size),
    piece: (shape, colour, opts = {}) => piece(inUnits(shape, size), colour, { ...opts,
      ...(opts.detail != null ? { detail: opts.detail * size } : {}), ...(opts.floor != null ? { floor: opts.floor / size } : {}) }),
    bead: (at, radius, colour, opts) => bead(at.map((v) => v / size), radius / size, colour, opts),
    walkCycle: (o = {}) => walkCycle({ bob: 0.03 * size, ...o }, root),
  };
}
const posesInUnits = (poses, unit) => (unit === 1 ? poses : Object.fromEntries(Object.entries(poses).map(([name, pose]) => [name,
  Object.fromEntries(Object.entries(pose).map(([part, me]) => [part, me.move ? { ...me, move: me.move.map((v) => v / unit) } : me]))])));

// How thick a shape is: twice the depth of the deepest point in it. Found from the best of a coarse grid
// by steps that shrink, since a thin line may slip between the grid's points.
function thickness(f) {
  const b = f.box, N = 12, size = [0, 1, 2].map((k) => (b[k + 3] - b[k]) / N), seen = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) { const p = [b[0] + i * size[0], b[1] + j * size[1], b[2] + k * size[2]]; seen.push([f(...p), p]); }
  let depth = 0;
  for (let [d, p] of seen.sort((a, c) => a[0] - c[0]).slice(0, 12)) {
    for (let step = Math.max(...size); step > Math.min(...size) / 400;) {
      let best = null;
      for (let k = 0; k < 3; k++) for (const s of [-step, step]) { const q = [...p]; q[k] += s; const e = f(...q); if (e < (best ? best[0] : d)) best = [e, q]; }
      if (best) [d, p] = best; else step /= 2;
    }
    depth = Math.max(depth, -d);
  }
  return depth > 0 ? 2 * depth : Infinity;
}

// Run a model module's build() and return its parts, poses and clips.
export async function runModel(mod) {
  const root = new Part('root');
  const toolkit = { sd, op, onSurface, noise3, piece, bead, root, walkCycle: (o) => walkCycle(o, root), ease };
  toolkit.meters = (size) => inMeters(toolkit, size);
  const out = (await mod.build(toolkit)) || {};
  return { root, poses: posesInUnits(out.poses || {}, root.unit), clips: out.clips || {}, meta: mod.meta || {} };
}

export async function bake(mod, { name, height = null, detailScale = 1, draft = false, log = () => {} } = {}) {
  const t0 = Date.now();
  const { root, poses, clips, meta } = await runModel(mod);
  name = name || meta.name || 'model';
  height = height ?? meta.height ?? null;
  const parts = root.all();
  const warnings = [], notes = [];
  // World (model-space, rest, unturned) pivot of each part.
  const pivot = new Map(); for (const p of parts) pivot.set(p, p.at);
  // Glass and water darken nothing near them (they let the light through).
  const clear = (pc) => !!(pc.opts.glass || pc.opts.water);
  const clayShapes = parts.flatMap((p) => p.pieces.filter((x) => x.kind === 'clay' && !clear(x)).map((x) => x.shape));

  // Sculpt.
  const meshes = new Map(), weights = []; let triangles = 0;
  for (const p of parts) {
    const list = [];
    for (const pc of p.pieces) {
      let grow = 1;   // how many times the triangles it has at full detail
      if (pc.kind === 'clay') {
        const o = pc.opts, b = pc.shape.box, span = Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
        // cells: at least this many across its thickness (a slanted line's own, not its box's), in a draft too.
        const least = o.cells ? o.cells / Math.min(span, thickness(pc.shape)) : 0, detail = Math.max((o.detail ?? 64) * detailScale, least);
        grow = (Math.max(o.detail ?? 64, least) / detail) ** 2;
        const reach = Math.max(0.08, span * 0.28);
        const near = clayShapes.filter((s) => s !== pc.shape && boxes.meet(boxes.pad(s.box, reach), b).every((v, i, a) => i >= 3 || v <= a[i + 3]));
        const g = sculptPiece(pc.shape, { seed: o.seed ?? 1, lumps: clear(pc) ? 0 : o.lumps ?? 1, dents: clear(pc) ? 0 : o.dents ?? 2, detail, floor: o.floor === undefined ? null : o.floor, ao: clear(pc) ? 0 : o.ao ?? 1, others: clear(pc) ? [] : near });
        if (g.clipped) warnings.push(`${p.name}: a piece was cut off at the edge of its sculpting box`);
        // Glass is thin by design: it needs only 2 cells across (fewer leaves holes).
        if (span / g.cell < (clear(pc) ? 2 : 4) - 0.01) warnings.push(`${p.name}: ${pieceName(pc, root.unit)} is only ${(span / g.cell).toFixed(1)} cells across; raise its detail`);
        if (!g.positions.length) { warnings.push(`${p.name}: a piece came out empty`); continue; }
        list.push({ g, material: clear(pc) ? { kind: 'clay', colour: pc.colour, [o.glass ? 'glass' : 'water']: true } : { kind: 'clay', colour: pc.colour, ...CLAY_DEFAULTS, ...(o.material || {}) } });
      } else {
        const g = sphere(pc.radius);
        for (let i = 0; i < g.positions.length; i += 3) { g.positions[i] += pc.at[0]; g.positions[i + 1] += pc.at[1]; g.positions[i + 2] += pc.at[2]; }
        list.push({ g, material: { kind: 'bead', colour: pc.colour, gloss: pc.opts.gloss ?? 1 } });
      }
      const g = list[list.length - 1].g, n = g.indices.length / 3;
      weights.push([n, grow, `${p.name}: ${pc.kind === 'clay' ? pieceName(pc, root.unit) : 'a bead'}`]);
      // Into the part's own space: relative to its pivot.
      const [px, py, pz] = pivot.get(p);
      for (let i = 0; i < g.positions.length; i += 3) { g.positions[i] -= px; g.positions[i + 1] -= py; g.positions[i + 2] -= pz; }
      triangles += g.indices.length / 3;
    }
    meshes.set(p, list);
    log(`sculpted ${p.name}`);
  }

  // Size and scale, from the rest pose (turns included).
  const restMatrix = new Map();
  const mul = (a, b) => { const r = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return r; };
  const trs = (t, q, s = [1, 1, 1]) => {
    const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    return [(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0, (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
  };
  const local = (p) => { const par = p.parent ? pivot.get(p.parent) : [0, 0, 0], a = pivot.get(p); return [a[0] - par[0], a[1] - par[1], a[2] - par[2]]; };
  for (const p of parts) restMatrix.set(p, mul(p.parent ? restMatrix.get(p.parent) : trs([0, 0, 0], [0, 0, 0, 1]), trs(local(p), quat(p.turn))));
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const m = restMatrix.get(p);
    for (const { g } of meshes.get(p)) for (let i = 0; i < g.positions.length; i += 3) {
      const x = g.positions[i], y = g.positions[i + 1], z = g.positions[i + 2];
      const w = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], w[k]); mx[k] = Math.max(mx[k], w[k]); }
    }
  }
  const tall = mx[1] - Math.max(mn[1], 0);
  const scale = height ? height / tall : root.unit;   // written in meters, a model is already its real size
  const far = (v) => (v * root.unit).toFixed(root.unit < 1 ? 3 : 2);
  if (mn[1] < -0.05) warnings.push(`it reaches ${far(-mn[1])} below the floor (y = 0)`);
  // A fish, a bird or a wreath floats by design: meta.floats says so.
  if (mn[1] > 0.01 && !meta.floats) warnings.push(`it floats ${far(mn[1])} above the floor (y = 0); if it's meant to (a fish, a bird, a wreath), say meta.floats: true`);
  // Too heavy, or (from a draft) going to be at full detail: say which pieces to lower first.
  // (Any other --detail is the size it's meant to be.)
  const tally = weights.map(([n, grow, name]) => [draft ? n * grow : n, name]), whole = tally.reduce((n, [t]) => n + t, 0), count = (n) => (draft ? Math.round(n / 100) * 100 : n).toLocaleString('en-US');
  if (whole > 30000) warnings.push(`${draft ? `about ${count(whole)} triangles at full detail` : `${count(whole)} triangles`}: over 30,000 is heavy for a phone; lower the detail of the heaviest pieces: ${
    tally.sort((a, b) => b[0] - a[0]).slice(0, 4).map(([n, name]) => `${name}, ${count(n)}`).join('; ')}`);
  // Eyes: props use beads too (baubles, berries, knobs, buttons). The eyes are the beads on a head, if
  // the model has one; with no head, a few beads may be eyes, but many are decoration. { eye: false }
  // leaves a bead out, { eye: true } counts it.
  const beadsOf = (ps) => ps.flatMap((p) => p.pieces.filter((x) => x.kind === 'bead' && x.opts.eye !== false));
  const heads = parts.filter((p) => /head|face/i.test(p.name));
  let eyes = beadsOf(heads);
  if (!eyes.length) { const all = beadsOf(parts); eyes = all.length <= 4 ? all : all.filter((b) => b.opts.eye === true); }
  if (eyes.length && eyes.reduce((s, b) => s + b.at[2], 0) / eyes.length < 0) warnings.push('its eyes face away from +Z: turn it to face +Z');

  // GLB.
  const B = new GlbBuilder(), J = B.json;
  J.nodes = []; J.meshes = []; J.materials = []; J.scenes = [{ name, nodes: [0] }]; J.scene = 0;
  const matIndex = new Map();
  const material = (m) => {
    const key = JSON.stringify(m);
    if (matIndex.has(key)) return matIndex.get(key);
    const c = hexToLinear(m.colour);
    const mat = m.kind === 'bead'
      ? { name: 'bead', pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: 0, roughnessFactor: 0.1 }, extras: { claygen: m } }
      : m.glass || m.water
        ? { name: m.glass ? 'glass' : 'water', alphaMode: 'BLEND', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...c, m.glass ? 0.18 : 0.35], metallicFactor: 0, roughnessFactor: m.glass ? 0.05 : 0.15 }, extras: { claygen: m } }
        : { name: 'clay', pbrMetallicRoughness: { baseColorFactor: [...c, 1], metallicFactor: 0, roughnessFactor: 0.75 }, extras: { claygen: m } };
    if (m.glow != null) mat.emissiveFactor = hexToLinear(m.glow).map((v) => v * Math.min(1, m.glowStrength ?? 1));
    J.materials.push(mat); matIndex.set(key, J.materials.length - 1); return J.materials.length - 1;
  };
  // Bending parts: a chain of bones from the pivot to the far end, in the part's own frame (its vertices are
  // already relative to its pivot), and each vertex weighted to the two bones nearest it by distance.
  const bendInfo = new Map(), childBone = new Map();
  for (const p of parts) {
    if (!p.bendBones) continue;
    let far = [0, 1e-6, 0], fd = 0;
    for (const { g } of meshes.get(p)) for (let i = 0; i < g.positions.length; i += 3) {
      const d = Math.hypot(g.positions[i], g.positions[i + 1], g.positions[i + 2]);
      if (d > fd) { fd = d; far = [g.positions[i], g.positions[i + 1], g.positions[i + 2]]; }
    }
    if (!(fd > 0)) { warnings.push(`${p.name}: a bending part needs pieces`); continue; }
    const N = p.bendBones, seg = fd / N, dir = far.map((v) => v / fd);
    bendInfo.set(p, { N, seg, dir, joints: Array.from({ length: N }, (_, i) => dir.map((v) => v * seg * i)), boneNodes: [] });
  }
  const boneOf = (b, at) => Math.max(0, Math.min(b.N - 1, Math.floor((at[0] * b.dir[0] + at[1] * b.dir[1] + at[2] * b.dir[2]) / b.seg)));
  // Each point blends its own bone with the joint on its side of the segment's middle: half and half at a
  // joint, all its own bone at the middle, so the clay bends smoothly with no crease anywhere along it.
  const skinOf = (b, pos) => {
    const n = pos.length / 3, joints = new Uint8Array(n * 4), weights = new Float32Array(n * 4), L = b.seg * b.N;
    for (let v = 0; v < n; v++) {
      const t = Math.max(0, Math.min(L - 1e-9, pos[v * 3] * b.dir[0] + pos[v * 3 + 1] * b.dir[1] + pos[v * 3 + 2] * b.dir[2]));
      const i = Math.min(b.N - 1, Math.floor(t / b.seg)), u = t / b.seg - i;
      const other = u < 0.5 ? i - 1 : i + 1;
      const w2 = other >= 0 && other < b.N ? (u < 0.5 ? 0.5 - u : u - 0.5) : 0;
      joints[v * 4] = i; joints[v * 4 + 1] = Math.max(0, Math.min(b.N - 1, other));
      weights[v * 4] = 1 - w2; weights[v * 4 + 1] = w2;
    }
    return { joints, weights };
  };
  J.nodes.push({ name, scale: [scale, scale, scale], children: [] });
  const nodeOf = new Map(), clayNodeOf = new Map();
  const sub3 = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
  for (const p of parts) {
    // A part on a bending one hangs from the bone its pivot falls in, so it follows the bend (a hand, a tail tip).
    const bp = p.parent && bendInfo.get(p.parent);
    let translation = local(p), parentNode = p.parent ? nodeOf.get(p.parent) : 0;
    if (bp) { const k = boneOf(bp, local(p)); childBone.set(p, bp.joints[k]); translation = sub3(local(p), bp.joints[k]); parentNode = bp.boneNodes[k]; }
    const node = { name: p.name, translation, rotation: quat(p.turn), children: [] };
    J.nodes.push(node); const ni = J.nodes.length - 1; nodeOf.set(p, ni);
    J.nodes[parentNode].children.push(ni);
    const b = bendInfo.get(p);
    if (b) for (let i = 0; i < b.N; i++) {
      J.nodes.push({ name: `${p.name}.bone${i}`, translation: i ? b.dir.map((v) => v * b.seg) : [0, 0, 0], children: [] });
      const bi = J.nodes.length - 1; b.boneNodes.push(bi);
      J.nodes[i ? b.boneNodes[i - 1] : ni].children.push(bi);
    }
    const list = meshes.get(p);
    if (list.length) {
      const prims = list.map(({ g, material: m }) => {
        const { min, max } = minMax(g.positions);
        const attributes = { POSITION: B.accessor(g.positions, 'VEC3', { target: 34962, min, max }), NORMAL: B.accessor(g.normals, 'VEC3', { target: 34962 }) };
        if (g.colors) attributes.COLOR_0 = B.accessor(g.colors, 'VEC3', { target: 34962 });
        if (b) { const sk = skinOf(b, g.positions); attributes.JOINTS_0 = B.accessor(sk.joints, 'VEC4', { target: 34962 }); attributes.WEIGHTS_0 = B.accessor(sk.weights, 'VEC4', { target: 34962 }); }
        return { attributes, indices: B.accessor(g.indices, 'SCALAR', { target: 34963 }), material: material(m) };
      });
      J.meshes.push({ name: p.name, primitives: prims });
      const meshNode = { name: `${p.name}.clay`, mesh: J.meshes.length - 1 };
      if (b) {
        // Inverse bind matrices: each bone's rest offset from the pivot, undone (column-major).
        const ibm = new Float32Array(b.N * 16);
        b.joints.forEach((j, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j[0], -j[1], -j[2], 1], i * 16));
        (J.skins ||= []).push({ name: p.name, joints: [...b.boneNodes], inverseBindMatrices: B.accessor(ibm, 'MAT4') });
        meshNode.skin = J.skins.length - 1;
      }
      J.nodes.push(meshNode);
      clayNodeOf.set(p, J.nodes.length - 1); node.children.push(J.nodes.length - 1);
    }
  }
  for (const n of J.nodes) if (n.children && !n.children.length) delete n.children;

  // Clips.
  const clipInfo = [];
  if (Object.keys(clips).length) J.animations = [];
  for (const [cname, clip] of Object.entries(clips)) {
    if (!Array.isArray(clip.keys) || clip.keys.length < 2) throw new Error(`clip ${cname} needs at least two keys`);
    for (const k of clip.keys) for (const part of Object.keys(k[1] === 'rest' ? {} : poses[k[1]] || {})) {
      if (!parts.some((p) => p.name === part)) warnings.push(`pose ${k[1]} names a part that doesn't exist: ${part}`);
      const bendIn = poses[k[1]]?.[part]?.bend, owner = parts.find((p) => p.name === part);
      if (bendIn && owner && !owner.bendBones) warnings.push(`pose ${k[1]} bends ${part}, which can't bend: make it with .bend({ bones })`);
      if (bendIn && owner?.bendBones && Array.isArray(bendIn[0]) && bendIn.length > owner.bendBones) warnings.push(`pose ${k[1]} gives ${part} ${bendIn.length} bends, but it has ${owner.bendBones} bones`);
    }
    const frames = sampleClip(clip, poses);
    // A loop gets a closing key equal to its first frame, so its length is whole frames and its last
    // frame is held for its full time. Times are written a hair early, so a player that seeks to
    // exactly frame / fps (rounded in 32-bit floats) always lands on that frame.
    if (clip.loop) frames.push({ time: frames.length / (clip.fps || 12), pose: frames[0].pose });
    const times = new Float32Array(frames.map((f, i) => (i === 0 ? 0 : f.time - 1e-4)));
    const input = B.accessor(times, 'SCALAR', { min: [times[0]], max: [times[times.length - 1]] });
    const channels = [], samplers = [];
    const add = (node, path, values, type) => {
      samplers.push({ input, output: B.accessor(new Float32Array(values), type), interpolation: 'STEP' });
      channels.push({ sampler: samplers.length - 1, target: { node, path } });
    };
    for (const p of parts) {
      const t = [], r = [], s = [];
      for (const { pose } of frames) {
        const me = pose[p.name] || {}, par = p.parent ? pose[p.parent.name] || {} : {};
        const ps = par.squash ?? 1, sx = 1 / Math.sqrt(ps);
        const base = childBone.has(p) ? sub3(local(p), childBone.get(p)) : local(p), mv = me.move || [0, 0, 0];
        t.push(base[0] * sx + mv[0], base[1] * ps + mv[1], base[2] * sx + mv[2]);
        const turn = me.turn || [0, 0, 0];
        r.push(...quat([p.turn[0] + turn[0], p.turn[1] + turn[1], p.turn[2] + turn[2]]));
        const q = me.squash ?? 1, qs = 1 / Math.sqrt(q); s.push(qs, q, qs);
      }
      add(nodeOf.get(p), 'translation', t, 'VEC3');
      add(nodeOf.get(p), 'rotation', r, 'VEC4');
      const b = bendInfo.get(p);
      if (clayNodeOf.has(p) && !b) add(clayNodeOf.get(p), 'scale', s, 'VEC3');
      if (b) {
        if (frames.some(({ pose }) => (pose[p.name]?.squash ?? 1) !== 1)) warnings.push(`clip ${cname}: ${p.name} bends, so it can't squash`);
        for (let i = 0; i < b.N; i++) {
          const rb = [];
          for (const { pose } of frames) {
            const { even, per } = bendOf(pose[p.name]), pi = per[i] || [0, 0, 0];
            rb.push(...quat([even[0] / b.N + pi[0], even[1] / b.N + pi[1], even[2] / b.N + pi[2]]));
          }
          add(b.boneNodes[i], 'rotation', rb, 'VEC4');
        }
      }
    }
    // How far a planted walk carries the character in one cycle, at the model's real size.
    const stride = clip.stride > 0 ? { stride: +(clip.stride / root.unit * scale).toFixed(4) } : {};
    J.animations.push({ name: cname, channels, samplers, extras: { loop: !!clip.loop, fps: clip.fps || 12, frames: clip.loop ? frames.length - 1 : frames.length, ...stride } });
    const shown = clip.loop ? frames.length - 1 : frames.length;
    clipInfo.push({ name: cname, fps: clip.fps || 12, frames: shown, seconds: +(shown / (clip.fps || 12)).toFixed(3), loop: !!clip.loop, ...stride });
    if (clip.loop) {
      const first = clip.keys[0][1], last = clip.keys[clip.keys.length - 1][1];
      if (first !== last) warnings.push(`clip ${cname} loops, but ends on ${last} and starts on ${first}: it will jump`);
    }
  }
  const volumes = {};
  for (const p of parts) for (const [vn, box] of Object.entries(p.volumes || {})) {
    if (volumes[vn]) warnings.push(`two volumes are called ${vn}`);
    volumes[vn] = { part: p.name, box };
  }
  J.scenes[0].extras = { claygen: { height: +(tall * scale).toFixed(4), puppetScale: +scale.toFixed(6), clips: clipInfo.length, ...(meta.floats ? { floats: true } : {}), ...(Object.keys(volumes).length ? { volumes } : {}) } };

  const info = {
    name,
    height: +(tall * scale).toFixed(4),
    size: { width: +((mx[0] - mn[0]) * scale).toFixed(4), height: +(tall * scale).toFixed(4), depth: +((mx[2] - mn[2]) * scale).toFixed(4) },
    triangles,
    parts: parts.map((p) => ({ name: p.name, parent: p.parent ? p.parent.name : null, pivot: p.at.map((v) => +(v * scale).toFixed(4)), pieces: p.pieces.length, ...(p.socket ? { attach: true } : {}) })).filter((p) => p.name !== 'root' || p.pieces > 0),
    poses: Object.keys(poses),
    clips: clipInfo,
    ...(Object.keys(volumes).length ? { volumes } : {}),
    reference: meta.reference || null,
    look: { light: meta.light || 'studio', backdrop: meta.backdrop ?? null },
    buildSeconds: +((Date.now() - t0) / 1000).toFixed(2),
    warnings, notes,
  };
  return { glb: B.build(), info };
}
