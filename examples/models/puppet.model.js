// "A small round-headed clay person in a chunky mustard knitted jumper, short navy trousers and big red shoes: cheerful, toylike, ready to walk, hop and wave. 0.3 m."
export const meta = { name: 'puppet', reference: '../concepts/puppet.png', light: 'studio', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, bead, root, onSurface, walkCycle }) {
  const SKIN = 0xf0a87a, CHEEK = 0xff8c78, JUMPER = 0xeea838, NAVY = 0x3c4a78, SHOE = 0xc84a3c, HAIR = 0x9a5a3e, DARK = 0x5a2c1e;
  const MAT = { detail: 1.6, prints: 1, shine: 0.2, scale: 5, wax: 0.6, tint: 0.7 };
  const FACE = { ...MAT, detail: 1.2, prints: 0.6 };
  const flat = (f) => op.intersect(f, sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001));

  // The body: pivot at the feet, so a squash keeps it on the floor.
  const body = root.part('body');
  // Shorts: a rounded pelvis block with two short leg openings.
  const hips = op.blend(0.05, sd.ellipsoid(0, 0.33, 0, 0.17, 0.08, 0.13),
    sd.capsule([0.08, 0.32, 0], [0.085, 0.22, 0.005], 0.08), sd.capsule([-0.08, 0.32, 0], [-0.085, 0.22, 0.005], 0.08));
  body.add(piece(hips, NAVY, { seed: 1, lumps: 0.8, dents: 2, detail: 40, material: MAT }));
  // The jumper: a soft barrel with knitted ribs pressed in and a rolled collar.
  const torso = op.blend(0.06, sd.ellipsoid(0, 0.49, 0, 0.19, 0.16, 0.15), sd.cylinder(0, 0.4, 0, 0.18, 0.06, 0.05));
  let ribs = [];
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.36;
    for (const back of [0, Math.PI]) {
      const dir = [Math.sin(a + back), 0, Math.cos(a + back)];
      const top = onSurface(torso, [0, 0.56, 0], [dir[0], 0.25, dir[2]], 0.004), bot = onSurface(torso, [0, 0.4, 0], [dir[0], -0.1, dir[2]], 0.004);
      ribs.push(sd.capsule(top, bot, 0.016));
    }
  }
  const jumper = op.union(op.carve(0.014, torso, op.union(...ribs)), sd.torus(0, 0.355, 0, 0.16, 0.03));
  body.add(piece(jumper, JUMPER, { seed: 2, lumps: 0.6, dents: 1, detail: 60, material: MAT }));
  body.add(piece(sd.torus(0, 0.635, 0, 0.075, 0.042), JUMPER, { seed: 3, lumps: 0.5, dents: 0, detail: 70, material: MAT }));

  // Legs: their own parts, pivots at the hips, each a skin-coloured stub in a big red shoe.
  for (const [s, n] of [[1, 'legL'], [-1, 'legR']]) {
    const leg = body.part(n, { at: [s * 0.085, 0.3, 0] });
    leg.add(piece(sd.capsule([s * 0.085, 0.28, 0], [s * 0.085, 0.09, 0.01], 0.055), SKIN, { seed: 10 + s, lumps: 0.6, dents: 1, detail: 45, material: MAT }));
    const shoe = flat(op.blend(0.03, sd.ellipsoid(s * 0.095, 0.055, 0.045, 0.095, 0.065, 0.13), sd.ellipsoid(s * 0.09, 0.08, 0.0, 0.07, 0.05, 0.07)));
    leg.add(piece(shoe, SHOE, { seed: 12 + s, lumps: 0.8, dents: 1, detail: 40, floor: 0, material: MAT }));
  }

  // Arms: sleeves from the shoulders, a ball of a hand at the end.
  for (const [s, n] of [[1, 'armL'], [-1, 'armR']]) {
    const sh = [s * 0.17, 0.57, 0];
    const arm = body.part(n, { at: sh });
    const hand = [s * 0.255, 0.36, 0.03];
    arm.add(piece(op.blend(0.04, sd.sphere(sh[0], sh[1], sh[2], 0.07), sd.capsule(sh, [s * 0.245, 0.41, 0.02], 0.068, 0.062)), JUMPER, { seed: 20 + s, lumps: 0.8, dents: 1, detail: 45, material: MAT }));
    arm.add(piece(sd.sphere(hand[0], hand[1], hand[2], 0.052), SKIN, { seed: 22 + s, lumps: 0.4, dents: 0, detail: 55, material: MAT }));
    arm.attach(s < 0 ? 'RightHand' : 'LeftHand', hand);
  }

  // The head: a big round ball pressed down into the collar, tilted a little.
  const head = body.part('head', { at: [0, 0.63, 0], turn: [0.04, 0.06, -0.06] });
  const skull = sd.ellipsoid(0, 0.81, 0.0, 0.2, 0.19, 0.185);
  const ears = op.union(sd.ellipsoid(0.195, 0.8, -0.01, 0.045, 0.06, 0.04), sd.ellipsoid(-0.195, 0.8, -0.01, 0.045, 0.06, 0.04));
  head.add(piece(op.blend(0.03, skull, ears), SKIN, { seed: 30, lumps: 0.4, dents: 0, detail: 50, material: FACE }));
  head.add(piece(sd.sphere(...onSurface(skull, [0, 0.79, 0], [0, -0.05, 1], 0.012), 0.03), SKIN, { seed: 31, lumps: 0.2, dents: 0, detail: 132, material: FACE }));
  for (const s of [-1, 1]) {
    head.add(bead(onSurface(skull, [s * 0.05, 0.83, 0], [s * 0.42, 0.14, 1], 0.009), 0.026));
    head.add(piece(op.skin(skull, sd.sphere(...onSurface(skull, [0, 0.77, 0], [s * 0.6, -0.15, 1], 0), 0.045), 0.006, 0.01), CHEEK, { seed: 32 + s, lumps: 0.2, dents: 0, detail: 132, material: FACE }));
  }
  const smile = [[-0.045, 0.762], [-0.022, 0.747], [0, 0.743], [0.022, 0.747], [0.045, 0.762]].map(([x, y]) => onSurface(skull, [x * 0.5, y, 0], [x, y - 0.79, 0.18], 0.004));
  head.add(piece(sd.coil(smile, 0.008), DARK, { seed: 34, lumps: 0, dents: 0, detail: 240, material: { ...FACE, shine: 0.3 } }));
  // Hair: a shell of the skull above a hairline that runs from a fringe over the brow down to the nape,
  // scalloped at the front, with chunky locks laid over it from the crown.
  const above = op.move(op.rotateX(sd.box(0, 0.5, 0, 0.6, 0.5, 0.6, 0.01), -Math.atan(0.55)), 0, 0.795, 0);
  const scallops = [-0.12, -0.06, 0, 0.06, 0.12].map((x) => sd.sphere(...onSurface(skull, [0, 0.86, 0], [x, 0.03, 0.17], -0.01), 0.032));
  const shellHair = op.carve(0.015, op.intersect(op.inflate(skull, 0.024), above), op.union(...scallops));
  // Each lock is a coil laid on the hair, from the crown out toward the brow or a temple.
  const onHair = (d) => onSurface(skull, [0, 0.81, 0], d, -0.055);
  const locks = [
    [[-0.1, 1, -0.2], [-0.3, 0.95, 0.3], [-0.45, 0.75, 0.6]],
    [[0, 1, -0.2], [-0.1, 0.95, 0.35], [-0.12, 0.75, 0.8]],
    [[0.05, 1, -0.2], [0.2, 0.92, 0.4], [0.28, 0.72, 0.75]],
    [[0.1, 1, -0.3], [0.4, 0.9, 0.0], [0.6, 0.7, 0.25]],
    [[0, 1, -0.3], [-0.1, 0.8, -0.65], [-0.15, 0.55, -0.85]],
  ].map((ds) => sd.coil(ds.map(onHair), 0.036, 0.018));
  head.add(piece(op.blend(0.015, shellHair, ...locks), HAIR, { seed: 35, lumps: 0.6, dents: 1, detail: 60, material: MAT }));
  head.attach('HeadTop', [0, 1.02, 0]);

  const walk = walkCycle({ legs: ['legL', 'legR'], arms: ['armL', 'armR'], body: 'body', swing: 0.42, bob: 0.025 });
  const legs = (q) => ({ legL: { squash: q }, legR: { squash: q } });
  return {
    poses: {
      ...walk.poses,
      breathe: { body: { squash: 0.98 }, ...legs(0.98), head: { turn: [0.04, 0, 0] } },
      crouch: { body: { squash: 0.84 }, ...legs(0.84), head: { turn: [0.12, 0, 0] }, armL: { turn: [0.3, 0, 0.25] }, armR: { turn: [0.3, 0, -0.25] } },
      up: { body: { move: [0, 0.14, 0], squash: 1.14 }, ...legs(1.1), head: { turn: [-0.1, 0, 0] }, armL: { turn: [-0.3, 0, 1.0] }, armR: { turn: [-0.3, 0, -1.0] } },
      land: { body: { squash: 0.8 }, ...legs(0.8), head: { turn: [0.15, 0, 0] }, armL: { turn: [0, 0, 0.5] }, armR: { turn: [0, 0, -0.5] } },
      settle: { body: { squash: 1.03 }, ...legs(1.03), head: { turn: [-0.04, 0, 0] } },
      waveUp: { armL: { turn: [0, 0, 2.1] }, head: { turn: [0, 0.1, -0.12] }, body: { squash: 1.01 } },
      waveSide: { armL: { turn: [0, 0.3, 1.65] }, head: { turn: [0, 0.1, -0.12] }, body: { squash: 1.01 } },
    },
    clips: {
      idle: { loop: true, keys: [[0, 'rest'], [12, 'breathe'], [24, 'rest']] },
      walk: walk.clip,
      hop: { loop: true, keys: [[0, 'rest'], [4, 'crouch'], [6, 'crouch'], [9, 'up', 'out'], [11, 'up'], [14, 'land'], [16, 'land'], [19, 'settle', 'back'], [24, 'rest']] },
      wave: { loop: true, keys: [[0, 'rest'], [6, 'waveUp', 'back'], [10, 'waveSide'], [14, 'waveUp'], [18, 'waveSide'], [24, 'rest']] },
    },
  };
}
