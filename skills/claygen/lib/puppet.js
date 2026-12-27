// puppet.js: a clay puppet as parts in a hierarchy, with named poses and clips stepped on twos.
//
// A model file builds parts in model space ("puppet units", about 1 tall, standing on y = 0,
// facing +Z). Each part has a pivot (where it joins its parent) and an optional rest turn. Pieces
// are written where they sit in the model before any turn, so a head is modelled upright and then
// tilted by its part's rest turn.

import { quat } from './glb.js';

export class Part {
  constructor(name, { at = [0, 0, 0], turn = [0, 0, 0], parent = null } = {}) {
    this.unit = parent ? parent.unit : 1;   // the model file's lengths, to a puppet unit: see meters() in bake.js
    this.name = name; this.at = at.map((v) => v / this.unit); this.turn = turn; this.parent = parent;
    this.pieces = []; this.children = []; this.socket = false; this.volumes = {};
  }
  // A named space in the model (a tank's water, a box's inside), [x0, y0, z0, x1, y1, z1] in model space at
  // rest, so a scene can put things in it: in: 'tank.water'. It moves with the whole model, not this part.
  volume(name, box) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`volume ${name}: use letters, digits, - and _ (no dots)`);
    if (!Array.isArray(box) || box.length !== 6 || box.some((v) => typeof v !== 'number')) throw new Error(`volume ${name}: give [x0, y0, z0, x1, y1, z1]`);
    this.volumes[name] = box.map((v) => v / this.unit); return this;
  }
  add(...pieces) { for (const p of pieces) { if (!p || !p.kind) throw new Error(`${this.name}.add: not a piece`); this.pieces.push(p); } return this; }
  part(name, opts = {}) { const p = new Part(name, { ...opts, parent: this }); this.children.push(p); return p; }
  // A part that bends, like a clay puppet's wire armature: a chain of `bones` along it, from its pivot to its
  // far end. Poses bend it with `bend: [x, y, z]` (spread evenly along the chain: a curve, like a tail) or
  // `bend: [[x, y, z], ...]` (one turn per bone, from the pivot out: an elbow). A bending part can't squash.
  bend({ bones = 3 } = {}) {
    if (!(Number.isInteger(bones) && bones >= 2 && bones <= 8)) throw new Error(`${this.name}.bend: bones is 2 to 8`);
    this.bendBones = bones; return this;
  }
  // An empty attach point (a hand, the top of the head) for a game to hang things on.
  attach(name, at) { const p = this.part(name, { at }); p.socket = true; return p; }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
}

// A sculpted clay piece. colour: 0xRRGGBB (sRGB). opts: seed, lumps, dents, detail, floor, ao,
// and material: { detail, prints, scale, boil, shine, tint, wax } for the clay surface in the kit.
// glass: true or water: true makes it clear, like real glass or clear resin on a set (a tank, a window
// pane, a puddle), with a faint tint of its colour; it gets no clay surface and darkens nothing near it.
export const piece = (shape, colour, opts = {}) => ({ kind: 'clay', shape, colour, opts });
// A glossy bead (an eye, a button, a nose bead): a smooth sphere. opts: gloss, and eye: false for a
// bead that isn't an eye (a bauble, a berry, a knob), so the eye check leaves it out.
export const bead = (at, radius, colour = 0x16100c, opts = {}) => ({ kind: 'bead', at, radius, colour, opts });

