// "A chunky toadstool table lamp in clay: a red cap with cream spots over warm glowing gills, a stubby cream stem, a little round teal base. 0.25 m."
export const meta = { name: 'mushroom-lamp', reference: '../concepts/mushroom-lamp.png', light: 'studio', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, root, onSurface }) {
  const RED = 0xbc4834, SPOT = 0xfbe6c0, STEM = 0xf8deb0, GILL = 0xffe08a, TEAL = 0x2f6a68;
  const MAT = { detail: 1.6, prints: 1, shine: 0.2, scale: 5, wax: 0.6, tint: 0.7 };

  // The base: a thick round puck, cut flat on the floor.
  const body = root.part('body');
  const puck = op.intersect(sd.cylinder(0, 0.055, 0, 0.3, 0.06, 0.045), sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001));
  body.add(piece(puck, TEAL, { seed: 1, lumps: 0.8, dents: 2, detail: 40, floor: 0, material: MAT }));
  // The stem: a fat tapering coil, wider at the foot, pressed into the base.
  const stem = op.blend(0.05, sd.capsule([0, 0.16, 0], [0, 0.52, 0], 0.17, 0.13), sd.ellipsoid(0, 0.15, 0, 0.19, 0.08, 0.19));
  body.add(piece(stem, STEM, { seed: 2, lumps: 1.1, dents: 3, detail: 40, material: MAT }));

  // The cap: its own part, so it can wobble on the stem.
  const capPart = body.part('cap', { at: [0, 0.55, 0] });
  const dome = op.blend(0.08, sd.ellipsoid(0, 0.62, 0, 0.42, 0.37, 0.42), sd.torus(0, 0.64, 0, 0.38, 0.075));
  const cap = op.intersect(dome, sd.box(0, 1.2, 0, 1, 0.6, 1, 0.02));
  capPart.add(piece(cap, RED, { seed: 3, lumps: 1, dents: 3, detail: 40, material: MAT }));
  // Gills: a pale disc under the cap, with radial grooves pressed in.
  let grooves = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    grooves.push(sd.capsule([Math.cos(a) * 0.15, 0.515, Math.sin(a) * 0.15], [Math.cos(a) * 0.42, 0.53, Math.sin(a) * 0.42], 0.014));
  }
  const gills = op.carve(0.01, sd.ellipsoid(0, 0.6, 0, 0.405, 0.085, 0.405), op.union(...grooves));
  capPart.add(piece(gills, GILL, { seed: 4, lumps: 0.4, dents: 0, detail: 55, material: { ...MAT, shine: 0.1, wax: 1, tint: 0.4, glow: 0xffb45a, glowStrength: 0.55 } }));
  // Spots: flat discs pressed onto the dome, seated on its surface.
  const spots = [[0, 1, 0.3, 0.1], [0.8, 0.5, 0.6, 0.075], [-0.8, 0.45, 0.55, 0.08], [0.9, 0.35, -0.4, 0.07], [-0.6, 0.6, -0.7, 0.075], [0.15, 0.55, -1, 0.08], [-0.3, 0.9, -0.2, 0.06], [0.5, 0.95, -0.05, 0.055]];
  const discs = spots.map(([x, y, z, r]) => { const p = onSurface(dome, [0, 0.64, 0], [x, y, z], 0); return sd.sphere(p[0], p[1], p[2], r); });
  capPart.add(piece(op.skin(cap, op.union(...discs), 0.014, 0.012), SPOT, { seed: 5, lumps: 0.4, dents: 0, detail: 60, material: MAT }));
  capPart.attach('Light', [0, 0.5, 0]);

  return {
    poses: {
      tipL: { cap: { turn: [0.02, 0, 0.06] }, body: { squash: 0.98 } },
      tipR: { cap: { turn: [-0.02, 0, -0.05] }, body: { squash: 1.01 } },
    },
    clips: {
      idle: { loop: true, keys: [[0, 'rest'], [6, 'tipL', 'back'], [12, 'rest'], [18, 'tipR', 'back'], [24, 'rest']] },
    },
  };
}
