# Modelling in clay

A model file is a plain JavaScript module. It needs no imports: claygen passes `build()` everything
it needs: `{ sd, op, piece, bead, root, onSurface, walkCycle, ease, meters }`. Model in **puppet units**: about 1 unit tall, standing on y = 0, facing +Z (toward the
viewer). `--height` scales it to meters when it's baked.

**Props in meters.** A log 1.5 m long or a 15 cm mat is easier to write at its real size. `meters(size)`
gives a toolkit where every length is in meters; `size` is about how big the whole thing is, its longest
side:

```js
export const meta = { name: 'log' };
export function build({ meters }) {
  const { sd, piece, root } = meters(1.5);
  root.part('log').add(piece(sd.cylinder(0, 0.15, 0, 0.15, 0.75, 0.03, 'z'), 0x7a5230, { detail: 40, floor: 0 }));
  return {};
}
```

- It bakes at its real size, with no `--height` (one given still wins).
- `detail` is cells per meter there, so the same number is the same fineness on every prop, big or
  small. Left out, it's 64 cells over `size`.
- `at`, `floor`, attach points, volumes, bead sizes and a pose's `move` are in meters too. Lumps, dents and
  `material` mean what they always do: they follow `size`, so a small prop gets small thumbprints.
- The other numbers on this page (the lessons, recipes and tables) are for puppet units. Here, multiply a
  length by `size` and divide a `detail` by it: 40 to 60 becomes 30 to 40 on a 1.5 m log, and 270 to 400 on a
  15 cm mat.
- Call it once, first, and use only the toolkit it returns (pass that one to shared helpers).

Several models can share a helper of your own (one body plan for a cast of upright animals, say): put
it beside the model files, or in a folder below them, and import it (`import { biped } from
'./biped.js'`), passing it the toolkit `build()` was given. `make` keeps those files in the model's
`source/` beside the model, so a remake from there works, and lists them in `claygen.json`.

```js
// "A small, plump, worn nursery teddy bear in clay: honey-gold, no clothes, bead eyes."
export const meta = { name: 'bear', reference: 'concepts/bear.png', light: 'studio', backdrop: 0xeedcc0 };

export function build({ sd, op, piece, bead, root, onSurface, walkCycle, ease }) {
  const GOLD = 0xc6914c, PALE = 0xdcbb88, MAT = { detail: 1.7, prints: 1, shine: 0.2, scale: 5, wax: 0.6, tint: 0.7 };
  const body = root.part('body');                               // pivot at the feet
  const torso = sd.ellipsoid(0, 0.4, 0, 0.25, 0.25, 0.21);
  body.add(piece(op.intersect(torso, sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001)), GOLD, { seed: 1, detail: 55, floor: 0, material: MAT }));
  body.add(piece(op.skin(torso, sd.ellipsoid(0, 0.38, 0.2, 0.16, 0.2, 0.2), 0.022), PALE, { seed: 2, lumps: 0.5, dents: 0, detail: 60, material: MAT }));
  const head = body.part('head', { at: [0, 0.66, 0], turn: [0.06, 0.08, 0.1] });   // a slight tilt: charm
  const skull = sd.ellipsoid(0, 0.81, 0, 0.2, 0.19, 0.19);
  head.add(piece(skull, GOLD, { seed: 3, detail: 60, material: MAT }));
  for (const s of [-1, 1]) head.add(bead(onSurface(skull, [s * 0.07, 0.85, 0], [s * 0.35, 0.1, 1], 0.008), 0.021));
  head.attach('HeadTop', [0, 1.0, 0]);
  return { poses: { /* see puppets.md */ }, clips: { /* see puppets.md */ } };
}
```

## Parts, pivots and attach points

- `root.part(name, { at, turn })` makes a part; `part.part(...)` makes a child. `at` is the pivot
  (where it joins its parent, and what it turns about), in model space. `turn` is its rest turn in
  radians ([x, y, z]). Pieces are written where they sit in model space **before** any turn: model
  the head upright, then tilt it with its part's `turn`.
