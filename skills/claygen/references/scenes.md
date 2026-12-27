# Whole scenes

A scene is several claygen models placed together in a set built in code: "a gecko and a frog in
a cozy Christmas den", "a diorama of a snail's garden". `claygen scene` turns a scene file into a
folder with an interactive page (drag to look around, starting on a framed shot), a still, a
looping WebP and a check of what moves between frames.

Plain words that describe several subjects in a place ("a scene of", "a diorama of", "X and Y in
a Z") mean a scene; `--scene` makes any request one. One subject stays a single model.

## 1. Plan it, and say the plan

Before making anything, tell the person, in plain words:

- **The cast and the key props you'll sculpt.** By default a small scene: up to 3 characters and
  up to 4 key props. More only when they ask for it.
- **What you'll build in code:** the room (floor, wall, panelling, rug, window) and small
  scenery (snow, a shelf, a candle flame). Code is quick and already looks right; sculpt only what
  the scene is about.
- **How long it will take:** about 15 minutes a character and 5 to 10 a prop, plus 10 for the
  scene itself. Say the total.
- **The sizes.** Real sizes make small heroes vanish beside a 1.8 m tree: make the heroes larger
  than life (1.5 to 2 times) and keep the set at its true size.

## 2. A picture of the whole scene, then each model

If imagegen2 is installed, make a concept picture of the whole scene first, in the claymation
style of `references/concepts.md`. It settles the cast, their sizes against each other, the
colours and the light. Use it as the style anchor (`--image`) for each model's own picture, so the
cast matches.

Then sculpt each model with the usual loop and checklist (SKILL.md), at the height it will be in
the scene (`make --height`), and get each one's warnings list empty. Props that are right can
clear it: `meta.floats: true` for a fish or a wreath, `bead(..., { eye: false })` for baubles.

## 3. The scene file

A plain JavaScript module, like a model file. It imports nothing; claygen runs it.

```js
// "A clay gecko and a frog on a dresser in a cozy Christmas den. 1 unit = 1 m."
export const meta = { name: 'christmas-den', title: 'A Christmas den' };   // private: true never shares it
export const scene = {
  models: [   // made first with `claygen make`, found by name in --dir (or a path to any .glb)
    { id: 'dresser', model: 'dresser', at: [0, -0.2], against: 'back' },
    { id: 'gecko', model: 'gecko', on: 'dresser', at: [0.25, 0], turn: -0.3, clip: 'idle', hero: true },
    { id: 'frog', model: 'frog', on: 'dresser', at: [-0.25, 0], turn: 0.45, clip: 'idle', offset: 0.5, hero: true },
    { id: 'lamp', model: 'lamp', on: 'dresser', at: [0, -0.05], glowLight: { colour: 0xffb060 } },
    { id: 'gifts', model: 'gifts', at: [-0.7, 0.2] },
    { id: 'gifts2', model: 'gifts', at: [0.8, 0.3], scale: 0.7, turn: 1 },   // one model, twice
  ],
  room: { back: -0.6, wall: 0x3f5e4a, panelling: 0xe6d3b0, floor: 0x8a5a3a, rug: 0xa8383a,
          window: { at: [0, 1.5], view: 'night' } },
  light: { preset: 'golden', key: 2.1, fill: 0.75, exposure: 1.05 },
  lens: { blur: 1.4, band: 0.22, vignette: 0.32, grain: 0.015 },
  camera: { frame: 'heroes' },
  orbit: { yaw: 0.9, pitch: [0.5, 1.52] },
};
// Code-built scenery. Returns anything tick needs.
export function build({ THREE, clay, add, models, set, room, random, unit }) {
  const snow = new THREE.Group(); /* ... */ add(snow); return { snow };
}
// Motion on each stop-motion frame (12 a second), for things that aren't clips: snow, a flame.
export function tick({ t, frame, loop, models, set, random, flicker, snow }) {}
```

### Each model

| Field | Meaning |
|---|---|
| `model` | the model's name in `--dir` (made with `claygen make`), or a `.glb` path relative to the scene file |
| `id` | its name in the scene (default: the model's); needed when one model appears twice |
| `height` | its height here in meters (default: the height it was made at); `scale` multiplies it |
| `at` | `[x, z]` standing on the floor, or `[x, y, z]`; with `on`, relative to what it stands on |
| `turn` | turned about the vertical, in radians |
| `on` | stand on that model: on its surface straight below, measured, not guessed. `'dresser.Shelf'` stands on that model's attach point (or a part's pivot) and hangs from it, so a cup in a hand moves with the hand; `at` then offsets it in that model's own units |
| `in` | inside that model, with `at` in that model's own units (about 1 tall; for one written with `meters(size)`, a unit is `size` meters). `'tank.water'` puts it in that model's volume: its middle at the volume's middle if it floats (a fish), else on the volume's floor |
| `beside` | `[id, 'left', 'right', 'front' or 'behind', gap]`: next to that model by their bounds (left and right as you look at the scene), at the same level, centred on it; the gap defaults to 0.02 m |
| `against` | `'back'`: its back against the back wall |
| `clip`, `offset` | the clip it plays, looping, and how many seconds into it it starts (stagger puppets). A .glb from another tool's clips are taken as loops |
| `still` | part of the set even if it plays a clip: it doesn't boil (a fish tank's water, a clock) |
| `hero` | what the scene is about: the camera frames the heroes and the lens follows them |
| `floats` | meant to float: no warning |
| `touches` | the models it touches or overlaps on purpose, by id (two friends holding hands): no warning for those |
| `glowLight` | a light at its glowing pieces: `{ colour, intensity, distance, flicker }`, no shadow, flickering slowly |

