// "A hedgehog and a field mouse share cocoa by a little iron stove in a cozy den, on a snowy night. 1 unit = 1 m."
export const meta = { name: 'cozy-den', title: 'A cozy den', reference: '../concepts/den.jpg' };

export const scene = {
  models: [
    { id: 'stove', model: 'stove', at: [0.02, 0], against: 'back', glowLight: { colour: 0xff9040 } },
    { id: 'hedgehog', model: 'hedgehog', at: [-0.16, 0.1], turn: 0.5, clip: 'idle', hero: true },
    { id: 'mouse', model: 'mouse', at: [0.17, 0.12], turn: -0.55, clip: 'idle', offset: 0.7, hero: true },
  ],
  room: {
    back: -0.32, height: 1.1,
    wall: 0x6f8a68, panelling: 0xeadcc0, panellingHeight: 0.22, floor: 0x93603c,
    rug: { colour: 0xa8403a, size: [0.8, 0.55], at: [0, 0.1] },
    window: { at: [-0.3, 0.37], size: [0.28, 0.24], view: 'night', frame: 0x9a6a44 },
  },
  light: { preset: 'golden', key: 1.5, fill: 0.75, exposure: 1.0 },
  lens: { blur: 1.4, band: 0.24, vignette: 0.32, grain: 0.015 },
  camera: { frame: 'heroes', margin: 1.9 },
};

// A shelf of books on the wall, and snow falling past the window.
export function build({ THREE, clay, add, room, random }) {
  const shelf = new THREE.Group();
  const box = (w, h, d, colour, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), clay(colour, { detail: 0.8 })); m.position.set(x, y, z); shelf.add(m); return m; };
  const back = room.back;
  box(0.36, 0.022, 0.09, 0x8a5a36, 0.38, 0.33, back + 0.045);
  for (const s of [-1, 1]) box(0.022, 0.06, 0.07, 0x7a4e2e, 0.38 + s * 0.13, 0.3, back + 0.035);
  const books = [0x5c7a54, 0x9a3c34, 0x6a5a8a, 0xc49a4a, 0x46604a];
  let x = 0.25;
  for (const c of books) {
    const w = 0.025 + random() * 0.012, h = 0.08 + random() * 0.035;
    const b = box(w, h, 0.06, c, x + w / 2, 0.341 + h / 2, back + 0.045);
    b.rotation.z = x > 0.34 ? -0.12 : 0;
    x += w + 0.004;
  }
  const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.07, 24), clay(0xeee2c8, { detail: 0.8 }));
  jug.position.set(0.49, 0.376, back + 0.045); shelf.add(jug);
  add(shelf);

  // Snowflakes between the night outside and the window's frame, each on its own slow path down.
  const flakes = [], mat = clay(0xf4f2ee, { detail: 0.3, prints: 0 });
  mat.emissive.set(0x8090b0); mat.emissiveIntensity = 0.4;
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.003 + random() * 0.003, 8, 6), mat);
    const f = { mesh: m, x: -0.3 + (random() - 0.5) * 0.26, phase: random(), drift: random() * 6.28 };
    flakes.push(f); add(m); m.castShadow = false;   // add() gives everything shadows; snow needs none
  }
  return { flakes, back };
}

// On each stop-motion frame: the snow falls, looping exactly over the loop's length.
export function tick({ t, loop, flakes, back }) {
  for (const f of flakes) {
    const u = (t / loop + f.phase) % 1;
    f.mesh.position.set(f.x + Math.sin(u * 6.28 * 2 + f.drift) * 0.01, 0.49 - u * 0.24, back + 0.012);
  }
}