- Everything that should move with a part belongs to that part: eyes, brows, a mane or hat on the
  head. A piece added to the body stays behind when the head turns.
- Name parts so a game can find them: `body`, `head`, `armL`, `armR`, `legL`, `legR`, `tail`.
  Left and right are the character's own (its left is +X, since it faces +Z).
- **Which way turns go.** Every turn in claygen (`turn: [x, y, z]` on a part or in a pose,
  `op.rotateX/Y/Z`) is in radians and right-handed: a positive angle turns counterclockwise as seen
  from the positive end of its axis. For a character facing +Z, upright on y:
  - **+x** tips its top forward, toward its face (a nod, a bow); a hanging arm or leg swings back.
  - **+y** turns its face toward its own left (+X).
  - **+z** leans its top toward its own right (−X); its left arm, hanging, lifts out to the side.

  A part's `[x, y, z]` turns about Z first, then Y, then X, each about its parent's axes (three.js's
  XYZ order), so with more than one, the x turn is applied last. `op.rotateX/Y/Z` turn a shape about
  the model's origin, not a part's pivot; nested, the inner one turns first.
- `part.bend({ bones: 3 })` makes a part bend like a puppet's wire armature (a tail, a trunk, an arm
  with an elbow): a chain of bones from its pivot to its far end, each point of its clay weighted to
  the bones nearest it. Put the part's pivot at one end (a shoulder, the base of a tail): the bones run
  from there to its far end. Parts and attach points on it follow the bend. A bending part can't squash. See
  puppets.md for posing it.
- `part.attach(name, at)` adds an empty attach point. Use `RightHand` and `LeftHand` (the names
  meshgen's rigs use, so a game's held-item code works for both) and `HeadTop` for hats.

## Pieces and beads

`piece(shape, colour, opts)`: one colour of clay, sculpted with the hand-made touch.

| Option | Default | Meaning |
|---|---|---|
| `seed` | 1 | different per piece, so lumps and dents differ |
| `lumps` | 1 | uneven pressure (0 none, 0.4 careful, 1.2 rough). Lower it on faces |
| `dents` | 2 | thumb presses. 0 to 1 on a face: dents there look like damage |
| `detail` | 64 | grid cells per unit (per meter in a `meters()` toolkit). A part needs 4 or more cells across its thinnest width at the detail actually used (`--draft` halves it) |
| `cells` | none | at least this many cells across its thickness, slanted or not, whatever `detail` comes to: `cells: 4` on a face line or a brow keeps it whole in a draft too, without a higher `detail` |
| `floor` | null | the y it stands on (0 for anything on the ground), for contact shading |
| `ao` | 1 | contact shading strength. About 0.6 keeps small ears from going muddy |
| `material` | | the clay surface: `detail` (marks, 1 normal, 2 rough), `prints` (0..1), `scale` (marks per unit), `boil`, `shine` (0 chalky .. 1 smooth), `tint` (uneven colour), `wax` (glow at the edges), `glow` (a colour this piece gives off, for lamps, embers and windows) and `glowStrength` |

`bead(at, radius, colour, opts)`: a glossy sphere for eyes, buttons and nose beads. The eye check
(a warning when the eyes face away from +Z) looks at the beads on a part named `head`, or on a model
with no head at up to four beads; `{ eye: false }` leaves a bead out (a bauble, a berry, a knob) and
`{ eye: true }` counts one.

A glowing piece (`material: { glow, glowStrength }`): about 0.7 to 0.9 reads as flame, about 1.1 as
fairy lights; 2 and over blows out to white.