export const ease = {
  step: () => 0,
  linear: (t) => t,
  inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  out: (t) => 1 - (1 - t) * (1 - t),
  back: (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

// The pose of every part at one frame: { part: { turn, move, squash } }, as offsets from rest.
function poseAt(clip, poses, frame) {
  const keys = clip.keys;
  const get = (name) => { if (name !== 'rest' && !poses[name]) throw new Error(`clip uses an unknown pose: ${name}`); return name === 'rest' ? {} : poses[name]; };
  if (frame <= keys[0][0]) return get(keys[0][1]);
  for (let i = 0; i < keys.length - 1; i++) {
    const [f0, p0, e0] = keys[i], [f1, p1] = keys[i + 1];
    if (frame >= f0 && frame < f1) {
      const t = (ease[e0 || clip.ease || 'inOut'] || ease.inOut)((frame - f0) / (f1 - f0));
      return mix(get(p0), get(p1), t);
    }
  }
  return get(keys[keys.length - 1][1]);
}
function mix(a, b, t) {
  const out = {};
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const pa = a[name] || {}, pb = b[name] || {};
    const v3 = (x, y) => [0, 1, 2].map((i) => (x?.[i] || 0) + ((y?.[i] || 0) - (x?.[i] || 0)) * t);
    out[name] = { turn: v3(pa.turn, pb.turn), move: v3(pa.move, pb.move), squash: (pa.squash ?? 1) + ((pb.squash ?? 1) - (pa.squash ?? 1)) * t };
    // A bend, evenly spread or per bone, blended the same way.
    const ea = bendOf(pa), eb = bendOf(pb);
    if (pa.bend || pb.bend || pa.bendEven || pb.bendEven) {
      out[name].bendEven = v3(ea.even, eb.even);
      out[name].bendPer = Array.from({ length: Math.max(ea.per.length, eb.per.length) }, (_, i) => v3(ea.per[i], eb.per[i]));
    }
  }
  return out;
}

// A pose's bend as { even: [x, y, z], per: [[x, y, z], ...] }, from `bend` (either form) or a blend of them.
export function bendOf(me = {}) {
  if (me.bendEven || me.bendPer) return { even: me.bendEven || [0, 0, 0], per: me.bendPer || [] };
  const b = me.bend;
  if (!b) return { even: [0, 0, 0], per: [] };
  return Array.isArray(b[0]) ? { even: [0, 0, 0], per: b } : { even: b, per: [] };
}

// Every frame of a clip, sampled at its fps (12 is on twos), ready to be written as STEP keys.
// Returns [{ time, pose }] with one entry per frame; a loop leaves out the frame that repeats frame 0.
export function sampleClip(clip, poses) {
  const fps = clip.fps || 12, last = clip.keys[clip.keys.length - 1][0];
  const frames = clip.loop ? last : last + 1, out = [];
  for (let f = 0; f < frames; f++) out.push({ time: f / fps, pose: poseAt(clip, poses, f) });
  return out;
}

// A walk cycle on twos, as poses and a clip, for a puppet with legs and arms parts.
// legs/arms: [left, right] part names. Swing in radians. armSwing: how far the arms swing, to the legs' 1.
// name: what its poses' names start with. planted, run, feet, front: see plantedWalk. root (given by the bake) is the model, to find its legs in.
export function walkCycle({ legs = ['legL', 'legR'], arms, body = 'body', swing, bob = 0.03, frames = 12, armSwing = 0.8,
  planted = false, run = false, feet = null, front = null, leap, lift, name = run ? 'run' : 'walk' } = {}, root = null) {
  if (!(Number.isInteger(frames) && frames >= 4 && frames <= 48)) throw new Error('walkCycle: frames is a whole number, 4 to 48');
  if (run && frames < 8) throw new Error('walkCycle: a run needs 8 frames or more, to have both feet in the air between steps');
  if (planted || run) return plantedWalk({ name, legs, arms: arms ?? (front ? [] : ['armL', 'armR'].filter((n) => root?.all().some((q) => q.name === n))), body, swing: swing ?? (run ? 0.7 : 0.45), frames, armSwing, run, feet, front, leap, lift }, root);
  if (feet || front || leap != null || lift != null) throw new Error('walkCycle: feet, front, leap and lift go with planted: true (or run: true)');
  arms = arms ?? ['armL', 'armR']; swing = swing ?? 0.45;
  const side = (s) => ({
    [legs[0]]: { turn: [s * swing, 0, 0] }, [legs[1]]: { turn: [-s * swing, 0, 0] },
    [arms[0]]: { turn: [-s * swing * armSwing, 0, 0] }, [arms[1]]: { turn: [s * swing * armSwing, 0, 0] },
  });
  return {
    poses: { [`${name}-a`]: side(1), [`${name}-b`]: side(-1), [`${name}-pass`]: { [body]: { move: [0, bob, 0] } } },
    clip: { loop: true, ease: 'inOut', keys: [[0, `${name}-a`], [frames / 4, `${name}-pass`], [frames / 2, `${name}-b`], [frames * 3 / 4, `${name}-pass`], [frames, `${name}-a`]] },
  };
}

// A walk or a run whose feet stay where they're put: a pose for every frame, worked out from the legs as
// they're sculpted. Each foot on the floor travels back at one even pace, the body rides at the height that
// keeps it there, and the other foot is lifted past. The clip's `stride` is how far the ground goes by in
// one cycle, in the model file's own lengths: a game that moves the character that far per cycle sees no slide.
//   feet:  [left, right] parts at the ankles, children of the legs: kept level as the legs swing
//   front: [left, right] front legs, for an animal on four: a trot (each goes with the back leg across from it)
//   run:   each foot is down for a third of the cycle and the body is in the air between; leap: how high
//   lift:  how high a foot is lifted on its way forward
function plantedWalk({ name, legs, arms, body, swing, frames, armSwing, run, feet, front, leap, lift }, root) {
  const U = root?.unit ?? 1, all = root ? root.all() : [], find = (n) => {
    const p = all.find((q) => q.name === n); if (!p) throw new Error(`walkCycle: no part called ${n}`); return p; };
  if (!root) throw new Error('walkCycle: planted needs the walkCycle given to build()');
  if (!(swing > 0 && swing <= 1.2)) throw new Error('walkCycle: a planted swing is over 0, up to 1.2');
  const down = run ? 0.34 : 0.5, rise = (leap ?? 0.05 * U) / U, up = (lift ?? 0.035 * U) / U;
  // Where a leg's sole is with the leg turned: every point of the leg and what hangs from it, near its
  // underside, as [height, how far forward].
  const legOf = (name, foot) => {
    const leg = find(name), ankle = foot ? find(foot) : null, parts = leg.all(); let points = parts.flatMap((p) => underside(p).map((v) => [p, v]));
    if (!points.length) throw new Error(`walkCycle: sculpt ${name} before calling it (planted reads the legs' shape)`);
    const place = (angle) => points.map(([part, v]) => {
      let q = v;
      for (let p = part; p; p = p.parent) {
        const t = p === leg ? -angle : p === ankle ? angle : 0;
        q = turned(q, quat([p.turn[0] + t, p.turn[1], p.turn[2]]), p.at);
      }
      return q;
    });
    const low = (at) => at.reduce((k, v, i) => (v[1] < at[k][1] ? i : k), 0);
    // Only the points that are ever the lowest matter.
    const ever = new Set(); for (let a = -1.25; a <= 1.25; a += 0.025) ever.add(low(place(a)));
    points = points.filter((_, i) => ever.has(i));
    // The step at a swing: the leg from its furthest forward to its furthest back, and how far the ground
    // under it has gone by at each angle on the way (the point that's down stays put as the leg rolls over it).
    const step = (s) => {
      const N = 48, out = []; let gone = 0, was = null;
      for (let i = 0; i <= N; i++) {
        const angle = s * (1 - 2 * i / N), at = place(angle), k = low(at);
        if (was) gone += ((was.at[was.k][2] - at[was.k][2]) + (was.at[k][2] - at[k][2])) / 2;
        out.push({ angle, low: at[k][1], gone }); was = { at, k };
      }
      return out;
    };
    let up = leg.parent; while (up && up.name !== body) up = up.parent;   // legs that hang from the body ride with it
    return { name, foot, rides: !!up, step, low: (angle) => { const at = place(angle); return at[low(at)][1]; } };
  };
  const between = (path, gone) => { let i = 1; while (i < path.length - 1 && path[i].gone < gone) i++; const a = path[i - 1], b = path[i], t = (gone - a.gone) / ((b.gone - a.gone) || 1); return a.angle + (b.angle - a.angle) * Math.min(1, Math.max(0, t)); };
  const back = legs.map((n, i) => ({ ...legOf(n, feet?.[i]), phase: i / 2 }));
  for (const l of back) l.path = l.step(swing);
  const travel = (back[0].path.at(-1).gone + back[1].path.at(-1).gone) / 2;
  if (!(travel > 0)) throw new Error('walkCycle: the legs take no step (do they hang down from their pivots?)');
  // Front legs swing as far as it takes to cover the same ground, whatever their length.
  const fore = (front || []).map((n, i) => {
    const l = { ...legOf(n, null), phase: (i + 1) / 2 }; let a = 0.02, b = 1.2;
    for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (l.step(m).at(-1).gone < travel) a = m; else b = m; }
    return { ...l, path: l.step((a + b) / 2) };
  });
  const every = [...back, ...fore], poses = {}, keys = [];
  const ends = (l) => [l.path[0].low, l.path.at(-1).low];
  for (let f = 0; f <= frames; f++) {
    if (f === frames) { keys.push([f, `${name}-0`]); break; }
    const pose = {}, now = every.map((l) => {
      const ph = (f / frames + l.phase) % 1, on = ph < down - 1e-9, s = l.path[0].angle, u = on ? ph / down : (ph - down) / (1 - down);
      const angle = on ? between(l.path, u * l.path.at(-1).gone) : -s + 2 * s * ease.inOut(u);
      return { l, on, u, angle, low: l.low(angle) };
    });
    const standing = now.filter((n) => n.on);
    // On the floor the body is as low as its standing legs need; in the air it goes from one landing to the next.
    let height;
    if (standing.length) height = -Math.max(...standing.map((n) => n.low));
    else {
      const w = ((f / frames) % 0.5 - down) / (0.5 - down), [land, off] = back.reduce(([a, b], l) => { const [x, y] = ends(l); return [a - x / 2, b - y / 2]; }, [0, 0]);
      height = off + (land - off) * w + rise * 4 * w * (1 - w);
    }
    pose[body] = { move: [0, height * U, 0] };
    for (const { l, on, u, angle, low } of now) {
      const over = low + (l.rides ? height : 0), move = on ? -over : Math.max(0, up * Math.sin(Math.PI * u) - over);
      pose[l.name] = { turn: [-angle, 0, 0], ...(Math.abs(move) > 1e-6 ? { move: [0, move * U, 0] } : {}) };
      if (l.foot) pose[l.foot] = { turn: [angle, 0, 0] };
    }
    arms.forEach((n, i) => { pose[n] = { turn: [now[i].angle * armSwing, 0, 0] }; });
    poses[`${name}-${f}`] = pose; keys.push([f, `${name}-${f}`, 'step']);
  }
  return { poses, clip: { loop: true, keys, stride: +(travel / down * U).toFixed(4) }, stride: +(travel / down * U).toFixed(4) };
}
const turned = (v, [x, y, z, w], at) => {
  const p = [v[0] - at[0], v[1] - at[1], v[2] - at[2]], t = [2 * (y * p[2] - z * p[1]), 2 * (z * p[0] - x * p[2]), 2 * (x * p[1] - y * p[0])];
  return [p[0] + w * t[0] + y * t[2] - z * t[1] + at[0], p[1] + w * t[1] + z * t[0] - x * t[2] + at[1], p[2] + w * t[2] + x * t[1] - y * t[0] + at[2]];
};
// Points on the lower half of a part's own clay (its pieces' surfaces, before any lumps).
function underside(part) {
  const out = [];
  for (const pc of part.pieces) {
    if (pc.kind === 'bead') { for (let i = 0; i < 12; i++) out.push([pc.at[0], pc.at[1] + pc.radius * Math.sin(-Math.PI * i / 11), pc.at[2] + pc.radius * Math.cos(-Math.PI * i / 11)]); continue; }
    const f = pc.shape, b = f.box, floor = pc.opts.floor ?? -Infinity, N = [14, 18, 22], cell = N.map((n, k) => (b[k + 3] - b[k]) / n), reach = Math.hypot(...cell) * 0.6, e = Math.min(...cell) * 0.2;
    for (let i = 0; i <= N[0]; i++) for (let j = 0; j <= N[1] / 2; j++) for (let k = 0; k <= N[2]; k++) {
      const p = [b[0] + i * cell[0], b[1] + j * cell[1], b[2] + k * cell[2]]; let d = f(...p);
      if (Math.abs(d) > reach) continue;
      for (let n = 0; n < 3; n++) {
        const g = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)], l = Math.hypot(...g) || 1;
        for (let m = 0; m < 3; m++) p[m] -= g[m] / l * d; d = f(...p);
      }
      if (Math.abs(d) < e) out.push([p[0], Math.max(p[1], floor), p[2]]);
    }
  }
  return out;
}
