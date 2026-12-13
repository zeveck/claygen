// "A small grey clay field mouse standing upright: big round pink-lined ears, a knitted green scarf, a mug of
// cocoa held in both paws, a long pink tail, a happy open smile. 0.17 m to the tops of its ears."
export const meta = { name: 'mouse', reference: '../concepts/mouse.png', light: 'golden', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, bead, root, onSurface }) {
  const GREY = 0xbdb8b2, PINK = 0xefa2a4, SCARF = 0x6f9e4c, MUG = 0xefe3cc, COCOA = 0x6a3f2a, DARK = 0x3a2420;
  const MAT = { detail: 1.6, prints: 1, shine: 0.2, scale: 5, wax: 0.6, tint: 0.7 };
  const FACE = { ...MAT, detail: 1.1, prints: 0.6 };
  const flat = (f) => op.intersect(f, sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001));

  const body = root.part('body');                                     // pivot at the feet
  const trunk = sd.ellipsoid(0, 0.29, 0, 0.19, 0.27, 0.17);
  body.add(piece(flat(op.move(trunk, 0, 0.02, 0)), GREY, { seed: 1, lumps: 0.6, dents: 1, detail: 60, floor: 0, material: MAT }));
  for (const s of [-1, 1]) {
    body.add(piece(flat(sd.ellipsoid(s * 0.09, 0.03, 0.08, 0.07, 0.05, 0.11)), PINK, { seed: 2 + s, lumps: 0.5, dents: 1, detail: 140, floor: 0, material: MAT }));
  }
  // The tail: a pink coil curling out behind and up to one side.
  const tail = Array.from({ length: 18 }, (_, i) => { const u = i / 17, a = u * 2.6; return [0.05 + Math.sin(a) * 0.26 * u + 0.12 * u * u, 0.1 - 0.06 * Math.sin(u * Math.PI) + 0.22 * u * u * u, -0.15 - Math.sin(a * 0.75) * 0.2]; });
  body.add(piece(sd.coil(tail, 0.03, 0.012), PINK, { seed: 4, lumps: 0.3, dents: 0, detail: 130, material: MAT }));
  // The scarf: a fat knitted roll round the neck and one end hanging down the front.
  const roll = sd.torus(0, 0.5, 0.0, 0.14, 0.05);
  const end = sd.capsule([0.15, 0.47, 0.07], [0.22, 0.26, 0.1], 0.045, 0.04);
  let scarf = op.blend(0.03, roll, end);
  for (const s of [-1, 1]) for (let k = -3; k <= 3; k++) {
    const a = k * 0.5 + (s > 0 ? 0 : Math.PI);
    scarf = op.carve(0.006, scarf, sd.capsule([Math.sin(a) * 0.19, 0.53, Math.cos(a) * 0.19], [Math.sin(a) * 0.19, 0.47, Math.cos(a) * 0.19], 0.011));
  }
  body.add(piece(scarf, SCARF, { seed: 5, lumps: 0.5, dents: 1, detail: 110, material: { ...MAT, prints: 0.4 } }));
  // The mug of cocoa, held against the chest.
  const mug = sd.cylinder(0, 0.34, 0.25, 0.085, 0.08, 0.02);
  body.add(piece(op.carve(0.01, mug, sd.cylinder(0, 0.42, 0.25, 0.068, 0.03, 0.01)), MUG, { seed: 6, lumps: 0.4, dents: 1, detail: 110, material: MAT }));
  body.add(piece(sd.cylinder(0, 0.39, 0.25, 0.07, 0.02, 0.01), COCOA, { seed: 7, lumps: 0.3, dents: 0, detail: 220, material: { ...MAT, shine: 0.5 } }));
  // Arms: from the shoulders round to paws on the mug's sides.
  for (const [s, nm] of [[1, 'armL'], [-1, 'armR']]) {
    const sh = [s * 0.16, 0.43, 0.03];
    const arm = body.part(nm, { at: sh });
    arm.add(piece(op.blend(0.025, sd.capsule(sh, [s * 0.1, 0.35, 0.2], 0.048, 0.04), sd.sphere(s * 0.09, 0.34, 0.24, 0.042)), GREY, { seed: 10 + s, lumps: 0.5, dents: 1, detail: 90, material: MAT }));
    arm.add(piece(sd.sphere(s * 0.088, 0.335, 0.26, 0.032), PINK, { seed: 12 + s, lumps: 0.3, dents: 0, detail: 130, material: MAT }));
  }

  // The head, on a neck pivot so it can tilt.
  const head = body.part('head', { at: [0, 0.52, 0], turn: [0, 0, 0.06] });
  const skull = sd.ellipsoid(0, 0.66, 0.02, 0.18, 0.16, 0.17);
  const snout = sd.capsule([0, 0.63, 0.1], [0, 0.63, 0.25], 0.1, 0.05);
  const face = op.blend(0.06, skull, snout);
  head.add(piece(face, GREY, { seed: 20, lumps: 0.4, dents: 0, detail: 80, material: FACE }));
  head.add(piece(sd.sphere(...onSurface(face, [0, 0.635, 0.18], [0, 0.05, 1], 0.01), 0.032), PINK, { seed: 21, lumps: 0.2, dents: 0, detail: 160, material: { ...FACE, shine: 0.45 } }));
  for (const s of [-1, 1]) head.add(bead(onSurface(face, [s * 0.05, 0.71, 0.08], [s * 0.45, 0.2, 1], 0.01), 0.026));
  // A happy open mouth: a dark coil seated on the snout's underside.
  const mouth = Array.from({ length: 11 }, (_, i) => { const t = (i / 10) * 2 - 1; return [t * 0.065, 0.6 + 0.025 * t * t]; });
  head.add(piece(sd.coil(mouth.map(([x, y]) => onSurface(face, [x * 0.4, y, 0.12], [x * 1.5, y - 0.63, 1], -0.002)), 0.011), DARK, { seed: 22, lumps: 0, dents: 0, detail: 280, material: { ...FACE, shine: 0.3 } }));
  // Ears: solid grey discs with a pink skin pressed on their fronts (lesson 9).
  for (const s of [-1, 1]) {
    const ear = op.rotateZ(sd.ellipsoid(0, 0, 0, 0.13, 0.13, 0.035), -s * 0.35);
    const placed = op.move(op.rotateY(ear, s * 0.25), s * 0.17, 0.83, -0.03);
    head.add(piece(op.blend(0.03, placed, sd.sphere(s * 0.11, 0.76, -0.02, 0.05)), GREY, { seed: 23 + s, lumps: 0.4, dents: 0, detail: 110, material: FACE }));
    head.add(piece(op.skin(placed, sd.sphere(s * 0.17 + s * 0.012, 0.835, 0.06, 0.12), 0.006, 0.01), PINK, { seed: 25 + s, lumps: 0.2, dents: 0, detail: 160, material: FACE }));
  }

  return {
    poses: {
      breathe: { body: { squash: 1.03 } },
      tilt: { head: { turn: [0.08, 0.1, 0.1] }, armL: { turn: [-0.06, 0, 0] }, armR: { turn: [-0.06, 0, 0] } },
    },
    clips: {
      idle: { loop: true, keys: [[0, 'rest'], [6, 'breathe'], [12, 'tilt'], [16, 'tilt'], [24, 'rest']] },
    },
  };
}
