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
import { applyClay, claySet, setupRenderer, StopClock } from './vendor/claygen/kit/clay.js';

const set = claySet(scene, { light: 'studio', backdrop: 0xeedcc0, size: 6 });  // or your own world
setupRenderer(renderer, set);
const gltf = await new GLTFLoader().loadAsync('assets/models/bear.glb');
applyClay(gltf.scene);                    // reads each material's clay settings from the GLB
scene.add(gltf.scene);
```

`applyClay(root, opts)` also works on a GLB that claygen didn't make: it keeps its colours and
textures under the clay surface. That gives a model the clay material, not a clay shape; it won't
make a realistic model look sculpted.

## Stop-motion time

```js
const clock = new StopClock({ fps: 12 });      // 12 = on twos; 24 = on ones; 8 = rough
const mixer = new THREE.AnimationMixer(gltf.scene);
let current = mixer.clipAction(gltf.animations.find((c) => c.name === 'idle')).play();

function tick(dt) {
  if (clock.tick(dt)) {                        // a new stop-motion frame: the boil moves on by itself
    mixer.setTime(clock.t);                    // clips are stepped already; this keeps them in time
  }
  // Move the character, the camera and everything the player controls every frame as usual:
  // only the puppet's poses and the boil step on twos.
  renderer.render(scene, camera);
}
```

- **Render every frame.** Input, movement and the camera stay smooth; the clay steps on twos.
- **Switch clips on a frame boundary, with no crossfade.** A crossfade blends two stepped clips
  into smooth motion, which loses the stop-motion look. Stop the old action and play the new one
  inside `if (clock.tick(dt))`.
- One-shot clips (`hit`, `die`) aren't marked as loops (`clip.userData.loop` is false): play them with
  `setLoop(THREE.LoopOnce)` and `clampWhenFinished = true`.
- Held items go on the `RightHand` and `LeftHand` nodes (`gltf.scene.getObjectByName('RightHand')`),
  hats on `HeadTop`. The model is scaled by its root node, so add items to those nodes in the
  model's own units, or undo the root's scale on a holder group.
- For tests and play-tests: `clock.set(seconds)` jumps straight to a time.

## The set and the lens

For a hero shot, a title screen or a page, use the whole miniature look:

```js
import { clayLens } from './vendor/claygen/kit/lens.js';
const lens = clayLens(renderer, scene, camera, { focus: 0.5, band: 0.3, blur: 2 });
lens.render(clock.frame);                      // instead of renderer.render
```

`claySet` options: `backdrop`, `size` (the floor's width), `light` (`studio`, `morning`, `golden`,
`overcast`, `night`), `floor` (a round mat's colour), `shadowSize`. In a game world you'll often
hide the backdrop (`set.backdrop.visible = false`) and keep the lights.

For gameplay, a strong tilt-shift blur can hide what the player needs to see: keep `blur` low
(1 to 1.5) or 0, and keep the vignette and grain, which cost little and still say "photographed".
`createStage` in stage.js puts the set, the lens and a model together in one call, as the preview
sheet does.

## Phones

- Cap the pixels: `renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))`.
- Keep characters under about 30,000 triangles (`make --detail 0.5` roughly quarters a model's
  triangles) and a scene under about 300,000.
- One shadow-casting light with a 1024 shadow map (`set.key.shadow.mapSize.set(1024, 1024)`).
- The fingerprints are the clay shader's costliest part: `applyClay(root, { prints: 0 })` on phones.
- Shadows only need working out again when a new pose is shot: set
  `renderer.shadowMap.autoUpdate = false` and `renderer.shadowMap.needsUpdate = true` inside the
  `clock.tick` branch, unless things move between frames.
