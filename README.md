# claygen

**Stop-motion clay models, sculpted in code.** Ask Claude for a clay character, creature or prop,
and claygen sculpts it from soft shapes, presses in lumps and thumb dents, poses it like a
stop-motion puppet, and gives you a 3D file ready for a game, with a picture sheet to check it by.

It needs no account, no API key and no paid service.

<p align="center"><img src="examples/media/demo.jpg" width="900" alt="Three clay models made with claygen on a paper set: a green snail with a striped shell, a little clay person in a yellow knitted jumper, and a red toadstool lamp with cream spots"></p>

## Examples

Each example in [`examples/`](examples) is one small model file, the concept picture it was
sculpted from, and what claygen made from it: the 3D file, its description and its preview sheet.

- **snail**: a creature, 12 cm, that looks around.
- **mushroom-lamp**: a prop, 25 cm, with glowing gills.
- **puppet**: a character, 30 cm, with idle, walk, hop and wave, and points to hang things on its
  hands and head.

<p align="center"><img src="examples/media/puppet-sheet.jpg" width="800" alt="The puppet's preview sheet: front, three-quarter, side and back views beside its concept picture, then frames of its idle, walk, hop and wave"></p>

To see them move, serve the repository folder (for example `python3 -m http.server`) and open
`examples/demo/`.

## What it does

A model only looks like clay when several things are true together. claygen does all of them:

- **Pressed shapes.** Pieces melt together at their joins, with lumps of uneven pressure and the
  odd thumb dent. Nothing is perfectly round.
- **A waxy, matte surface** with finger marks and prints. Only beads, like eyes, shine.
- **Stop-motion time.** Puppets move 12 poses a second ("on twos") and hold each one, the way
  animators shoot clay. Between frames the surface shifts very slightly, as if touched again.
- **A miniature set:** a paper backdrop, warm studio light, soft shadows and a macro lens.

For each model you get:

- **`<name>.glb`**, a standard 3D file: standing on the ground, facing forward, in meters, with its
  moves (idle, walk, hop, wave and so on) built in.
- **A preview sheet**: front, three-quarter, side and back views, the picture it was sculpted from,
  and frames from each move.
- **`claygen.json`**, a short description: its size, parts, moves and anything that looked wrong.

And for games and web pages, a small **kit** brings back the clay surface, the shimmer between
frames, the set and the lens in any three.js page, on computers and phones.

## Install

In Claude Code:

```
/plugin marketplace add zeveck/claygen
/plugin install claygen@claygen
```

Then ask for things like:

- *"Make a clay snail for my garden game, 12 cm tall, with a look-around animation."*
- *"A claymation knight, 1.8 m, with idle, walk, attack and hit."*
- *"A clay toadstool lamp, as a prop."*

Previews need [playwright-cli](https://www.npmjs.com/package/@playwright/cli) (it draws in a
browser without a screen or graphics card): `npm install -g @playwright/cli`, then
`npx playwright install chromium`. Looping animations also need [ffmpeg](https://ffmpeg.org).
claygen needs Node 20.12 or newer.

**Better with a picture.** If the [imagegen2](https://github.com/zeveck/imagegen2) skill is
installed, Claude first draws a clay concept picture (a few cents) and sculpts to match it. Without
it, claygen sculpts from your description.

## How it works

Claude writes a small model file: the shapes in code, one colour of clay per piece, the parts that
move, and the poses. claygen sculpts it, bakes the 3D file, and renders the preview sheet. Claude
looks at the sheet, compares it with the picture, and fixes what's off. A character usually takes
five or six rounds.

## Options

| Command or option | What it does |
|---|---|
| `make <model.js>` | Sculpt a model file into a 3D file and a preview sheet |
| `preview <name>` | Make the preview sheet again |
| `render <name>` | A picture (`--still`) or a looping animation (`--loop --clip walk`) on the set |
| `inspect <name>` | Size, parts, triangles and moves |
| `kit <folder>` | Copy the clay kit and three.js into a game or page |
| `--dir <folder>` | Where models go (normally `assets/claygen`) |
| `--name <name>` | What to call the model |
| `--height <meters>` | How tall it really is |
| `--detail <x>` | More or less detail (0.5 is lighter, for phones and quick looks) |
| `--draft` | Quick and light: the same as `--detail 0.5` |
| `--no-preview` | Skip the preview sheet |
| `--reference <picture>` | The picture to show beside the views |
| `--clips <a,b>` | Which moves the preview sheet shows |
| `--clip <name>` | The move to render |
| `--still <frame>` | Render one frame |
| `--loop` | Render the whole move as a looping animation |
| `--size <size>` | `small`, `sd`, `hd`, `square`, or width x height |
| `--light <light>` | `studio`, `morning`, `golden`, `overcast` or `night` |
| `--turn <angle>` | Turn the model for a render |
| `--out <file>` | Where to save a render |
| `--dry-run` | Say what would happen, without doing it |

## For developers

`skills/claygen/claygen.cjs` is the command-line tool (no dependencies). `lib/` sculpts and bakes
in plain JavaScript; `kit/` is the three.js runtime; `viewer/` holds the pages the previews render
in; `vendor/` is three.js r186. `references/runtime.md` shows how to use the models in a game.

Run the tests with `node --test`. To try the skill without installing it:
`claude --plugin-dir skills`.

## Credits

claygen learned its look from **[claymation](https://github.com/fournarin/claymation)** by
Narinthon Yangngam (MIT License), which showed that convincing clay can be made entirely in
three.js code. claygen's clay surface, set, lens and sculpting core are adapted from claymation's
`claykit.js` and `claypost.js`, and its checklist and many of its modelling lessons from
claymation's `SKILL.md`. Each adapted file says so, and claymation's licence is in
`skills/claygen/kit/LICENSE-claymation.txt`, which travels with the kit into games.

The signed-distance shapes and smooth blend are Inigo Quilez's widely used formulas
(iquilezles.org). 3D rendering uses [three.js](https://threejs.org) (MIT License), included in
`skills/claygen/vendor/` with its licence.

## License

MIT. See [LICENSE](LICENSE).