Models standing on the floor stand on whatever the room put there (the rug, the boards).

### The scene

| Field | Meaning |
|---|---|
| `room` | a room in clay, with a back wall and two side walls: `back` (z of the back wall, default -1), `width` and `depth` (default: big enough that the orbit never sees past the walls), `height`, `floor` (boards in that colour, `false` for none), `wall`, `panelling` (and `panellingHeight`), `rug` (a colour, or `{ colour, size: [w, d], at: [x, z], trim }`), `window` (`true` or `{ at: [x, y], size: [w, h], view: 'night' or 'day', frame }`). Without a room, the set's sweep backdrop |
| `light` | a preset (`studio`, `morning`, `golden`, `overcast`, `night`; for rooms `cozy-night`, `morning-kitchen`, `rainy-day`) or `{ preset, key, fill, rim, exposure }` |
| `lens` | `{ blur, band, vignette, grain }`: blur about 1.4, grain 0.015 for a dark room |
| `camera` | `{ frame: 'heroes' }` (the default) or `'all'`, with `margin` (2: the heroes fill half the width), `dir` (default `[0, 0.24, 1]`, slightly from above); or `{ target, dir, width, height }` by hand. `tallDir` and `tallFov` for phones held upright |
| `orbit` | `{ yaw, pitch, distance }`: how far a viewer can turn either side (radians), the angle from straight up, and how near and far |
| `focus` | a world point the lens keeps sharp (default: the heroes' middle) |
| `seconds` | the loop's length (default: one each clip fits into evenly) |
| `unit` | the clay unit (default: the tallest puppet's size); rarely needed |
| `set` | `{ size, shadowSize, backdrop, back }` for the set and the key light's shadow |

### build and tick

- `build` and `tick` get `volumes`: `{ 'tank.water': { min, max } }`, each in its model's own units, the
  same units as `at` for a model placed `in` it (a fish's swim path stays inside the water).
- `build` runs once. `clay(colour, opts)` makes clay already sized for the scene that doesn't boil;
  `add(object)` puts it in the scene with shadows. `random()` is seeded from the scene's name, so the
  still, the loop and the page agree: never use `Math.random`.
- `tick` runs on each stop-motion frame, with `t` the time in the loop (seconds), `frame`, and `loop`
  its length. Make motion repeat over `loop` (`Math.sin(t / loop * Math.PI * 2)`), or the loop jumps
  at its seam. Its `random()` is seeded per frame.
- Change lights with the `flicker` tick is given (`flicker(frame, { every: 2, amount: 0.1, seed })`,
  already set to repeat over the loop), never by a new random value each frame: a light reaches the
  whole room, so it pumps.

## 4. Make it

```bash
node ${CLAUDE_SKILL_DIR}/claygen.cjs scene clay/den.scene.js --dir assets/claygen
```

It takes a minute or two (about 2 seconds a loop frame on the CPU): give it a time limit of 10
minutes. The folder (default `scenes/<name>/`):

```
index.html            the page: drag to look around; works from any static server
scene.js              the scene file
models/               the GLBs (.glb.json with --embed)
vendor/claygen/       the kit and three.js; nothing loads from the internet
renders/still.png     the framed shot (--size, default 960x540)
renders/loop.webp     the loop at half that size
renders/loop-sheet.png eight frames of the loop, to check
claygen-scene.json    what was made: models, sizes, clips, warnings, triangles, the motion check
```

`--no-render` writes the folder without opening a browser. `--embed` writes each model as text
(`models/<name>.glb.json`), for hosts that won't serve `.glb` files, such as Claude artifact pages.

## 5. Check it

Look at `renders/still.png` and `renders/loop-sheet.png` with the Read tool, and at the JSON. Fix
placement first (cheap: edit the scene file and run it again), models only when they're wrong.

- [ ] **Matches the scene's picture:** the cast, their sizes against each other, the colours.
- [ ] **Everything stands on something;** nothing sinks into what's under it or passes through
      something else. The warnings catch a model passing into another by mistake; one placed `on` or
      `in` another (a fish in its tank) is on purpose, and so is a pair given `touches`.
- [ ] **The heroes are framed** and sharp; the set may crop at the edges.
- [ ] **The light is warm and readable;** no part blown out to white.
- [ ] **The loop:** the puppets move as their clips say, and nothing jumps at the seam.
- [ ] **The JSON `warnings` list is empty.** Over 300,000 triangles, it names the models that are
      heavy but small in the shot: make those again with a lower `--detail`. Under the budget it says
      nothing, and nothing needs lightening.
- [ ] **The motion check:** `motion.set` (the puppets and `tick`'s motion held still, grain off) is
      what the set does between frames by itself: every region's `strong` under 0.001 (0.1%), and its `mean` under about 0.5. If
      not, the other rows say which cause: `noGrain`, `noFlicker`, `noSetBoil`, `noBoil` each switch
      one off.

## 6. Deliver it

- Show the still and the loop sheet, say where the folder is, and how to open it on this computer:
  `python3 -m http.server 8000 --bind 127.0.0.1 --directory <folder>`, then
  http://127.0.0.1:8000 (`--bind 127.0.0.1` keeps it to this computer). Explain it; don't leave
  a server running.
- **Offer to share it; never share it on your own.** If the session has Claude artifact tools, the
  scene made with `--embed` can be published as an artifact from its files (index.html and all the
  folder's files, by their paths). Otherwise any static site host will do. A scene with
  `meta.private: true` is never offered for sharing at all.
- The folder holds no private paths, and no concept pictures or model files: only what the page needs.

## Safety

A scene file is code, like a model file: claygen runs it, and so does the page. Run your own and
the person's freely; read a scene file someone else wrote before running it.