**Glass and water:** `piece(shape, colour, { glass: true })` or `{ water: true }` is clear, like real
glass or clear resin on a set: slightly shiny, with a faint tint of its colour, never hiding what's
inside. It gets no clay surface and doesn't darken the pieces near it. Keep glass walls at least 2 cells
thick at the detail used (thickness × detail ≥ 2, or it comes out with holes; claygen can't check a
carved wall's thickness for you), and keep its detail low (30 to 45): flat glass at high detail is many
triangles for nothing. A fish tank is one model: glass walls (a box with a slightly smaller box carved out), water
inside them, gravel, and a volume for the water.

**Volumes:** `part.volume('water', [x0, y0, z0, x1, y1, z1])` names a space in the model, in model space
at rest, so a scene can put things in it (`in: 'tank.water'`). The bake's record and scenes give it in
the model's own units (about 1 tall; `size` meters each in a `meters(size)` model). Use letters, digits,
`-` and `_`. A scene can also stand things on any part or attach point (`on: 'dresser.Shelf'`).

`meta.floats: true` says a model is meant to float (a fish, a bird, a hanging ornament, a wreath on a
wall), so it isn't warned about floating above the floor.

Contact shading is baked across pieces: where a head presses on a body, both darken a little.

## Shapes: `sd`

| Call | Shape |
|---|---|
| `sphere(cx, cy, cz, r)` | ball |
| `ellipsoid(cx, cy, cz, rx, ry, rz)` | squashed ball: most bodies, heads, muzzles, feet, leaves |
| `capsule(a, b, ra, rb = ra)` | a rolled coil from point a to b: limbs, beaks, horns, brows |
| `box(cx, cy, cz, hx, hy, hz, r)` | rounded block (half sizes); keep r > 0 |
| `torus(cx, cy, cz, R, r)` | ring lying flat |
| `cylinder(cx, cy, cz, radius, halfHeight, r = 0.02, axis = 'y')` | rounded puck standing on y, or lying along `'x'` or `'z'` (a log, an axle) |
| `cone(cx, cy, cz, rb, rt, h)` | rounded cone: noses, spikes, tree tops |
| `coil(points, r0, r1 = r0)` | a snake of clay along a path: tails, rims, handles, hair locks |
| `spiral(cx, cy, cz, r0, r1, tube, gap = 0)` | a flat spiral of rolled clay lying on y, wound from r0 out to r1; turns are 2 x tube + gap apart. Cinnamon rolls, coiled mats; for a snail shell's stripe, stand it up with `rotateZ`/`rotateX`, stretch it with `scale`, and press it onto the shell with `skin` |

## Operators: `op`

| Call | What it does |
|---|---|
| `union(...f)` | together, with a seam |
| `blend(k, ...f)` | melted together over a width k (a thumb-smoothed join) |
| `carve(k, a, b)` | a with b scooped out: mouths, nostrils, tool lines |
| `intersect(a, b)` | only where both are: cut a shape flat |
| `skin(base, region, thickness, k)` | a patch pressed onto base: tummies, muzzles, cheeks, eye discs |
| `inflate(f, r)` | fatten by r |
| `move(f, dx, dy, dz)`, `rotateX/Y/Z(f, a)` | move, turn about the origin |
| `scale(f, sx, sy, sz)`, `squash(f, sy, y0)` | stretch about the origin; squash keeping volume |
| `mirrorX(f)` | mirror across x = 0: make one ear, get the other |

Every shape carries its own bounds, so you never write a sculpting box by hand.

`onSurface(shape, from, dir, sink)` returns where a ray from `from` (inside the shape, such as the
middle of the head) going out along `dir` leaves its surface, pushed `sink` back in. Use it to seat
eyes, brows, nostrils and speckles exactly on a face. Floating details cost a round every time.

## Lessons (each one cost a round of fixing)

1. **Blend width.** Keep k under a quarter of the thinner part, or the thin part melts away.
2. **Patches are skins** made from the base piece's own shape (`op.skin(torso, region, 0.02 to 0.04)`),
   as their own piece in their own colour. A half-buried ellipsoid shows lumpy edges. Keep them at
   least about 0.011 thick: one at 0.007 showed whole in drafts but only in patches at full detail,
   with the same piece detail (0.011 fixed it). Check thin skins at full detail, not only in a draft.
3. **Real joins are separate pieces** pressed together with a slight overlap: head on body, arms on
   shoulders. Blending everything into one piece gives a blob with no structure.
4. **Detail is cells per unit, and triangles grow with its square.** For a game model (under 30,000
   triangles), big pieces at 40 to 60 look right; small details get more as their own pieces (a brow
   of radius 0.006 needs about 500). 110 to 130 on big pieces is only for close-up stills and renders,
   and gives about 100,000 triangles. Over 30,000, the warning names the heaviest pieces and their counts, in
   a draft too (what they'll come to at full detail): lower those first. Half the detail is a quarter of the triangles.
5. **Flat bottoms.** Cut what stands on the floor flat at 0
   (`op.intersect(f, sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001))`) and give it `floor: 0`.
6. **Colours shift under the warm light:** a piece renders about 12% darker in red, 23% in green and
   35% in blue than its hex. Sample the concept's colours and divide by those factors, rather than
   guessing: that saves two rounds. Pale colours would pass white that way: pick those by eye.
7. **Faces: few dents, low lumps,** details seated with `onSurface`, brows angled for the expression
   (inner ends higher is worried or sad; lower is cross).
8. **Hair is a shell, not hanging coils.** Inflate the head, cut it at a scalloped hairline (a fringe
   above the brows, lower at the nape), press grooves between the locks with `carve`, then add a few
   short flicked-out coils. Coils hung round a head look like melted chocolate.
9. **Ears are skins on a solid ear,** not a dish carved into a thin one (that punches through).
10. **Wings and feathers:** press scallops into one broad wing piece; separate feather lumps read as
    fingers.
11. **Tails:** check they aren't hidden inside a haunch or behind the body from the sheet's views.
12. **Lower the head a little into the shoulders** to hide a collar-like neck seam.
13. **Thin parts made once, placed many times.** Build an ear or a leg about the origin, then
    `op.move`/`op.rotateY`/`op.mirrorX` it into place; or give it its own part and place the part.
14. **Grooves on thin pieces (fins, leaves, ribbons): carve each surface, never through the middle.**
    Capsules carved through a fin's middle cut it into strips that read as a comb. Two shallow grooves,
    one on each side, keep it whole:
    `for (const s of [-1, 1]) fin = op.carve(0.004, fin, sd.capsule([s * (half + 0.008), y0, z0], [s * (half + 0.004), y1, z1], 0.012));`
15. **Lines drawn on a face (smiles, mouth lines, stitched seams): a thin coil, no carve.** A coil laid
    in a carved groove sinks in and out of it and reads as teeth. Seat each of its points with
    `onSurface` (sink slightly negative, about -0.002) and use 9 or more points so it stays whole:
    `sd.coil(points.map((p) => onSurface(skull, centre, [p[0] - cx, p[1] - cy, p[2] - cz], -0.002)), 0.011)`.

## Recipes

- **Face:** an ellipsoid head; a pale muzzle as its own piece pressed on the front; a dark clay nose;
  a mouth carved into the muzzle with three short capsules; bead eyes set wide just above the muzzle;
  thin capsule brows.
- **Animal standing on hind legs:** a pear body (two blended ellipsoids), legs as capsules blended
  into flattened ellipsoid feet in the same piece, arms as their own parts at the shoulders.
- **Four-legged animal:** a long body ellipsoid, four leg capsules with flattened hoof pieces in a
  darker clay, the head on a neck part so it can droop or nod, a coil tail with a tuft.
- **Clothes:** separate pieces over the body shape (`op.inflate(torso, 0.02)` cut to the garment's
  region with `intersect`), in their own colours: a smock, shorts, boots as rounded cylinders.
- **Props:** rims and handles are coils, lids are skins, and the whole thing gets `floor: 0`.
