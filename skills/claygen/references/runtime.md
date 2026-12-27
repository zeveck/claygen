# Using claygen models in a game or page

A claygen GLB works anywhere a GLB does: the shapes, lumps, dents, colours and contact shading are
baked in, and its clips are stepped on twos. The finger marks, the waxy surface, the boil, the
set and the lens are drawn at run time by the kit, for three.js.

## Setting up

```bash
node ${CLAUDE_SKILL_DIR}/claygen.cjs kit game/vendor/claygen
```

That copies `kit/` (clay.js, lens.js, stage.js) and `three/` (three.js r186 with the addons the kit
uses, and three's LICENSE) into the game. Load it with an import map, no CDN:

```html
<script type="importmap">
{ "imports": { "three": "./vendor/claygen/three/three.module.js", "three/addons/": "./vendor/claygen/three/addons/" } }
</script>
```

If the game already has a copy of three.js (for example meshgen's, which is the same r186), point
the import map at that one instead: the kit imports plain `three` and `three/addons/`.

## Loading a model and making it clay

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyClay, claySet, setupRenderer, StopClock, seekClip } from './vendor/claygen/kit/clay.js';

const set = claySet(scene, { light: 'studio', backdrop: 0xeedcc0, size: 6 });  // or your own world
setupRenderer(renderer, set);
const gltf = await new GLTFLoader().loadAsync('assets/models/bear.glb');
applyClay(gltf.scene);                    // reads each material's clay settings from the GLB
scene.add(gltf.scene);
```

`applyClay(root, opts)` also works on a GLB that claygen didn't make: it keeps its colours and
textures under the clay surface. That gives a model the clay material, not a clay shape; it won't
make a realistic model look sculpted.

## Boil the puppets, not the set

The boil shifts every clay surface a little on each new frame, the way an animator's fingers leave a
puppet slightly different every time it's moved. A real set isn't re-touched between frames, so in a
scene only the puppets should boil; a tree or a door that boils as much as a character pulses, and
its outline crawls.

- A claygen model with no clips is part of the set: `applyClay` doesn't boil it, by itself.
- `applyClay(root, { still: true })` does the same for any other model used as set dressing (and for
  claygen models made before version 2026.12.12.3, which don't say how many clips they have).
- Scenery made in code: `clay(colour, { boil: 0 })`.
- The boil shows on outlines, most against a dark background: it moves the surface along its normals,
  so the shading inside hardly changes while the anti-aliased edge pixels flip on and off. Even a
  quarter of a puppet's boil made a big tree's outline shimmer against a dark wall, which is why the
  set doesn't boil at all.
- Shadows boil with the clay: `applyClay` gives every boiling mesh a shadow material that moves the
  same way, so a puppet's shadow on itself doesn't shimmer against its surface. For a boiling mesh
  you made in code with `clay()`, call `clayShadow(mesh)`.
- The boil is in each mesh's own units, so it grows with the mesh: a model scaled up four times boils
  four times as far. Keep big pieces still, or use `unit` (below).

## The same clay at every size

Every claygen model is sculpted about 1 unit tall, so its finger marks, prints and boil are sized to
that, and they scale with the model: beside a 14 cm gecko, a 1.3 m tree has fingerprints nine times
as big. When models of very different sizes share a scene, give `applyClay` the scene's clay unit,
after each model is scaled and placed:

```js
const unit = 0.15;                          // the world size the surface was made for: the tallest puppet's height
for (const m of models) { scene.add(m); applyClay(m, { unit }); }
const rug = new THREE.Mesh(geom, clayUnit(clay(0xa8383a, { boil: 0 }), 1 / unit, unit));   // clay made in code, in meters
```

Each model then has marks of the same real size, its boil moves the same real distance, and the
marks are as deep as on its preview sheet. A model shown at two sizes gets its own materials. Without
`unit`, nothing changes. `claygen scene` does this for every model and piece in a scene.

## Lights, glows and grain

Lights step with the clock like everything else, but a light reaches the whole room, so a change in
it shows everywhere at once. A fire given a new random strength every frame (±20%) made a whole room's
back wall pump twelve times a second.

- Change lights and glows slowly and slightly: every 2nd or 3rd frame, about ±10%. The kit's
  `flicker(frame, { every: 2, amount: 0.1, seed })` gives a multiplier that does:
  `fire.intensity = 1.8 * flicker(clock.frame, { seed: 1 })`, inside the `clock.tick` branch. In
  something that loops (a scene, a title screen), give it the loop's length in frames
  (`{ loop: 24 }`) so it repeats exactly, with no jump at the seam.
- A glowing piece's `glowStrength` about 0.7 to 0.9 reads as flame, about 1.1 as fairy lights; 2 or
  more blows out to white.
- The lens's grain is redrawn every frame. In a dark or full-screen scene it was the biggest share of
  the change between frames: use `grain: 0.015` there.

## Stop-motion time

```js
const clock = new StopClock({ fps: 12 });      // 12 = on twos; 24 = on ones; 8 = rough
const mixer = new THREE.AnimationMixer(gltf.scene);
const clip = (name) => gltf.animations.find((c) => c.name === name);
let action = null, since = 0;

function play(name) {                          // call this inside the clock.tick branch below
  if (action) action.stop();                   // no crossfade: a clean switch on a frame boundary
  action = mixer.clipAction(clip(name));
  if (!clip(name).userData.loop) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
  action.reset().play();
  since = clock.t;                             // the clip starts now
}

function tick(dt) {
  if (clock.tick(dt)) {                        // a new stop-motion frame (the boil moves on by itself)
    if (!action) play('idle');
    seekClip(mixer, action, clock.t - since);  // time since this clip started: loops cycle, one-shots hold
  }
  // Move the character, the camera and everything the player controls every frame as usual:
  // only the puppet's poses and the boil step on twos.
  renderer.render(scene, camera);
}
```

- **Render every frame.** Input, movement and the camera stay smooth; the clay steps on twos.
- **Switch clips on a frame boundary, with no crossfade.** A crossfade blends two stepped clips
  into smooth motion, which loses the stop-motion look. Call `play()` inside the `clock.tick` branch.
- **Seek with the time since the clip started**, not the clock's own time: `setTime` restarts every
  action from 0, so passing `clock.t` would start a looping clip mid-cycle and end a one-shot at once.
- **Seek with `seekClip`**, not `mixer.setTime` alone: three.js pauses a one-shot once it ends, and
  `setTime` would then show its first pose for good. `seekClip` un-pauses it and seeks no further than
  its end, so it holds its last pose. Tell when a one-shot is done by its time
  (`clock.t - since >= clip.duration`), not by the mixer's `finished` event, which fires again on
  every seek past the end.
- One-shot clips (`hit`, `die`) have `clip.userData.loop` false; `play()` above plays them once and
  holds the last frame. `clip.userData.frames` is a clip's number of frames.
- Held items go on the `RightHand` and `LeftHand` nodes (`gltf.scene.getObjectByName('RightHand')`),
  hats on `HeadTop`. The model is scaled by its root node, so add items to those nodes in the
  model's own units, or undo the root's scale on a holder group.
- `applyClay` works on one model or a whole scene of them (each model goes by its own clips), and
  calling it again rebuilds the same clay. Clay made in code with `clay()`, and the set's, is left alone.
- `applyClay` once per loaded model, then `SkeletonUtils.clone(model)` for more copies (from
  `three/addons/utils/SkeletonUtils.js`; a plain `clone()` breaks a model with bending limbs): copies
  share the clay materials, so a crowd costs no more to boil than one.
- For tests and play-tests: `clock.set(seconds)` jumps straight to a time.

## The set and the lens

For a hero shot, a title screen or a page, use the whole miniature look:

```js
import { clayLens } from './vendor/claygen/kit/lens.js';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });   // the lens smooths edges itself
const lens = clayLens(renderer, scene, camera, { focus: 0.5, band: 0.3, blur: 2 });
lens.render(clock.frame);                      // instead of renderer.render
```

Glass and water pieces in a claygen model become clear when `applyClay` runs (`clear(colour, 'glass')`
or `'water'` makes one in code): drawn after the clay, casting no shadow.

`lens.track(object or point)` keeps the sharp band on a character (the middle of its bounds) or a world
point as the camera moves: each `render` sets the focus from where it is on screen. `lens.track(null)`
stops.

`claySet` options: `backdrop`, `size` (the floor's width), `light` (`studio`, `morning`, `golden`,
`overcast`, `night`, and for interiors `cozy-night`, `morning-kitchen`, `rainy-day`), `floor` (a round mat's colour), `shadowSize`. In a game world you'll often
hide the backdrop (`set.backdrop.visible = false`) and keep the lights.

For gameplay, a strong tilt-shift blur can hide what the player needs to see: keep `blur` low
(1 to 1.5) or 0, and keep the vignette and grain, which cost little and still say "photographed".
`createStage` in stage.js puts the set, the lens and a model together in one call, as the preview
sheet does.

## Sprites for 2D games

```bash
node ${CLAUDE_SKILL_DIR}/claygen.cjs sprites hero --clips idle,walk,jump --angle side --size 256
```

Each clip becomes a strip of frames (`<name>-<clip>.png`, or `<name>-<clip>-<direction>.png` with
`--dirs 4` or `8`) on a transparent background, on twos, with the clay's boil and the set's light in
them. `<name>.json` gives the frame size, the model's height in pixels (`heightPx`), the anchor (the
feet: the floor point under the model's origin, in pixels from a frame's top left, the same for every
clip and direction), and each clip's frames, fps and whether it loops. A model with no clips gives one
still (a prop, a piece of scenery).

The camera looks slightly down, so from the side the near foot is drawn a pixel or three below the anchor and
the far one about as much above it. Put the anchor on the ground line all the same, or a pixel or two above it.

**A walk that doesn't slide.** A `planted` or `run` clip from `walkCycle` (puppets.md) has its `stride`: how far
the character goes in one cycle, in the same units as `height` (in the sprites' JSON and claygen.json, and on the 3D
clip as `clip.userData.stride`). Step it by the distance moved, not by time:

```js
frame = Math.floor(((distance / stride) % 1 + 1) % 1 * frames);   // distance in the model's units, + the way it faces
```

At a speed where that passes 15 frames a second or so, change to a run, whose stride is longer.

**What shows** (`opaque: [x0, y0, x1, y1]`, under each clip) is the box round what's really drawn, in a
frame's pixels, over all the clip's frames: `x1 - x0` is the visible width. Use it to lay ground pieces side
by side, and to stand things on them: from `side` the camera looks slightly down, so a piece's front edge
is drawn a few pixels below the anchor. Overlap neighbouring pieces by about 1% of the width (3 or 4
pixels): clay ends are lumpy, and the box touches only their farthest bump. Keep those ends flat, with
nothing hanging over. The box leaves out the soft shadow, and counts glass and water only where they look at
least half solid (a jar or a puddle does, a single pane doesn't); a model that's all thin glass gives `null`.
With `--dirs 4` or `8` it covers every direction, and `opaqueByDirection` gives each one's own.

**Attach points** (`part.attach(name, at)`: a hand, the top of the head, two corners of an opening) are
written under each clip, in pixels from the anchor (+x right, +y down), one per frame as the strip is
laid out: `"attach": { "RightHand": { "right": [[dx, dy], ...] } }`, keyed by direction. A point on
the far side of the model is given too, though it's hidden, and one set off the surface (above
the hair) can lie outside the frame. A side-scroller that flips a `--dirs 1`
strip for left uses `-dx`. A model with no attach points writes none.

- `--angle`: `side` (nearly level, for side-scrollers), `three-quarter` or `top` (for top-down games).
- `--dirs 1` faces right; a side-scroller flips it for left (the light flips with it, which is rarely
  noticed). `--dirs 4` is front, right, back and left; `8` adds the diagonals.
- **Which side a sprite shows.** Facing right, a sprite shows the character's own right side (−X):
  the camera is at −X looking along +X, with its face (+Z) to the screen's right. The preview sheet's
  `side` view is the other side (+X, facing left). So something on one side only (a bow on one ear,
  a label, a patch) goes on −X to show in a side-scroller, and a head turned toward the sprite
  camera looks turned away on the sheet: check the sprite itself, not the sheet.
- The frame fits every pose of every clip, so how much of it the model fills depends on its clips (arms
  raised in a jump leave room above the head). To draw a cast at their own heights, scale each sprite by
  its JSON's `heightPx` (the pixels its height in meters, `height`, takes in a frame): on screen,
  `scale = height * pixelsPerMeter / heightPx`, the same `pixelsPerMeter` for the whole cast.
- **A floating model** (`meta.floats`: a bee, a bird) has its anchor at the floor point under it too.
  Model one with its bottom near the floor (y = 0) and the anchor is its bottom, a handy point to
  place it by. One modelled up in the air gets an anchor below its frame (`anchor[1]` larger than the
  frame's height), and its shadow falls on the floor out of the frame: give it `--no-shadow`.
- `--height-px 160` makes the model itself 160 pixels tall, whatever room its clips need: use it when you know
  the size the game draws. `--size` is a frame's height in pixels: 256 stays crisp on phones at a typical sprite size; draw
  sprites at no more than that size on screen. The JSON says the strips' total bytes.
- A sprite is lit like the preview sheet's front views, whichever way it faces, so its colours match
  the sheet and the picture. A soft contact shadow is drawn under the feet; `--no-shadow` leaves it out
  for a game that draws its own.
- Play a strip on twos: show frame `floor(t * fps) % frames`, and hold the last frame of a one-shot.

## Drawing efficiently

The clay surface is worked out for every pixel, so most of what a frame costs grows with the number of
pixels drawn. Measured on the cozy-den example (three models and a room, 82,000 triangles) at 1280x720,
one thing switched off at a time, in a browser drawing in software (so the times only compare with each
other; a graphics chip is many times faster):

| | ms a frame |
|---|---|
| everything on | 2,130 |
| a quarter of the pixels (640x360) | 680 |
| a plain material instead of the clay surface | 1,510 |
| no lens blur | 1,700 |
| no shadows | 1,990 |
| no fingerprints | no change (they switch themselves off where they'd be too fine to see) |

So the pixels drawn are the biggest lever, then the clay surface (which is the look), then the blur.

- **Cap the pixels on every device**, not only phones:
  `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`. A high-resolution screen at 2 draws
  four times the pixels of 1, for little you can see under the lens's blur and grain.
- **No antialiasing on the canvas** when you draw through `clayLens`: it multisamples its own buffer,
  so the canvas's would be done twice for nothing (`antialias: false`).
- **Draw only when something changed** on a page or a still screen (a title screen, a scene): a new
  stop-motion frame (12 a second), the camera moving, a resize. During play the camera and the player
  move every frame, so drawing every frame is right there.
- **Step down when it's slow:** if frames drawn back to back are more than about 25 ms apart, drop to
  one pixel per screen pixel (`renderer.setPixelRatio(1)`, then `lens.setSize()`). The scene page
  does this by itself.

## Phones

- The pixel cap above, and the rest of this list.
- Keep characters under about 30,000 triangles (`make --detail 0.5` roughly quarters a model's
  triangles) and a scene under about 300,000.
- One shadow-casting light with a 1024 shadow map (`set.key.shadow.mapSize.set(1024, 1024)`).
- The fingerprints are the clay shader's costliest part: `applyClay(root, { prints: 0 })` on phones.
- Shadows only need working out again when a new pose is shot: set
  `renderer.shadowMap.autoUpdate = false` and `renderer.shadowMap.needsUpdate = true` inside the
  `clock.tick` branch, unless things move between frames.
