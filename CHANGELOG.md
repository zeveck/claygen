# Changelog

## v2026.12.27.2

Walks that don't slide ([#19](https://github.com/zeveck/claygen/issues/19)):

- **`walkCycle({ planted: true })`** keeps the foot on the floor where it's put: the body dips as the feet
  land, and the other foot is lifted past. The clip, and the sprites' JSON, give its **`stride`**, how far the
  character goes in one cycle, so a game can step a walk by distance.
- **`run: true`** makes a run, with both feet in the air between steps.
- `frames` (8 for a narrow sprite strip, and the fewest for a run), `armSwing`, `feet` for feet that stay
  level, `front` for an animal on four, and `name` for a second walk in the same model.

Triangles and sizes ([#20](https://github.com/zeveck/claygen/issues/20)):

- The over-30,000-triangles warning names the heaviest pieces and their counts. A draft gives it too, with
  what they'll come to at full detail.
- `cells: 4` on a piece keeps at least that many cells across its thickness, slanted or not, in a draft too:
  for face lines, brows and whiskers.
- `sprites --height-px 160` makes the model itself that many pixels tall.
- A sprite frame too big for the browser to draw is an error now. It used to come out cut off.

Poses from the side ([#21](https://github.com/zeveck/claygen/issues/21)):

- The preview sheet shows each clip's four frames from the side too, small, on a floor line, where a pose that
  reads well three-quarter can lose its arms or its face.

Models you already have come out exactly the same.

## v2026.12.27

Sprite bounds, and props in meters ([#23](https://github.com/zeveck/claygen/issues/23)):

- **Sprites say what shows.** The JSON gives each clip's `opaque: [x0, y0, x1, y1]`, the box round what's
  drawn in a frame, so a game can lay ground pieces side by side without measuring the pictures. With
  several directions, `opaqueByDirection` has each one's own.
- **Write a prop at its real size.** `meters(size)` gives a toolkit where every length is in meters and
  `detail` is cells per meter, so one number is the same fineness on a log and on a mat.
- **Cylinders can lie down:** `sd.cylinder(..., r, 'z')` or `'x'`.

Models you already have come out exactly the same.

## v2026.12.15

- Sprites know where a model's attach points are: `claygen sprites` writes each one (a hand, the top of
  the head) into the sprite JSON, in pixels from the anchor, for every frame of every clip and
  direction, so a 2D game can put a held prop in a paw without measuring it by hand (#24; found adding
  held items to a 2D clay platformer).

## v2026.12.14

Docs for 2D sprites and props, from four sculptors making a 2D clay game's cast (#22):

- Which side a sprite shows: facing right, the character's own right side; the preview sheet's side
  view is the other side, so one-sided details go on −X, and a sprite should be checked itself.
- Which way turns go: `turn` and `op.rotateX/Y/Z` are right-handed, what +x, +y and +z do to a
  character facing +Z, and the order (Z, then Y, then X).
- A floating model's anchor is the floor point under it: model a flier with its bottom near the
  floor, or its anchor falls below the frame.
- Feet as their own parts at the ankle, turned back against the leg, so a walk's feet stay flat
  instead of rolling heel to toe.
- Thin skins (under about 0.011) can show only in patches at full detail.

## v2026.12.13.16

- A sprite's frame is measured from the model's own points as posed, seen through the camera, instead of
  from a box taken in the world and turned to the camera. The looser box wasted the frame on a long or
  deep model: a Heffalump-sized creature at `--size 256` now has 223 pixels of height instead of 204, in
  a strip no wider for its height (found making a 2D clay game with gamegen).

## v2026.12.13.15

Found making a 2D clay game with gamegen:

- Sprites are lit like the preview sheet's front views, so they keep the colours of the sheet and the
  picture. They had the key light nearly overhead (for a compact contact shadow), which left the side a
  sprite shows about a quarter darker and more orange. The contact shadow now comes from its own light,
  which adds no light, and stays as it was.
- A model can import a helper of its own (a shared body plan for a cast, beside the model or in a folder
  below it). `make` keeps those files in `source/` with the model, so a remake from there works, and lists
  them in `claygen.json`; one from outside the model's folder gets a warning.

## v2026.12.13.14

- A sprite's JSON says how tall the model is (`height`, in meters) and how many pixels that takes in a
  frame (`heightPx`). The frame fits every pose of every clip, so a model whose jump raises its arms
  fills less of it; with `heightPx` a 2D game draws a whole cast at their own heights (found making a
  2D clay game with gamegen).

## v2026.12.13.13

- A scene over its triangle budget (300,000) names the models to lighten: the heaviest of those that are
  small in the framed shot, with each one's triangles and share of the shot, and what to do (make it again
  with a lower `--detail`). Under the budget it says nothing; nothing is ever re-sculpted by itself (#17).

## v2026.12.13.12

Fixes from a bug check of the last three releases:

- A bending limb is measured as it's posed, so a raised arm or a curled tail is no longer cut off at the
  edge of a sprite, a preview sheet or a render. The kit has `boundsNow(model)` for the same.
- A second copy of a model in a scene no longer carries what was put in or on the first (a second tank
  came with the first one's pebble).
- A model `beside` another stands on whatever the room has under its own spot (the rug, or the floor
  next to it), instead of copying the other model's height.
- The help, SKILL.md and the README agree on `--clips`, `--size` and `--out` for sprites.

## v2026.12.13.11

- Clay sprites are lit from nearly overhead, so the contact shadow sits right under the feet and stays
  inside the frame (it was cut off at the frame's edge by the set's low side light).

## v2026.12.13.10

- Bending limbs (#2): `part.bend({ bones: 3 })` makes a part curve like a clay puppet's wire armature.
  A pose bends it evenly (`bend: [x, y, z]`: a tail's sway) or bone by bone (`bend: [[...], ...]`: an
  elbow); parts and attach points on it follow; the clay blends smoothly along it with no crease. Baked
  as a skinned mesh; models that don't bend come out byte for byte as before.
- `claygen view <name>` (#3): look at a model in your browser, on this computer only: orbit it, play
  each clip on twos, and show its joints (pivots, attach points and bones).
- `claygen sprites <name>` (for gamegen#63): clay sprites for 2D games. Each clip becomes a strip of
  transparent frames from one angle (side, three-quarter or top), in 1, 4 or 8 directions, with a soft
  contact shadow and one feet anchor for every clip, and a JSON describing them.
- Scenes copy repeated models with `SkeletonUtils.clone`, so bending models copy correctly.

## v2026.12.13.9

The rest of #14's lessons for scenes (#16):

- `beside: [id, 'left' | 'right' | 'front' | 'behind', gap]` places a model next to another by their bounds.
- Glass and water: `piece(shape, colour, { glass: true })` or `{ water: true }` is clear like real glass or
  clear resin on a set, slightly shiny and faintly tinted, so a fish tank is one model.
- Volumes and attach points: `part.volume('water', box)` names a space in a model; a scene puts things in it
  (`in: 'tank.water'`, a fish in the middle, a pebble on the floor) or on an attach point
  (`on: 'dresser.Shelf'`, hanging from it so it moves with it). `build` and `tick` get the volumes, for a
  fish's swim path.
- `lens.track(object or point)` keeps the lens's sharp band on a character as the camera moves.
- Light presets for interiors: `cozy-night`, `morning-kitchen` and `rainy-day`.
- The floating check looks across a model's footprint, so a gap between floorboards no longer makes a
  model look like it floats.

## v2026.12.13.8

- Drawing efficiently, for every page and game using the kit (#18). runtime.md's new section, with what a
  frame of the den example costs and where: cap the pixels at 1.5 on every device (not only phones), no
  antialiasing on the canvas under the lens (it smooths its own buffer), draw still screens only when
  something changed, and step down to one pixel per screen pixel when it's slow. The demo no longer
  smooths edges twice.
- A scene's page steps down sooner when dragging is slow (frames over 25 ms apart), but never because the
  display itself runs at 30 Hz, and not because of a pause or a tab coming back.

## v2026.12.13.7

- A scene's page does much less work. It draws only when something changed (a new pose, 12 a second;
  the camera moving; a resize) instead of 60 times a second; it doesn't smooth edges twice; it draws at
  most 1.5 pixels per screen pixel (a high-resolution screen at 2 drew four times the pixels, and the
  clay's fingerprints are worked out per pixel); and if frames are still slow while you drag, it drops to
  one pixel per screen pixel by itself.

## v2026.12.13.6

Finishes whole scenes (#15):

- A scene warns when a model passes into another by mistake (measured on their real shapes, not their
  boxes). One placed `on` or `in` another is on purpose (a fish in its tank), and so is a pair given
  `touches` (two friends holding hands).
- The scene command's time limits come from what the scene costs: loading from its number of models,
  each later step from how long the still took. Measured on a real scene of three models: about 5
  seconds for the still (shaders included) and 1.7 seconds a loop frame on the CPU, about 75 seconds
  in all for a two-second loop.
- On phones the scene page has no fingerprints anywhere, the room and backdrop included.
- `window.__scene.snap(t)` draws the live page at a time.
- The README shows a whole scene: a hedgehog and a mouse by a stove in a den, with its scene file and
  models in `examples/`.
- Checked on claude.ai: a scene made with `--embed` loads as an artifact, with its own copy of
  three.js and no CDN.

## v2026.12.13.5

- The preview sheet has a fifth view, low from near the floor, looking up, so the underside of a cap,
  a hat's brim or a chin can be checked (#4). The examples' sheets are remade with it.
- Shadows boil with the clay (#5): every boiling clay mesh gets a shadow material that moves the same
  way, so a puppet's shadow on itself stays with its surface. `clayShadow(mesh)` does it for clay made
  in code. Measured on a real scene, the difference between frames changed by about 0.01 of 255: the
  shimmer wasn't visible before at that size, and it can't be now.

## v2026.12.13.4

Fixes from an independent review of scenes:

- A loop whose clips don't fit it evenly says so: a warning names the clip that jumps at the seam and
  suggests a length, and loops up to 10 seconds are allowed so more clips fit.
- Lights repeat over the loop: `flicker(frame, { loop })` comes round exactly, so a fire no longer
  jumps in brightness at a loop's seam (scenes do this by themselves, at ±6%).
- Clips in another tool's GLB play as loops instead of once.
- Two models with the same file name each keep their own file in the scene folder.
- A `$` in a scene's title no longer garbles the page.

## v2026.12.13.3

Lessons from making a real scene end to end (a hedgehog and a mouse by a stove, in a den):

- A glowing piece's light sits at its glow and its strength is relative to the key light (default
  0.3 of it, one model-height away), so a stove's fire lights the room instead of blowing the stove
  and the rug out to white.
- The room has side walls, and by default it's big enough that no view the orbit allows sees past
  its walls; the rug is thinner, and the panelling's strips are spaced to its height.
- The motion check holds `tick()`'s motion (snow, a swimming fish) with the puppets when it measures
  the set, so only real shimmer (boil, flicker) counts against it.
- The page has `window.__scene.snap()`, which draws and returns a picture, for checks where a
  screenshot times out on a busy page.

## v2026.12.13.2

- Whole scenes (#15): `claygen scene <scene.js>` puts models made with `make` together in a set
  built in code, and writes a folder that works on its own: an interactive page (drag to look
  around, starting on a framed shot, limited so you can't see behind the set), a still, a looping
  WebP, a sheet of loop frames to check, and `claygen-scene.json`. Models are sized, stood on,
  put inside or against what they name; heroes are framed and the lens follows them; a clay room
  (boards, wall, panelling, rug, window) comes from a few words; glowing pieces get lights that
  flicker slowly; the clay surface is the same size on every model; only the puppets boil.
- The motion check (#10): the scene's frames 5 and 6 compared per screen region, with grain,
  flicker, set boil and all boil each switched off in turn, and the set measured with the puppets
  held still. A warning when the set moves.
- `--embed` writes the models as text, for hosts that won't serve `.glb` files (Claude artifacts).
- The kit's `scene.js` (`buildScene`, `startScenePage`) and `scene-plan.js` do the work, so a game can
  use a scene too. `references/scenes.md` covers planning, the scene file, checking and sharing;
  scenes are only ever shared when you ask.

## v2026.12.13

- The clay surface can be the same real size across a scene: `applyClay(model, { unit })`, after a
  model is placed, gives a 1.3 m tree and a 14 cm gecko finger marks of the same size, boil of the
  same real distance and marks as deep as on their preview sheets; `clayUnit` does the same for clay
  made in code. Without `unit` nothing changes.
- `flicker(frame, { every, amount, seed })` for lights and glows that change slowly and slightly, and
  runtime.md on lights, glow strengths and a gentler grain for dark scenes (#12).

## v2026.12.12.6

- Warnings that props which are already right can clear (#11): beads on a tree or a dresser are no
  longer taken for eyes (the eye check looks at a `head` part's beads, or at up to four beads on a
  model with no head; `bead(..., { eye: false })` leaves one out), `meta.floats: true` says a fish,
  a bird or a wreath is meant to float, and a thin piece is named by its seed, colour and place.
- Two modelling lessons (#13): grooves on thin pieces go on each surface, never through the middle;
  lines on a face are a coil seated with `onSurface`, with no carve. And glow strengths that read as
  flame (about 0.7 to 0.9).

## v2026.12.12.5

- The set doesn't boil at all now (#9). A quarter of a puppet's boil still made a big tree's outline
  shimmer against a dark wall, so models with no moves, `{ still: true }` and the set's sweep
  backdrop stay perfectly still, and only the puppets boil. Give scenery made in code `boil: 0`.
  runtime.md says why: the boil shows on outlines, most against dark backgrounds.

## v2026.12.12.4

- `applyClay` can be called again (a phone setting, a model added to a stage) and gives the same
  clay: bead eyes stay glossy and each piece keeps its own settings. One call over a whole scene
  treats each model by its own moves, leaves clay made in code alone, and keeps glass see-through.
- Remaking an edited model from another folder reuses its folder instead of making a `-v2`, and the
  preview finds its concept picture from anywhere: `claygen.json` keeps its paths relative to the
  model's folder.
- runtime.md: tell when a one-off move is done by its time, not three.js's `finished` event.

## v2026.12.12.3

- The set stays still while the puppets boil. A model with no moves (a tree, a door, a lamp) now
  boils a quarter as much, the way a real set isn't re-touched between frames, so big pieces no
  longer pulse. `applyClay(root, { still: true })` does the same for any model, including ones made
  before this version. `references/runtime.md` has a new section on it.

## v2026.12.12.2

- One-shot moves (a hop, a fall, a wave that isn't a loop) show on the preview sheet and in renders:
  they used to show only their first pose. In games, the kit's new `seekClip` keeps a one-shot on its
  last pose after it ends, instead of jumping back to its first (#7).
- The lens skips its blur at `blur: 0`, keeping the vignette and grain, so phones don't do the work
  for nothing (#8).

## v2026.12.12

- First version: sculpt clay models in code, bake them to GLB with poses and clips on twos, preview sheets, and the runtime kit (clay surface, boil, set, lens).
