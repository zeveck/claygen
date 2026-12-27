---
name: claygen
description: Make stop-motion clay (claymation, plasticine) 3D models in code - characters, creatures and props sculpted from soft shapes with finger marks, lumps and thumb dents, posed and animated on twos (walk, hop, wave, idle), baked to one game-ready GLB each with a preview sheet, plus a runtime kit that gives a three.js game or page the clay surface, the boil, the miniature set and the macro lens. Also whole scenes: several models placed in a room built in code, as an interactive page with a still and a looping WebP. No API key or paid service. Use when someone asks for clay, claymation, plasticine or stop-motion 3D models, characters or scenes (dioramas), or a game with a stop-motion clay look.
disable-model-invocation: false
allowed-tools: "Bash(node ${CLAUDE_SKILL_DIR}/claygen.cjs *), Bash(node */claygen/claygen.cjs *)"
argument-hint: <what to make> [--height meters] [--reference picture.png] [--draft] [--scene]
---

# claygen

claygen makes things that look sculpted from plasticine and shot one frame at a time on a tabletop.
You write a small model file in JavaScript; claygen sculpts it, bakes it to a GLB and renders a
preview sheet for you to check. Clay reads as clay only when four things are true together:

1. **Pressed shapes.** Pieces melt together at their joins. Nothing is perfectly round, and thumb
   dents and lumps stay in the surface. *This is your job: the model file.*
2. **A matte, waxy material** with finger marks and prints. Only beads (eyes, buttons) shine.
3. **Stop-motion time.** Poses change 12 times a second ("on twos") and hold, never smooth. Between
   frames every surface shifts slightly, as if touched again: the boil.
4. **A miniature set.** A paper sweep, warm studio light, soft contact shadows, and a macro lens
   that keeps a band in focus.

claygen bakes 1 into the GLB, and 3 into its clips. The kit (`kit/`) restores 2 and 4 in any
three.js page, and the preview sheet always shows all four, so what you check is what a game shows.

The CLI sits next to this file. Every command prints one JSON line on stdout; progress goes to stderr:

```bash
node ${CLAUDE_SKILL_DIR}/claygen.cjs <command> [target] [options]
```

Ask the user questions in plain words in your reply. Never use a question tool.

## The loop

1. **Pin the brief:** the subject, its real height in meters (`--height`; a game character is
   about 1.7, a toy 0.2), which clips it needs, and the feeling. Write it as one sentence at the top
   of the model file.
2. **Get a picture to sculpt from.** A concept picture keeps the design, proportions and colours
   honest, and it's what you'll compare against. If the imagegen2 skill is installed, make one (a
   few cents) in a claymation style; otherwise use one the user gives you, or sculpt from the
   description alone. See `references/concepts.md` for the prompt that works.
3. **Write the model file** (`references/modelling.md`): parts with pivots, pieces of one colour
   each, bead eyes, poses and clips. Model it about 1 unit tall, standing on y = 0, facing +Z.
4. **Make it:** `node ${CLAUDE_SKILL_DIR}/claygen.cjs make clay/bear.model.js --height 0.35`.
   Use `--draft` while iterating: half the detail, a quarter of the triangles, faster. A make with
   its preview takes up to a minute or two: give the command a time limit of 5 minutes.
5. **Look at `preview/sheet.png`** with the Read tool, and at the JSON `warnings`. Crop and zoom
   into the face and joins (python3 with PIL). Check every item of the checklist below.
6. **Fix the biggest problems and make it again.** Expect five or six rounds for a character. The
   first one is never the one to deliver. Stop when it reads clearly as clay and as its picture.
7. **Deliver** without `--draft`, and tell the user where the files are.

## Whole scenes

Several subjects in a place ("a gecko and a frog in a cozy Christmas den", "a diorama of a
snail's garden"), or `--scene`, mean a whole scene: the models placed together in a room built in
code, delivered as a folder with an interactive page, a still and a looping WebP. **Read
`references/scenes.md` first.** In short:

- **Say the plan before making anything:** the cast and key props you'll sculpt (by default up to 3
  characters and 4 props), what you'll build in code, and how long it will take.
- Sculpt each model with the loop above, then write a scene file and run
  `node ${CLAUDE_SKILL_DIR}/claygen.cjs scene <scene.js>`. Check the still, the loop sheet, the
  warnings and the motion check against the scene checklist in scenes.md.
- **Offer to share it; never share or publish it on your own,** and never offer for a scene marked
  `meta.private`.

## Check every sheet against this

Look at the frames, not the code.

- [ ] **Reads as clay at first glance:** matte, lumpy, marked. Nothing looks like smooth plastic.
- [ ] **Matches its picture:** proportions, silhouette, colours and the face's expression.
- [ ] **Joins:** pieces of one colour melt together; pieces of different colours press into each
      other (a slight overlap), with no gaps and no floating details.
- [ ] **No sculpting faults:** no chunks cut off, no stair-steps on thin parts, no holes.
- [ ] **Faces read:** bead eyes with a highlight, a clear expression, three-quarter friendly.
- [ ] **Stands on the floor, faces the red arrow (+Z)**, and is the height the JSON says.
- [ ] **Clips:** each moves the way its name says, from the right pivots, with anticipation,
      squash on landing and a settle. A loop's last frame is one small step from its first.
- [ ] **Colours:** five or six main clays, soft not saturated, in one family of warmth.
- [ ] **The JSON `warnings` list is empty.** Under 30,000 triangles for a game character.

## The look, in rules

