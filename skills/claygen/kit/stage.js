// stage.js: put a clay model on the miniature set and shoot it. Part of claygen's kit.
//
//   const stage = createStage({ renderer, width, height, light: 'studio', backdrop: 0xeedcc0 });
//   stage.add(gltf.scene, { height: info.height });   // shown 1 unit tall, standing on the set
//   stage.frame({ target: [0, 0.5, 0], dir: [0, 0.2, 1], width: 1.4, height: 1.2 });
//   stage.shoot(frame);                                // boil, shadows, lens, render
//
// The set is sized to a 1-unit subject, so a model is scaled to 1 unit tall on the stage whatever its
// real height: the light, shadows and lens then look the same for a 10 cm snail and a 2 m giant.

import * as THREE from 'three';
import { claySet, setupRenderer, boil, frame as fit, applyClay } from './clay.js';
import { clayLens } from './lens.js';

export function createStage({ renderer, width, height, light = 'studio', backdrop = 0xeedcc0, size = 3, shadowSize = null, lens = {} } = {}) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, width / height, 0.25, 80);
  const set = claySet(scene, { backdrop, size, light, shadowSize: shadowSize ?? size * 0.47 });
  setupRenderer(renderer, set);
  renderer.shadowMap.autoUpdate = false;
  const lensFx = lens === false ? null : clayLens(renderer, scene, camera, { focus: 0.55, band: 0.4, blur: 1.6, ...lens });
  const holder = new THREE.Group(); scene.add(holder);
  return {
    scene, camera, set, lens: lensFx, holder,
    // Add a model, scaled to `units` tall on the stage (its real height is `height`, in its own units).
    add(root, { height: h = 1, units = 1, clayify = true } = {}) {
      if (clayify) applyClay(root);
      const g = new THREE.Group(); g.add(root); g.scale.setScalar(units / h); holder.add(g); return g;
    },
    frame(opts) { fit(camera, width / height, opts); },
    shoot(frameNo = 0) {
      boil(frameNo);
      renderer.shadowMap.needsUpdate = true;
      if (lensFx) lensFx.render(frameNo); else renderer.render(scene, camera);
    },
  };
}
