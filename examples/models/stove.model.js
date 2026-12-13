// "A squat little black iron pot-bellied stove in clay, on four stubby legs, with a short pipe and an arched
// fire window glowing orange behind two crossed bars. 0.45 m."
export const meta = { name: 'stove', reference: '../concepts/stove.png', light: 'golden', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, bead, root }) {
  const IRON = 0x4d4a48, RIM = 0x5e5955, FIRE = 0xffb050, EMBER = 0xff7a28;
  const MAT = { detail: 1.4, prints: 0.5, shine: 0.25, scale: 4, wax: 0.4, tint: 0.6 };
  const flat = (f) => op.intersect(f, sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001));
  const body = root.part('body');

  // The pot belly: a fat barrel with a rim round its waist, carved with an arched window at the front.
  const belly = op.blend(0.08, sd.ellipsoid(0, 0.4, 0, 0.3, 0.25, 0.28), sd.cylinder(0, 0.4, 0, 0.27, 0.2, 0.06));
  const windowCut = op.union(sd.box(0, 0.37, 0.28, 0.11, 0.08, 0.1, 0.02), sd.ellipsoid(0, 0.45, 0.28, 0.11, 0.08, 0.1));   // an arch
  body.add(piece(op.carve(0.015, belly, windowCut), IRON, { seed: 1, lumps: 0.5, dents: 1, detail: 62, material: MAT }));
  body.add(piece(sd.torus(0, 0.6, 0, 0.25, 0.035), RIM, { seed: 2, lumps: 0.4, dents: 1, detail: 125, material: MAT }));
  body.add(piece(sd.torus(0, 0.2, 0, 0.24, 0.03), RIM, { seed: 3, lumps: 0.4, dents: 1, detail: 150, material: MAT }));
  // The top: a domed lid and a short pipe with a collar.
  body.add(piece(sd.ellipsoid(0, 0.64, 0, 0.24, 0.07, 0.23), IRON, { seed: 4, lumps: 0.4, dents: 1, detail: 80, material: MAT }));
  body.add(piece(sd.capsule([0, 0.66, -0.02], [0, 1.0, -0.02], 0.075), IRON, { seed: 5, lumps: 0.4, dents: 1, detail: 90, material: MAT }));
  body.add(piece(sd.torus(0, 0.78, -0.02, 0.08, 0.025), RIM, { seed: 6, lumps: 0.3, dents: 0, detail: 180, material: MAT }));
  // Four stubby legs, flat on the floor.
  for (const [x, z] of [[-0.17, 0.13], [0.17, 0.13], [-0.17, -0.13], [0.17, -0.13]]) {
    body.add(piece(flat(sd.capsule([x, 0.2, z], [x * 1.15, 0.02, z * 1.15], 0.05, 0.045)), IRON, { seed: 7 + x * 10 + z, lumps: 0.4, dents: 1, detail: 100, floor: 0, material: MAT }));
  }
  // The fire behind the window, glowing, and the window's crossed bars and frame.
  body.add(piece(sd.ellipsoid(0, 0.39, 0.2, 0.12, 0.11, 0.06), EMBER, { seed: 10, lumps: 0.8, dents: 0, detail: 110, material: { ...MAT, prints: 0, glow: EMBER, glowStrength: 0.8 } }));
  body.add(piece(sd.ellipsoid(0, 0.36, 0.23, 0.07, 0.05, 0.03), FIRE, { seed: 11, lumps: 1, dents: 0, detail: 140, material: { ...MAT, prints: 0, glow: FIRE, glowStrength: 0.85 } }));
  const zAt = (x) => 0.28 * Math.sqrt(1 - (x / 0.3) ** 2) + 0.008;   // on the belly's curve
  const bars = op.union(sd.capsule([0, 0.29, zAt(0) - 0.01], [0, 0.52, zAt(0) - 0.01], 0.013), sd.coil([-0.1, -0.05, 0, 0.05, 0.1].map((x) => [x, 0.4, zAt(x) - 0.01]), 0.013));
  body.add(piece(bars, RIM, { seed: 12, lumps: 0.2, dents: 0, detail: 320, material: MAT }));
  body.add(piece(sd.coil([[-0.12, 0.29], [-0.12, 0.45], [-0.06, 0.53], [0, 0.545], [0.06, 0.53], [0.12, 0.45], [0.12, 0.29], [0.06, 0.29], [0, 0.29], [-0.06, 0.29], [-0.12, 0.29]].map(([x, y]) => [x, y, zAt(x)]), 0.018), RIM, { seed: 13, lumps: 0.3, dents: 0, detail: 220, material: MAT }));
  body.add(bead([0.155, 0.4, zAt(0.155)], 0.022, 0x3a3430, { eye: false }));   // the latch knob
  return {};
}
