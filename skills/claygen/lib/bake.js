// bake.js: a model file -> a GLB and a description of it.
//
// Runs the model's build(), sculpts every piece, and writes one node per part (in its hierarchy,
// with pivots), a "<part>.clay" child holding that part's meshes (so a squash scales only the
// part's own clay, never its children), and clips as STEP animations sampled on twos.

import { sd, op, onSurface, noise3, boxes } from './shapes.js';
import { sculptPiece } from './sculpt.js';
import { Part, piece, bead, sampleClip, walkCycle, ease } from './puppet.js';
import { GlbBuilder, hexToLinear, minMax, quat } from './glb.js';

// A piece named so it can be found in the model file: its seed, colour and the centre of its bounds.
const pieceName = (pc) => {
  const b = pc.shape.box, c = [0, 1, 2].map((k) => +((b[k] + b[k + 3]) / 2).toFixed(2));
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

// Run a model module's build() and return its parts, poses and clips.
export async function runModel(mod) {
  const root = new Part('root');
  const toolkit = { sd, op, onSurface, noise3, piece, bead, root, walkCycle, ease };
  const out = (await mod.build(toolkit)) || {};
  return { root, poses: out.poses || {}, clips: out.clips || {}, meta: mod.meta || {} };
}

export async function bake(mod, { name, height = null, detailScale = 1, log = () => {} } = {}) {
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
  const meshes = new Map(); let triangles = 0;
  for (const p of parts) {
    const list = [];
    for (const pc of p.pieces) {
      if (pc.kind === 'clay') {
        const o = pc.opts, detail = (o.detail ?? 64) * detailScale;
        const b = pc.shape.box, span = Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
        const reach = Math.max(0.08, span * 0.28);
        const near = clayShapes.filter((s) => s !== pc.shape && boxes.meet(boxes.pad(s.box, reach), b).every((v, i, a) => i >= 3 || v <= a[i + 3]));
        const g = sculptPiece(pc.shape, { seed: o.seed ?? 1, lumps: clear(pc) ? 0 : o.lumps ?? 1, dents: clear(pc) ? 0 : o.dents ?? 2, detail, floor: o.floor === undefined ? null : o.floor, ao: clear(pc) ? 0 : o.ao ?? 1, others: clear(pc) ? [] : near });
        if (g.clipped) warnings.push(`${p.name}: a piece was cut off at the edge of its sculpting box`);
        // Glass is thin by design: it needs only 2 cells across (fewer leaves holes).
        if (span / g.cell < (clear(pc) ? 2 : 4)) warnings.push(`${p.name}: ${pieceName(pc)} is only ${(span / g.cell).toFixed(1)} cells across; raise its detail`);
        if (!g.positions.length) { warnings.push(`${p.name}: a piece came out empty`); continue; }
        list.push({ g, material: clear(pc) ? { kind: 'clay', colour: pc.colour, [o.glass ? 'glass' : 'water']: true } : { kind: 'clay', colour: pc.colour, ...CLAY_DEFAULTS, ...(o.material || {}) } });
      } else {
        const g = sphere(pc.radius);
        for (let i = 0; i < g.positions.length; i += 3) { g.positions[i] += pc.at[0]; g.positions[i + 1] += pc.at[1]; g.positions[i + 2] += pc.at[2]; }
        list.push({ g, material: { kind: 'bead', colour: pc.colour, gloss: pc.opts.gloss ?? 1 } });
      }
      const g = list[list.length - 1].g;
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
  const scale = height ? height / tall : 1;
  if (mn[1] < -0.05) warnings.push(`it reaches ${(-mn[1]).toFixed(2)} below the floor (y = 0)`);
  // A fish, a bird or a wreath floats by design: meta.floats says so.
  if (mn[1] > 0.01 && !meta.floats) warnings.push(`it floats ${mn[1].toFixed(2)} above the floor (y = 0); if it's meant to (a fish, a bird, a wreath), say meta.floats: true`);
  if (triangles > 30000) warnings.push(`${triangles} triangles: over 30,000 is heavy for a phone; lower the detail`);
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
  J.nodes.push({ name, scale: [scale, scale, scale], children: [] });
  const nodeOf = new Map(), clayNodeOf = new Map();
  for (const p of parts) {
    const node = { name: p.socket ? p.name : p.name, translation: local(p), rotation: quat(p.turn), children: [] };
    J.nodes.push(node); const ni = J.nodes.length - 1; nodeOf.set(p, ni);
    (p.parent ? J.nodes[nodeOf.get(p.parent)] : J.nodes[0]).children.push(ni);
    const list = meshes.get(p);
    if (list.length) {
      const prims = list.map(({ g, material: m }) => {
        const { min, max } = minMax(g.positions);
        const attributes = { POSITION: B.accessor(g.positions, 'VEC3', { target: 34962, min, max }), NORMAL: B.accessor(g.normals, 'VEC3', { target: 34962 }) };
        if (g.colors) attributes.COLOR_0 = B.accessor(g.colors, 'VEC3', { target: 34962 });
        return { attributes, indices: B.accessor(g.indices, 'SCALAR', { target: 34963 }), material: material(m) };
      });
      J.meshes.push({ name: p.name, primitives: prims });
      J.nodes.push({ name: `${p.name}.clay`, mesh: J.meshes.length - 1 });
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
        const base = local(p), mv = me.move || [0, 0, 0];
        t.push(base[0] * sx + mv[0], base[1] * ps + mv[1], base[2] * sx + mv[2]);
        const turn = me.turn || [0, 0, 0];
        r.push(...quat([p.turn[0] + turn[0], p.turn[1] + turn[1], p.turn[2] + turn[2]]));
        const q = me.squash ?? 1, qs = 1 / Math.sqrt(q); s.push(qs, q, qs);
      }
      add(nodeOf.get(p), 'translation', t, 'VEC3');
      add(nodeOf.get(p), 'rotation', r, 'VEC4');
      if (clayNodeOf.has(p)) add(clayNodeOf.get(p), 'scale', s, 'VEC3');
    }
    J.animations.push({ name: cname, channels, samplers, extras: { loop: !!clip.loop, fps: clip.fps || 12, frames: clip.loop ? frames.length - 1 : frames.length } });
    const shown = clip.loop ? frames.length - 1 : frames.length;
    clipInfo.push({ name: cname, fps: clip.fps || 12, frames: shown, seconds: +(shown / (clip.fps || 12)).toFixed(3), loop: !!clip.loop });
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
