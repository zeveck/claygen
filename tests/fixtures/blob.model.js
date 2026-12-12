// A tiny test puppet: a round body, a head on a neck pivot, two bead eyes, and a hop.
export const meta = { name: 'blob' };
export function build({ sd, op, piece, bead, root }) {
  const body = root.part('body');
  body.add(piece(op.intersect(sd.ellipsoid(0, 0.3, 0, 0.3, 0.3, 0.25), sd.box(0, 0.5, 0, 1, 0.52, 1, 0.001)), 0xc6914c, { seed: 1, detail: 40, floor: 0 }));
  const head = body.part('head', { at: [0, 0.55, 0], turn: [0, 0, 0.1] });
  head.add(piece(sd.sphere(0, 0.7, 0, 0.18), 0xdcbb88, { seed: 2, detail: 48 }));
  head.add(bead([-0.07, 0.74, 0.16], 0.025), bead([0.07, 0.74, 0.16], 0.025));
  head.attach('HeadTop', [0, 0.88, 0]);
  return {
    poses: { crouch: { body: { squash: 0.8 } }, up: { body: { move: [0, 0.2, 0] }, head: { turn: [0.2, 0, 0] } } },
    clips: {
      hop: { loop: true, keys: [[0, 'rest'], [3, 'crouch'], [6, 'up'], [9, 'crouch'], [12, 'rest']] },
      nod: { loop: false, keys: [[0, 'rest'], [4, 'up']] },
    },
  };
}