- **Chunky proportions.** Small parts are bigger than life: thick legs, big heads, fat ears.
- **One colour, one piece.** A tummy, a muzzle, a cheek is a separate piece pressed on (`op.skin`).
- **Separate pieces at real joins.** A head pressed onto a body, arms pressed onto shoulders: a
  visible seam reads as handmade. One huge blend reads as a blob.
- **Asymmetry.** A different `seed` per piece; a slight head tilt gives a character its charm.
- **Turn characters three-quarters to the camera** and show the side that says what they are.
- **Original characters only.** Never imitate a studio's characters or a living franchise's
  designs; for public-domain characters, work from the original book, not later adaptations.

## Commands and options

| Command | What it does |
|---|---|
| `make <model.js>` | Sculpt, bake `<name>.glb`, write `claygen.json`, render `preview/sheet.png` |
| `preview <name or file.glb>` | The sheet again (`--clips`, `--light`, `--reference`) |
| `render <name or file.glb>` | A still (`--still <frame>`) or a loop (`--loop --clip <name>`, needs ffmpeg) on the set |
| `inspect <name or file.glb>` | Size, parts, triangles, clips (instant) |
| `kit <folder>` | Copy the runtime kit and three.js into a game or page |
| `sprites <name or file.glb>` | Clay sprites for a 2D game: each clip as a strip of transparent frames from one angle (`--angle`, `--dirs`, `--size` or `--height-px`, `--clips`, `--no-shadow`), with a JSON of frame size, feet anchor and the height in pixels; see `references/runtime.md` |
| `view <name or file.glb>` | An interactive viewer in the browser, on this computer only, until stopped: orbit, play each clip, show the joints (`--port`). Start it in the background and tell the person its address; stop it when they're done |
| `scene <scene.js>` | Place models in a scene: a folder with the page, `renders/still.png`, `loop.webp`, `loop-sheet.png` and `claygen-scene.json` (see `references/scenes.md`) |

| Option | Meaning |
|---|---|
| `--dir <path>` | Where model folders go (default `assets/claygen`) |
| `--name <name>` | The folder and file name (default: the model's `meta.name`) |
| `--height <meters>` | The model's real height (default: its own units) |
| `--detail <x>` | Scale every piece's detail (0.5 is lighter and faster) |
| `--draft` | Same as `--detail 0.5` |
| `--no-preview` | Skip the preview sheet (no browser) |
| `--reference <file>` | A picture to show beside the views (default: the model's `meta.reference`) |
| `--clips <a,b>` | Clips for `preview` and `sprites` |
| `--clip <name>` | The clip for `render` |
| `--still <frame>` | `render`: one frame (default 0) |
| `--loop` | `render`: every frame of `--clip`, as an animated WebP |
| `--size <s>` | `render`: `small`, `sd`, `wide`, `hd`, `square` or `WxH` (default `small`; `scene`: `wide`); `sprites`: a frame's height in pixels (default 256) |
| `--height-px <n>` | `sprites`: the model's own height in pixels, whatever room its clips need (instead of `--size`) |
| `--light <preset>` | `studio`, `morning`, `golden`, `overcast`, `night`, and for interiors `cozy-night`, `morning-kitchen` or `rainy-day` |
| `--turn <radians>` | `render`: turn the model (default -0.45, three-quarter) |
| `--out <file>` | `render`: where to write; `scene`: the folder (default `scenes/<name>`); `sprites`: the folder (default `<model>/sprites`) |
| `--seconds <n>` | `scene`: the loop's length (default: one every clip fits evenly) |
| `--embed` | `scene`: models as `.glb.json` text, for hosts that won't serve `.glb` (Claude artifacts) |
| `--no-render` | `scene`: write the folder only, without a browser |
| `--port <n>` | `view`: the port (default 8738) |
| `--angle <a>` | `sprites`: `side`, `three-quarter` or `top` (default `side`) |
| `--dirs <n>` | `sprites`: 1 (facing right; mirror for left), 4 or 8 directions (default 1) |
| `--no-shadow` | `sprites`: leave out the soft contact shadow |
| `--dry-run` | Say what would happen, without sculpting or opening a browser |

Previews and renders need `playwright-cli` (`npm install -g @playwright/cli`, then
`npx playwright install chromium`); it draws WebGL on the CPU, so no GPU is needed. A render opens
one browser and always closes it. Keep previews small while iterating.

## Files

```
assets/claygen/bear/
  bear.glb            stands on y = 0, faces +Z, in meters; a node per part, clips on twos
  claygen.json        what was made: height, size, parts, poses, clips, triangles, warnings
  preview/sheet.png   five views (front, three-quarter, side, back, low) with the height and a +Z arrow, the reference, a row per clip (three-quarter, and small from the side)
  source/             a copy of the model file, so it can be made again
  renders/            stills and loops from render
```

Making the same model file again (or its copy in `source/`) replaces its own folder; claygen never overwrites a folder made
from anything else (that becomes `bear-v2`).

## References (read when needed)

- `references/modelling.md`: the model file, every shape and operator, pieces, beads, parts,
  pivots and attach points, and the modelling lessons and recipes. **Read before modelling.**
- `references/puppets.md`: poses, clips on twos, walk cycles, hops, loops that close.
- `references/concepts.md`: concept pictures to sculpt from, with imagegen2 or without.
- `references/runtime.md`: using the GLBs in a three.js game or page with the kit: the clay
  surface, the boil, the clock, the set, the lens, lights, phones.
- `references/scenes.md`: whole scenes: the plan, the scene file, the command, the checklist and
  sharing. **Read before making a scene.**

claygen learned its look from claymation (github.com/fournarin/claymation, MIT, by Narinthon
Yangngam); the checklist and many lessons here are adapted from its SKILL.md.
