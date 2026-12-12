// "A round, friendly garden snail in clay: a rust-and-cream striped spiral shell, a soft sage-green body, eye stalks with bead eyes, a small smile. 0.12 m."
export const meta = { name: 'snail', reference: '../concepts/snail.png', light: 'studio', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, bead, root, onSurface }) {
  const GREEN = 0x9fa860, RUST = 0xb45a40, CREAM = 0xf0d49a, DARK = 0x4a2a1e;
  const MAT = { detail: 1.6, prints: 1, shine: 0.2, scale: 5, wax: 0.6, tint: 0.7 };
  const flat = (f) => op.intersect(f, sd.box(0, 0.6, 0, 2, 0.6, 2, 0.001));

  // The foot: a long soft slug, a little wider at the back, cut flat on the floor.
  const body = root.part('body');
  const foot = op.blend(0.08,
    sd.ellipsoid(0, 0.1, -0.12, 0.2, 0.11, 0.52),
    sd.ellipsoid(0, 0.1, 0.2, 0.18, 0.12, 0.22));
  body.add(piece(flat(foot), GREEN, { seed: 1, lumps: 1, dents: 3, detail: 35, floor: 0, material: MAT }));

  // The shell: a fat ball turned on its side, rust, with a cream spiral band pressed into each face.
  const shellPart = body.part('shell', { at: [0, 0.16, -0.12] });
  const shell = op.blend(0.05, sd.ellipsoid(0, 0.44, -0.16, 0.24, 0.33, 0.36), sd.ellipsoid(0, 0.2, -0.14, 0.21, 0.1, 0.3));
  shellPart.add(piece(shell, RUST, { seed: 2, lumps: 0.9, dents: 2, detail: 35, material: MAT }));
  // A spiral lying on y, stretched along y into a band, then turned so it runs through the shell along x.
  const band = op.move(op.rotateZ(op.scale(sd.spiral(0, 0, 0, 0.02, 0.29, 0.036, 0.072), 1, 12, 1), Math.PI / 2), 0, 0.46, -0.17);
  const faces = op.carve(0.02, band, sd.box(0, 0.46, -0.17, 0.1, 0.6, 0.6, 0.02));
  shellPart.add(piece(op.skin(shell, faces, 0.012, 0.012), CREAM, { seed: 3, lumps: 0.6, dents: 0, detail: 50, material: MAT }));

  // The neck and head rise from the front of the foot; the head part pivots at the neck's base.
  const head = body.part('head', { at: [0, 0.14, 0.26] });
  const neck = sd.capsule([0, 0.12, 0.25], [0, 0.42, 0.33], 0.15, 0.1);
  const skull = sd.ellipsoid(0, 0.57, 0.35, 0.2, 0.18, 0.18);
  const smile = sd.coil([[-0.07, 0.56], [-0.035, 0.53], [0, 0.522], [0.035, 0.53], [0.07, 0.56]].map(([x, y]) => onSurface(skull, [x * 0.5, y, 0.35], [x, y - 0.57, 0.18], 0.002)), 0.011);
  head.add(piece(op.carve(0.01, op.blend(0.07, neck, skull), smile), GREEN, { seed: 4, lumps: 0.3, dents: 0, detail: 45, material: MAT }));

  // Eye stalks: their own parts, so they can turn and lean. Each ends in a green ball with a bead eye.
  for (const [s, n] of [[1, 'stalkL'], [-1, 'stalkR']]) {
    const base = [s * 0.07, 0.7, 0.32], tip = [s * 0.14, 0.92, 0.37];
    const stalk = head.part(n, { at: base });
    const ball = sd.sphere(tip[0], tip[1], tip[2], 0.062);
    stalk.add(piece(op.blend(0.03, sd.capsule(base, tip, 0.04, 0.03), ball), GREEN, { seed: 5 + s, lumps: 0.4, dents: 0, detail: 65, material: MAT }));
    stalk.add(bead(onSurface(ball, tip, [s * 0.15, 0.1, 1], 0.014), 0.04));
  }
  head.attach('HeadTop', [0, 0.72, 0.34]);

  return {
    poses: {
      breathe: { body: { squash: 0.97 }, head: { turn: [0.05, 0, 0] }, shell: { move: [0, -0.006, 0] } },
      lookL: { head: { turn: [0, 0.45, 0.1] }, stalkL: { turn: [0.35, 0, 0.45] }, stalkR: { turn: [-0.15, 0, 0.3] } },
      lookR: { head: { turn: [0, -0.45, -0.1] }, stalkL: { turn: [-0.15, 0, -0.3] }, stalkR: { turn: [0.35, 0, -0.45] } },
      lookUp: { head: { turn: [-0.18, 0, 0] }, stalkL: { turn: [-0.4, 0, 0.2] }, stalkR: { turn: [-0.4, 0, -0.2] } },
    },
    clips: {
      idle: { loop: true, keys: [[0, 'rest'], [12, 'breathe'], [24, 'rest']] },
      look: { loop: true, keys: [[0, 'rest'], [6, 'lookL', 'back'], [12, 'lookL'], [18, 'lookUp'], [24, 'lookR', 'back'], [30, 'lookR'], [36, 'rest']] },
    },
  };
}
