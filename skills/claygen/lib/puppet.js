// puppet.js: a clay puppet as parts in a hierarchy, with named poses and clips stepped on twos.
//
// A model file builds parts in model space ("puppet units", about 1 tall, standing on y = 0,
// facing +Z). Each part has a pivot (where it joins its parent) and an optional rest turn. Pieces
// are written where they sit in the model before any turn, so a head is modelled upright and then
// tilted by its part's rest turn.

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
// legs/arms: [left, right] part names. Swing in radians.
export function walkCycle({ legs = ['legL', 'legR'], arms = ['armL', 'armR'], body = 'body', swing = 0.45, bob = 0.03 } = {}) {
  const side = (s) => ({
    [legs[0]]: { turn: [s * swing, 0, 0] }, [legs[1]]: { turn: [-s * swing, 0, 0] },
    [arms[0]]: { turn: [-s * swing * 0.8, 0, 0] }, [arms[1]]: { turn: [s * swing * 0.8, 0, 0] },
  });
  return {
    poses: { 'walk-a': side(1), 'walk-b': side(-1), 'walk-pass': { [body]: { move: [0, bob, 0] } } },
    clip: { loop: true, ease: 'inOut', keys: [[0, 'walk-a'], [3, 'walk-pass'], [6, 'walk-b'], [9, 'walk-pass'], [12, 'walk-a']] },
  };
}
