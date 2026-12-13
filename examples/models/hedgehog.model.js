// "A plump little clay hedgehog standing upright: cream face and tummy, rows of chunky brown spines over its
// back and the top of its head, bead eyes, a pink nose, a small smile, paws folded on its tummy. 0.2 m."
export const meta = { name: 'hedgehog', reference: '../concepts/hedgehog.png', light: 'golden', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, bead, root, onSurface }) {
  const CREAM = 0xf3dcae, FOOT = 0xf2cfa4, SPINE = 0x8a6548, SPINE2 = 0x6e4c34, NOSE = 0xf09aa0, DARK = 0x4a2a1c;
  const MAT = { detail: 1.6, prints: 1, shine: 0.2, scale: 5, wax: 0.6, tint: 0.7 };
  const FACE = { ...MAT, detail: 1.1, prints: 0.6 };
  const flat = (f) => op.intersect(f, sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001));

  const body = root.part('body');                         // pivot at the feet: a breath squashes from the floor
  // Body and head as one soft pear, the snout drawn out forward.
  const trunk = sd.ellipsoid(0, 0.38, 0, 0.36, 0.38, 0.32);
  const head = sd.ellipsoid(0, 0.74, 0.05, 0.27, 0.24, 0.25);
  const snout = sd.capsule([0, 0.7, 0.16], [0, 0.74, 0.38], 0.1, 0.055);
  const whole = op.blend(0.12, trunk, head);
  const form = op.blend(0.06, whole, snout);
  body.add(piece(flat(op.move(form, 0, 0.04, 0)), CREAM, { seed: 1, lumps: 0.5, dents: 1, detail: 48, floor: 0, material: MAT }));
  const shifted = op.move(form, 0, 0.04, 0);

  // Spines: a brown shell over the back and the top of the head, cut away from the face and tummy, with
  // rows of tapered spines pressed into it, sweeping back and down.
  const region = sd.sphere(0, 0.6, -0.56, 0.79);
  const shell = op.intersect(op.skin(op.move(whole, 0, 0.04, 0), region, 0.035, 0.02), sd.box(0, 0.7, 0, 1, 0.56, 1, 0.01));
  const C = [0, 0.62, -0.02], spines = [];
  const n = 140, golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * golden;
    const dir = [Math.cos(a) * r, y, Math.sin(a) * r];
    const p = onSurface(shell, C, dir, 0.01);
    const edge = region(...p);
    if (edge > -0.014 || p[1] < 0.2) continue;
    const back = [dir[0] * 0.45, dir[1] * 0.45 - 0.3, dir[2] * 0.45 - 0.6], l = Math.hypot(...back);
    const ax = back.map((v) => v / l), len = 0.1 + 0.02 * Math.sin(i * 1.7);
    spines.push(sd.capsule(p, [p[0] + ax[0] * len, p[1] + ax[1] * len, p[2] + ax[2] * len], edge > -0.06 ? 0.032 : 0.056, edge > -0.06 ? 0.018 : 0.026));
  }
  body.add(piece(op.blend(0.025, shell, op.union(...spines)), SPINE, { seed: 2, lumps: 0.5, dents: 1, detail: 72, material: { ...MAT, tint: 0.9 } }));
  // A few darker tips scattered through, as in a real coat.
  const tips = spines.filter((_, i) => i % 5 === 2);
  body.add(piece(op.union(...tips.map((s) => op.inflate(s, 0.004))), SPINE2, { seed: 3, lumps: 0.4, dents: 0, detail: 72, material: MAT }));

  // Feet: two flat ovals poking out in front.
  for (const s of [-1, 1]) {
    body.add(piece(flat(sd.ellipsoid(s * 0.14, 0.04, 0.12, 0.1, 0.07, 0.14)), FOOT, { seed: 10 + s, lumps: 0.6, dents: 1, detail: 85, floor: 0, material: MAT }));
  }
  // Paws folded on the tummy: their own parts, so they can lift with a breath.
  for (const [s, nm] of [[1, 'armL'], [-1, 'armR']]) {
    const sh = [s * 0.22, 0.52, 0.17];
    const arm = body.part(nm, { at: sh });
    arm.add(piece(op.blend(0.03, sd.capsule(sh, [s * 0.1, 0.48, 0.3], 0.06, 0.05), sd.sphere(s * 0.09, 0.47, 0.31, 0.058)), CREAM, { seed: 20 + s, lumps: 0.6, dents: 1, detail: 55, material: MAT }));
  }

  // The face.
  const face = op.move(form, 0, 0.04, 0);
  body.add(piece(sd.sphere(...onSurface(face, [0, 0.74, 0.3], [0, 0.12, 1], 0.012), 0.042), NOSE, { seed: 30, lumps: 0.2, dents: 0, detail: 120, material: { ...FACE, shine: 0.45 } }));
  for (const s of [-1, 1]) body.add(bead(onSurface(face, [s * 0.06, 0.83, 0.1], [s * 0.55, 0.22, 1], 0.012), 0.036));
  const smile = Array.from({ length: 11 }, (_, i) => { const t = (i / 10) * 2 - 1; return [t * 0.08, 0.675 + 0.03 * t * t, 0]; });
  body.add(piece(sd.coil(smile.map(([x, y]) => onSurface(face, [x * 0.4, y, 0.15], [x, y - 0.7, 1], -0.002)), 0.009), DARK, { seed: 31, lumps: 0, dents: 0, detail: 260, material: { ...FACE, shine: 0.3 } }));

  return {
    poses: {
      breathe: { body: { squash: 1.035 }, armL: { turn: [-0.12, 0, 0.05] }, armR: { turn: [-0.12, 0, -0.05] } },
      sway: { body: { turn: [0, 0.06, 0.035] } },
    },
    clips: {
      idle: { loop: true, keys: [[0, 'rest'], [6, 'breathe'], [10, 'breathe'], [16, 'sway'], [20, 'sway'], [24, 'rest']] },
    },
  };
}
