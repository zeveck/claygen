// A model with every fault claygen should warn about.
export const meta = { name: 'faulty' };
export function build({ sd, piece, bead, root }) {
  const p = root.part('body');
  p.add(piece(sd.sphere(0, 0.5, 0, 0.2), 0x888888, { detail: 40 }));          // floats above the floor
  p.add(piece(sd.sphere(0.3, 0.5, 0, 0.004), 0x888888, { detail: 40 }));      // far too thin for its detail
  p.add(bead([0, 0.55, -0.19], 0.02));                                         // eyes on the back
  return { poses: { a: { body: { turn: [0, 1, 0] } } }, clips: { spin: { loop: true, keys: [[0, 'rest'], [6, 'a']] } } };
}
