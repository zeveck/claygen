# claygen

Make stop-motion clay models (characters, creatures and props that look sculpted from plasticine
and shot one frame at a time) from a single [Claude Code](https://github.com/anthropics/claude-code)
skill. Describe what you want, and Claude sculpts it in code: soft shapes pressed together, lumps of
uneven pressure, thumb dents and finger marks, a puppet's poses and moves on twos. You get one GLB
per model, with every animation inside, sized in meters and ready for three.js, Godot and most other
engines, plus a preview sheet to check it by and a small kit that gives a game the full clay look.
Ask for a whole scene and it places the models together in a room made of clay, as a page you can
look around, with a still and a looping animation.

There's no account, API key or paid service, and no npm packages to install: you need Node 20.12+.
Use it as a `/claygen` slash command inside an agent, or as a standalone Node CLI from your terminal.

It's a sibling of [meshgen](https://github.com/zeveck/meshgen),
[imagegen2](https://github.com/zeveck/imagegen2),
[anim8gen](https://github.com/zeveck/anim8gen),
[audiogen](https://github.com/zeveck/audiogen) and
[nanogen](https://github.com/zeveck/nanogen), and the source of clay models for
[gamegen](https://github.com/zeveck/gamegen)'s stop-motion games.

---

## See it

<img src="examples/media/demo.jpg" alt="Three clay models made with claygen on a paper set: a green snail with a striped shell, a little clay person in a yellow knitted jumper, and a red toadstool lamp with cream spots" width="100%">

A snail, a little clay person and a toadstool lamp, each sculpted by claygen from a one-line
request and an imagegen2 concept picture. They move the way stop-motion puppets do: twelve poses a
second, each one held, with the clay shifting very slightly between frames, as if just touched.

<table>
  <tr>
    <td><img src="examples/assets/claygen/puppet/renders/puppet-walk.webp" alt="The clay person walks on the spot, arms and legs swinging in stop-motion steps" width="100%"></td>
    <td><img src="examples/assets/claygen/puppet/renders/puppet-hop.webp" alt="The clay person crouches, springs up with arms out, lands with a squash and settles" width="100%"></td>
  </tr>
  <tr>
    <td><img src="examples/assets/claygen/puppet/renders/puppet-wave.webp" alt="The clay person waves" width="100%"></td>
    <td><img src="examples/assets/claygen/snail/renders/snail-look.webp" alt="The snail turns its head and leans its eye stalks to look around" width="100%"></td>
  </tr>
</table>

### A whole scene

<img src="examples/media/cozy-den.jpg" alt="A clay hedgehog and a grey clay mouse with a green scarf and a mug of cocoa stand on a red rug by a little black iron stove with a glowing fire, in a den with panelled walls, a bookshelf and a window with snow falling" width="100%">

<img src="examples/media/cozy-den-loop.webp" alt="The same den moving: the hedgehog and the mouse breathe and shift on twos, the fire flickers gently and snow falls past the window" width="50%">

"A hedgehog and a field mouse share cocoa by a little iron stove in a cozy den, on a snowy night."
claygen sculpted the three models, then `claygen scene` placed them in a room built in code and
wrote a folder with a page you can look around in, this still and the loop. The scene file is
[`examples/scenes/cozy-den.scene.js`](examples/scenes/cozy-den.scene.js).

### From shapes to clay

<img src="examples/media/breakdown.jpg" alt="The same clay person three times: the baked 3D file alone, then with the clay surface, then with the set's light and the macro lens" width="100%">

A model only reads as clay when several things are true together. The 3D file carries the
sculpting: pressed shapes, lumps, dents and soft shading where pieces meet (left). claygen's kit
adds the clay surface: finger marks and prints, a waxy glow, and the "boil" that moves it a little
each frame (middle). The miniature set adds warm studio light, soft shadows and a tilt-shift lens
with grain (right).

### A preview sheet with every model

<img src="examples/media/puppet-sheet.jpg" alt="The clay person from the front, three-quarter, side, back and low beside its concept picture, then frames of its idle, walk, hop and wave" width="100%">

Front, three-quarter, side, back and a low view from near the floor (for the underside of a cap or a chin), with its height and a red arrow showing which way it faces,
the picture it was sculpted from, and frames from each move. Claude checks every sheet against a
checklist and fixes what's off: a character usually takes five or six rounds.

---

## Install

### Claude Code

Install claygen as a Claude Code plugin (Claude Code 2.1.275 or later):

```text
/plugin install claygen --marketplace zeveck/claygen
```

Or in two steps, which also works on older versions:

```text
/plugin marketplace add zeveck/claygen
/plugin install claygen@claygen
```

The skill is then available as `/claygen` (or `/claygen:claygen`). Update to a new release with:

```bash
claude plugin marketplace update claygen
claude plugin update claygen@claygen
```

then run `/reload-plugins` in any open session. `claude plugin list` shows the installed version,
and `node <skill>/claygen.cjs --version` prints it.

Without the plugin system, copy the `skills/claygen/` folder into `.claude/skills/claygen/` in a
project or your user skills directory. Copies don't update; re-copy to upgrade.

```bash
git clone --depth 1 https://github.com/zeveck/claygen /tmp/claygen
mkdir -p .claude/skills && cp -r /tmp/claygen/skills/claygen .claude/skills/
node .claude/skills/claygen/claygen.cjs --version
```

### What else it uses

- **Previews and renders** draw in a browser without a screen or graphics card, through
  [playwright-cli](https://www.npmjs.com/package/@playwright/cli):
  `npm install -g @playwright/cli`, then `npx playwright install chromium`.
- **Looping animations** need [ffmpeg](https://ffmpeg.org) with WebP support.
- **Concept pictures** (optional): if the [imagegen2](https://github.com/zeveck/imagegen2) skill is
  installed, Claude first draws a claymation concept picture (a few cents, with imagegen2's OpenAI
  key) and sculpts to match it. Pictures keep a design honest. Without imagegen2, claygen sculpts
  from your description, or from a picture you give it.

---

## Use

### From Claude Code

Ask in plain words:

```
/claygen a clay snail for my garden game, 12 cm, that looks around
/claygen a claymation knight, 1.8 m, with idle, walk, attack and hit
/claygen a clay toadstool lamp with glowing gills, 25 cm
/claygen give the knight a wave
/claygen a scene of a gecko and a frog in a cozy Christmas den
```

For a scene, Claude says first what it will sculpt, what it will build in code and how long it will
take, and keeps it small unless you ask for more. It never shares or publishes a scene unless you
ask it to.

### From the shell

`claygen.cjs` is a self-contained Node CLI. Claude writes the model file (the shapes in code); the
CLI sculpts, bakes and checks it:

```bash
node skills/claygen/claygen.cjs make clay/snail.model.js --height 0.12
node skills/claygen/claygen.cjs preview snail
node skills/claygen/claygen.cjs render snail --loop --clip look
node skills/claygen/claygen.cjs kit game/vendor/claygen
node skills/claygen/claygen.cjs scene clay/den.scene.js
```

That's the path in a clone of this repository. With the plugin, the CLI is in the plugin cache
(`~/.claude/plugins/cache/claygen/claygen/<version>/claygen/`).

Each model gets a folder like `assets/claygen/snail/` holding `snail.glb` (the file your game
loads), `preview/sheet.png`, `claygen.json` (its size, parts, moves and anything that looked wrong)
and a copy of its model file in `source/`. Every command prints one JSON line.

A scene gets a folder like `scenes/den/` that works on its own: `index.html` (drag to look
around; open it through any static server, such as `python3 -m http.server --bind 127.0.0.1`), the
models, the kit and three.js, `renders/still.png`, `renders/loop.webp`, and `claygen-scene.json`
(what's in it, anything that looked wrong, and how much moves between frames).

---

## What it does

| Command or option | What it does |
|---|---|
| `make <model.js>` | Sculpt a model file into a 3D file and a preview sheet |
| `preview <name>` | Make the preview sheet again |
| `render <name>` | A picture (`--still`) or a looping animation (`--loop --clip walk`) on the set |
| `inspect <name>` | Size, parts, triangles and moves |
| `kit <folder>` | Copy the clay kit and three.js into a game or page |
| `scene <scene.js>` | Put models together in a scene: a page to look around, a still and a looping animation |
| `sprites <name>` | Clay sprites for a 2D game: each move as a strip of frames with a see-through background |
| `view <name>` | Look at a model in your browser: turn it around, play each move, see its joints |
| `--dir <folder>` | Where models go (normally `assets/claygen`) |
| `--name <name>` | What to call the model |
| `--height <meters>` | How tall it really is |
| `--detail <x>` | More or less detail (0.5 is lighter, for phones and quick looks) |
| `--draft` | Quick and light: the same as `--detail 0.5` |
| `--no-preview` | Skip the preview sheet |
| `--reference <picture>` | The picture to show beside the views |
| `--clips <a,b>` | Which moves the preview sheet shows, or sprites are made of |
| `--clip <name>` | The move to render |
| `--still <frame>` | Render one frame |
| `--loop` | Render the whole move as a looping animation |
| `--size <size>` | A render's size: `small`, `sd`, `wide`, `hd`, `square`, or width x height; for sprites, a frame's height in pixels |
| `--height-px <n>` | How tall sprites draw the model itself, in pixels (instead of `--size`) |
| `--light <light>` | `studio`, `morning`, `golden`, `overcast`, `night`, and for rooms `cozy-night`, `morning-kitchen` or `rainy-day` |
| `--turn <angle>` | Turn the model for a render |
| `--out <file>` | Where to save a render, or a scene's or sprites' folder |
| `--seconds <n>` | How long a scene's loop is |
| `--embed` | Store a scene's models as text, for hosts that won't serve 3D files (like Claude artifacts) |
| `--no-render` | Write a scene's folder without the pictures |
| `--port <n>` | The port `view` uses (normally 8738) |
| `--angle <angle>` | The angle sprites are seen from: `side`, `three-quarter` or `top` |
| `--dirs <n>` | How many ways a sprite faces: 1, 4 or 8 |
| `--no-shadow` | Sprites without a shadow under the feet |
| `--dry-run` | Say what would happen, without doing it |

**In a game:** the 3D files work anywhere a GLB does: the sculpting is baked in, and the moves are
stepped on twos, so they play as stop motion in any engine. In a three.js game or page, the kit
(`claygen kit`) brings back the clay surface, the boil, the set and the lens, and works on phones.
[`references/runtime.md`](skills/claygen/references/runtime.md) shows how; the
[demo page](examples/demo/index.html) puts it together (serve the repository folder, for example
with `python3 -m http.server`, and open `examples/demo/`).

**Examples:** each one in [`examples/`](examples) is a model file, the concept picture it was
sculpted from, and what claygen made from it.

- **snail**: a creature, 12 cm, that looks around.
- **mushroom-lamp**: a prop, 25 cm, with glowing gills.
- **puppet**: a character, 30 cm, with idle, walk, hop and wave, and points on its hands and head
  to hang things on.
- **hedgehog**, **mouse** and **stove**, and the scene that puts them together,
  [`scenes/cozy-den.scene.js`](examples/scenes/cozy-den.scene.js): run it with
  `node skills/claygen/claygen.cjs scene examples/scenes/cozy-den.scene.js --dir examples/assets/claygen --out out/cozy-den`.

---

## Licensing & terms

- **Your models are yours.** claygen calls no service, so nothing you make depends on anyone's terms.
- **Characters:** claygen is for original designs. It won't imitate a studio's characters; for an
  old public-domain character, it works from the original book, not later films or toys.
- **claymation**'s code, adapted in claygen's kit and sculpting core, is under its MIT license
  ([`skills/claygen/kit/LICENSE-claymation.txt`](skills/claygen/kit/LICENSE-claymation.txt)), which
  travels with the kit into games.
- **three.js** is vendored under its MIT license
  ([`skills/claygen/vendor/LICENSE`](skills/claygen/vendor/LICENSE)).

---

## Repository Layout

The distributable skill lives in `skills/claygen/`: `SKILL.md` and `references/` (what Claude
follows), `claygen.cjs` (the CLI), `lib/` (sculpting and baking, in plain JavaScript), `kit/` (the
three.js runtime), `viewer/` (the pages previews render in) and `vendor/` (three.js r186, the same
version as meshgen's). The plugin is rooted at `skills/`, so an install copies only the skill:
`skills/.claude-plugin/plugin.json` is the plugin manifest and `.claude-plugin/marketplace.json` the
marketplace. Test the plugin locally with `claude --plugin-dir skills`. Releases are listed in
[`CHANGELOG.md`](CHANGELOG.md).

## Development

```bash
npm test      # node --test tests/*.test.mjs
```

The tests need no browser: they sculpt and bake small models, read the GLB back with three.js's own
loader, and play its moves frame by frame. CI runs them on every push.

---

## Credits

claygen learned its look from **[claymation](https://github.com/fournarin/claymation)** by
Narinthon Yangngam (MIT License), which showed that convincing clay can be made entirely in three.js
code. claygen's clay surface, set, lens and sculpting core are adapted from claymation's
`claykit.js` and `claypost.js`, and its checklist and many of its modelling lessons from
claymation's `SKILL.md`; each adapted file says so. The signed-distance shapes and smooth blend are
Inigo Quilez's widely used formulas ([iquilezles.org](https://iquilezles.org)). Shape and spirit
borrowed from [meshgen](https://github.com/zeveck/meshgen): a single-folder skill with no npm
packages, a Node CLI that prints JSON, and a preview sheet for every model. The examples' concept
pictures came from imagegen2.

## License

MIT
