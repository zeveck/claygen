// lens.js: the camera after the light. A macro lens on a tabletop set: a band of sharp focus with the
// foreground and background going soft (tilt-shift), a little vignette and fine film grain.
// Part of claygen's kit. Adapted from claymation's claypost.js:
//   claymation, Copyright (c) 2026 Narinthon Yangngam, MIT License, github.com/fournarin/claymation
//   The full licence is in LICENSE-claymation.txt beside this file.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const TILT = {
  uniforms: {
    tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uRes: { value: new THREE.Vector2(1, 1) },
    uFocus: { value: 0.5 }, uBand: { value: 0.18 }, uBlur: { value: 2.5 },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform vec2 uDir; uniform vec2 uRes; uniform float uFocus; uniform float uBand; uniform float uBlur;
    varying vec2 vUv;
    void main(){
      float d = max(abs(vUv.y - uFocus) - uBand, 0.0);
      float r = clamp(d * 4.0, 0.0, 1.0) * uBlur;
      vec2 stp = uDir / uRes * r * (uRes.y / 720.0) * 0.75;
      vec4 sum = texture2D(tDiffuse, vUv) * 0.1964825501511404;
      sum += texture2D(tDiffuse, vUv + stp * 1.411764705882353) * 0.2969069646728344;
      sum += texture2D(tDiffuse, vUv - stp * 1.411764705882353) * 0.2969069646728344;
      sum += texture2D(tDiffuse, vUv + stp * 3.2941176470588234) * 0.09447039785044732;
      sum += texture2D(tDiffuse, vUv - stp * 3.2941176470588234) * 0.09447039785044732;
      sum += texture2D(tDiffuse, vUv + stp * 5.176470588235294) * 0.010381362401148057;
      sum += texture2D(tDiffuse, vUv - stp * 5.176470588235294) * 0.010381362401148057;
      gl_FragColor = sum;
    }`,
};

const FINISH = {
  uniforms: { tDiffuse: { value: null }, uVignette: { value: 0.28 }, uGrain: { value: 0.035 }, uSeed: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: TILT.vertexShader,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uGrain; uniform float uSeed; uniform vec2 uRes;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
      c.rgb *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q));
      c.rgb += (h(floor(vUv * uRes)) - 0.5) * uGrain;
      gl_FragColor = c;
    }`,
};

// Returns { composer, render(frame), set(opts) }. focus: screen height of the sharp band (0 bottom, 1 top).
// blur: 0 switches the lens off; 2.5 is a believable macro lens; 5 is a strong toy-model look.
export function clayLens(renderer, scene, camera, { focus = 0.45, band = 0.16, blur = 2.5, vignette = 0.28, grain = 0.03 } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  let pr = renderer.getPixelRatio();
  const gl2 = renderer.capabilities.isWebGL2;
  const half = gl2 || (renderer.extensions.has('OES_texture_half_float') && renderer.extensions.has('OES_texture_half_float_linear'));
  const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: gl2 ? 4 : 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const h = new ShaderPass(TILT), v = new ShaderPass(TILT), f = new ShaderPass(FINISH);
  v.uniforms.uDir.value.set(0, 1);
  composer.addPass(h); composer.addPass(v); composer.addPass(new OutputPass()); composer.addPass(f);
  const set = (o = {}) => {
    // At blur 0 the blur passes would change nothing: skip them, keeping the vignette and grain.
    if (o.blur != null) h.enabled = v.enabled = o.blur > 0;
    for (const p of [h, v]) {
      p.uniforms.uRes.value.set(size.x * pr, size.y * pr);
      if (o.focus != null) p.uniforms.uFocus.value = o.focus;
      if (o.band != null) p.uniforms.uBand.value = o.band;
      if (o.blur != null) p.uniforms.uBlur.value = o.blur;
    }
    f.uniforms.uRes.value.set(size.x * pr, size.y * pr);
    if (o.vignette != null) f.uniforms.uVignette.value = o.vignette;
    if (o.grain != null) f.uniforms.uGrain.value = o.grain;
  };
  set({ focus, band, blur, vignette, grain });
  // Call after renderer.setSize / setPixelRatio.
  const setSize = () => {
    renderer.getSize(size); pr = renderer.getPixelRatio();
    composer.setPixelRatio(pr); composer.setSize(size.x, size.y); set({});
  };
  setSize(); // the composer takes its size from rt in device pixels; reset it to CSS pixels x pixel ratio
  // track(target): keep the sharp band on an object (the middle of its bounds) or a world point as the camera
  // moves; track(null) stops. Each render then sets the focus from where it is on screen.
  let tracked = null;
  const p = new THREE.Vector3();
  const track = (target) => {
    if (!target) { tracked = null; return; }
    if (target.isObject3D) {
      target.updateWorldMatrix(true, true);
      const c = new THREE.Box3().setFromObject(target).getCenter(new THREE.Vector3());
      tracked = { object: target, local: target.worldToLocal(c) };
    } else tracked = { point: target.isVector3 ? target : new THREE.Vector3(...target) };
  };
  const follow = () => {
    if (!tracked) return;
    if (tracked.object) p.copy(tracked.local).applyMatrix4(tracked.object.matrixWorld); else p.copy(tracked.point);
    camera.updateMatrixWorld(); p.project(camera);
    set({ focus: Math.min(0.9, Math.max(0.1, (p.y + 1) / 2)) });
  };
  return { composer, set, setSize, track, render(frame = 0) { follow(); f.uniforms.uSeed.value = (frame % 101) * 0.731; composer.render(); } };
}
