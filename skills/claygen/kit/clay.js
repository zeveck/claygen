// clay.js: the clay look at run time, for any page or game. Part of claygen's kit.
//
//   clay(colour, opts)   matte, waxy plasticine with finger marks, prints and the stop-motion "boil"
//   bead(colour)         glossy eyes and buttons
//   clear(colour, kind)  glass or water: clear, slightly shiny, faintly tinted (a tank, a pane, a puddle)
//   boil(frame)          shift every clay surface a little: call on each new stop-motion frame
//   clayShadow(mesh)     a mesh made in code casts a shadow that boils with it
//   boundsNow(root)      a model's bounds as it's posed now (bending limbs included)
//   applyClay(root)      turn a loaded GLB (claygen's, or any other) into clay; a model with no moves doesn't boil
//   claySet(scene, opts) a sweep backdrop, a miniature-set light rig and soft contact shadows
//   StopClock            time that moves on twos (12 poses a second)
//   flicker(frame, opts) a slow, slight, stepped change for lights and glows (a fire, a candle)
//   seekClip(mixer, a, t) show a clip t seconds after it started; one-shots hold their last pose
//   frame(camera, ...)   fit a region to any screen shape
//
// Adapted from claymation's claykit.js (sections 4 to 7), ported to three.js r186:
//   claymation, Copyright (c) 2026 Narinthon Yangngam, MIT License, github.com/fournarin/claymation
//   The full licence is in LICENSE-claymation.txt beside this file.

import * as THREE from 'three';

const GLSL_NOISE = /* glsl */`
float clayHash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float clayNoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(clayHash(i + vec3(0,0,0)), clayHash(i + vec3(1,0,0)), f.x), mix(clayHash(i + vec3(0,1,0)), clayHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(clayHash(i + vec3(0,0,1)), clayHash(i + vec3(1,0,1)), f.x), mix(clayHash(i + vec3(0,1,1)), clayHash(i + vec3(1,1,1)), f.x), f.y), f.z) * 2.0 - 1.0;
}
float clayFbm(vec3 p){ return clayNoise(p) * 0.55 + clayNoise(p * 2.03 + 7.1) * 0.28 + clayNoise(p * 4.11 + 3.7) * 0.17; }
`;

const GLSL_DETAIL = /* glsl */`
// Fingerprints: a few loops of fine ridges, stretched and warped like a real print, fading out at their edge.
float clayPrints(vec3 p){
  // Ridges finer than about two pixels would shimmer into moire, so they fade out with distance instead. Where
  // they have faded out completely, or a piece has no prints, skip the search below: it is the costliest part.
  float perPixel = length(fwidth(p)) * 1.8 * 120.0 / 6.2831;
  if (uClayPrints <= 0.0 || perPixel >= 0.16) return 0.0;
  vec3 c = floor(p); vec3 f = fract(p); float best = 9.0; vec3 bestCell = vec3(0.0); vec3 bestD = vec3(0.0);
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 o = vec3(clayHash(c + g), clayHash(c + g + 31.7), clayHash(c + g + 57.3));
    vec3 d = g + o - f; float l = length(d);
    if (l < best) { best = l; bestCell = c + g; bestD = d; }
  }
  float present = step(0.5, clayHash(bestCell + 11.3));
  float a = clayHash(bestCell + 5.1) * 6.2831;
  vec3 ax = vec3(cos(a), sin(a) * 0.6, sin(a));
  vec3 q = bestD + ax * dot(bestD, ax) * 0.8;                 // stretch one way: loops, not targets
  float whorl = length(q) + 0.05 * clayNoise(p * 5.0) + 0.02 * clayNoise(p * 13.0);
  float ridge = (0.5 + 0.5 * sin(whorl * 120.0)) * (1.0 - smoothstep(0.07, 0.16, perPixel));
  float breakup = smoothstep(-0.25, 0.45, clayNoise(p * 7.0 + 2.0));
  return ridge * breakup * present * (1.0 - smoothstep(0.22, 0.48, best));
}
float clayHeight(vec3 p){
  float smudge = clayFbm(p * uClayScale * vec3(1.0, 2.6, 1.0)) * 1.0;      // strokes run roughly along y, like fingers do
  // Thumb presses: broad shallow cups with a soft rim, the flat spots a finger leaves when it smooths clay.
  float press = smoothstep(0.15, 0.75, clayNoise(p * uClayScale * 0.9 + 17.0)) * -0.55;
  // Nicks: small irregular dents (a ragged mask, so they never read as round droplets).
  float pits = smoothstep(0.5, 0.9, clayNoise(p * uClayScale * 6.0) + 0.35 * clayNoise(p * uClayScale * 19.0)) * -0.16;
  float prints = clayPrints(p * uClayScale * 0.9) * uClayPrints * 0.9;
  return (smudge + press + pits + prints) * uClayDetail;
}
vec3 clayBump(vec3 surfPos, vec3 surfNorm, float h){
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
  vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * surfNorm - grad);
}
`;

// Every clay material, held weakly: a material a game drops is forgotten, so boil() never slows down.
const allClay = new Set();

// color: any three color. Options:
//   detail   depth of the finger marks (0 for a perfectly smooth piece, 1 is normal, 2 is rough hand-rolled)
//   prints   how many fingerprints show (0..1)
//   scale    marks per world unit; raise it for big pieces seen from far away
//   boil     how far the surface crawls between stop-motion frames, in the mesh's own units (so it grows with
//            the mesh's scale), 0 to switch it off. Puppets boil; the set doesn't: 0 for scenery
//   shine    0 is chalky new clay, 1 is clay handled warm and smooth
//   tint     how uneven the colour is (0..1)
export function clay(color, { detail = 1, prints = 0.6, scale = 4, boil = 0.004, shine = 0.35, tint = 0.5, wax = 1, side = THREE.FrontSide, vertexColors = false } = {}) {
  const base = new THREE.Color(color);
  const sheen = base.clone().lerp(new THREE.Color(0xffffff), 0.55);
  const m = new THREE.MeshPhysicalMaterial({
    color: base, roughness: 0.78 - shine * 0.3, metalness: 0,
    sheen: 0.35 + shine * 0.4, sheenRoughness: 0.55, sheenColor: sheen,
    clearcoat: shine * 0.12, clearcoatRoughness: 0.6, side, vertexColors,
  });
  const u = {
    uClayDetail: { value: 0.007 * detail }, uClayPrints: { value: prints }, uClayScale: { value: scale },
    uClayBoil: { value: boil }, uClaySeed: { value: 0 }, uClayTint: { value: tint }, uClayWax: { value: wax },
  };
  m.userData.clay = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uClayBoil; uniform float uClaySeed; varying vec3 vClayPos;
${GLSL_NOISE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vClayPos = position;
transformed += normal * uClayBoil * clayNoise(position * 9.0 + vec3(uClaySeed * 3.17, uClaySeed * 1.91, uClaySeed * 2.53));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uClayDetail; uniform float uClayPrints; uniform float uClayScale; uniform float uClayTint; uniform float uClayWax; varying vec3 vClayPos;
${GLSL_NOISE}
${GLSL_DETAIL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= 1.0 + uClayTint * (0.10 * clayFbm(vClayPos * uClayScale * 0.6 + 4.0) - 0.03 * smoothstep(0.3, 0.9, clayNoise(vClayPos * uClayScale * 3.0)));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + 0.14 * clayFbm(vClayPos * uClayScale * 0.7 + 1.3), 0.08, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = clayBump(-vViewPosition, normal, clayHeight(vClayPos));`)
      .replace('#include <opaque_fragment>', `
{ // Wax: light soaks a little way into clay, so its shade is a deeper, richer colour rather than grey,
  // and its edges glow faintly with that colour.
  float lum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
  float shade = 1.0 - smoothstep(0.02, 0.55, lum);
  outgoingLight = max(mix(vec3(lum), outgoingLight, 1.0 + 0.3 * uClayWax * shade), 0.0);
  float nv = saturate(dot(normal, normalize(vViewPosition)));
  outgoingLight += uClayWax * 0.10 * diffuseColor.rgb * diffuseColor.rgb * pow(1.0 - nv, 2.0) * (0.4 + lum);
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'clay2' + (vertexColors ? 'v' : '');
  // The shadow moves with the boil: a depth material that pushes the surface the same way, sharing the same
  // boil and seed (claygen#5). applyClay puts it on boiling meshes as mesh.customDepthMaterial; for a mesh
  // made in code, use clayShadow(mesh).
  const depth = new THREE.MeshDepthMaterial();   // as three's own shadow depth material
  depth.userData.clayDepth = true;
  depth.onBeforeCompile = (s) => {
    s.uniforms.uClayBoil = u.uClayBoil; s.uniforms.uClaySeed = u.uClaySeed;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uClayBoil; uniform float uClaySeed;
${GLSL_NOISE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed += normal * uClayBoil * clayNoise(position * 9.0 + vec3(uClaySeed * 3.17, uClaySeed * 1.91, uClaySeed * 2.53));`);
  };
  depth.customProgramCacheKey = () => 'clayDepth';
  m.userData.clayDepth = depth;
  allClay.add(new WeakRef(m));
  return m;
}

// The bounds of a model as it's posed now. three works out a bending (skinned) mesh's bounds once and keeps
// them, so a bent arm or a curled tail would be measured as at rest: forget them first.
export function boundsNow(root, box = new THREE.Box3()) {
  root.traverse((o) => { if (o.isSkinnedMesh) { o.boundingBox = null; o.boundingSphere = null; } });
  root.updateWorldMatrix(true, true);
  return box.setFromObject(root);
}

// Give a mesh made in code with clay() a shadow that boils with it (nothing to do when it doesn't boil).
export function clayShadow(mesh) {
  const m = [].concat(mesh.material).find((x) => x?.userData?.clayDepth);
  if (m && m.userData.clay.uClayBoil.value > 0) mesh.customDepthMaterial = m.userData.clayDepth;
  else if (mesh.customDepthMaterial?.userData?.clayDepth) mesh.customDepthMaterial = undefined;   // never one set by someone else
  return mesh;
}

// The boil: every clay surface shifts very slightly on each new stop-motion frame, as if re-touched by hand.
export function boil(frame) {
  for (const ref of allClay) { const m = ref.deref(); if (m) m.userData.clay.uClaySeed.value = frame % 997; else allClay.delete(ref); }
}

// Glossy beads: eyes, buttons, berries, gems. The shine is what makes a clay face come alive.
export function bead(color = 0x141210, { gloss = 1 } = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.18 - 0.12 * gloss, clearcoat: 1, clearcoatRoughness: 0.08, metalness: 0 });
}

// An eye: a white ball with a dark pupil bead pressed into its front, looking along +z of the returned group.
export function eye(radius = 0.08, { white = 0xf7f2e8, pupil = 0x15110e, pupilSize = 0.55 } = {}) {
  const g = new THREE.Group();
  const w = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), clay(white, { detail: 0.4, prints: 0, boil: 0.001, shine: 0.8 }));
  const p = new THREE.Mesh(new THREE.SphereGeometry(radius * pupilSize, 24, 16), bead(pupil));
  p.position.z = radius * (1 - pupilSize * 0.55);
  w.castShadow = p.castShadow = true;
  clayShadow(w);
  g.add(w, p);
  g.userData.pupil = p;
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// 5. The set: a sweep backdrop and a light rig scaled for a tabletop miniature.

export const LIGHTS = {
  // name: [key colour, key intensity, key direction, fill sky, fill ground, fill intensity, rim colour, rim intensity, exposure]
  studio: [0xfff1e2, 2.6, [-2.2, 4.2, 3.0], 0xfff6ec, 0xd9b89c, 1.25, 0xdfeaff, 1.1, 1.0],
  morning: [0xffe2bc, 2.8, [-4.0, 2.6, 2.4], 0xe9f0ff, 0xd8b894, 1.1, 0xfff0d4, 0.9, 1.0],
  golden: [0xffb46e, 3.0, [4.2, 1.8, 1.6], 0xb9c8ff, 0xc98c60, 0.9, 0xffd29a, 1.4, 1.0],
  overcast: [0xf2f2f0, 1.4, [-1.0, 5.0, 1.5], 0xf4f4f2, 0xc9c2b8, 1.8, 0xffffff, 0.4, 1.05],
  night: [0xa8c4ff, 1.1, [3.0, 4.0, -1.5], 0x3a4a78, 0x2a2230, 0.7, 0x9fb8ff, 1.6, 1.1],
  // Interiors, for scenes: a lamp-and-fire evening, a bright morning by a window, a grey rainy afternoon.
  'cozy-night': [0xffb46e, 1.5, [4.2, 1.8, 1.6], 0xb9c8ff, 0xc98c60, 0.75, 0xffd29a, 1.4, 1.0],
  'morning-kitchen': [0xfff0d8, 2.6, [-3.6, 2.8, 2.2], 0xeef4ff, 0xe8d2b4, 1.25, 0xfff4e4, 0.7, 1.05],
  'rainy-day': [0xdfe6ee, 1.3, [-1.5, 4.5, 2.0], 0xe4ebf2, 0xb8b4ac, 1.6, 0xcfd8e4, 0.5, 1.08],
};

// Builds the backdrop and lights into scene. size is the width of the usable floor (world units).
// Returns { key, fill, rim, backdrop, setLight(name) }.
export function claySet(scene, setOpts = {}) {
  const { backdrop = 0xead2bd, floor = null, size = 6, light = 'studio', sweep = true, back = null, shadowSize = null } = setOpts;
  const root = new THREE.Group(); root.name = 'claySet'; scene.add(root);
  const W = size * 2.4, D = size * 1.4, R = size * 0.5, Hh = size * 1.6;
  const geom = sweep ? sweepGeometry(W, D, R, Hh, 48, back ?? size * 0.45) : new THREE.PlaneGeometry(W, D * 2, 1, 1).rotateX(-Math.PI / 2);
  // A pool of light on the backdrop behind the subject, falling off to the edges, as a studio lamp throws on
  // a paper sweep. It keeps the eye on the set and stops the background reading as flat colour.
  const pool = Math.max(0, Math.min(1, light === 'night' || light === 'cozy-night' ? 0.6 : 1)) * (setOpts.pool ?? 1);
  const pos = geom.attributes.position, col = new Float32Array(pos.count * 3), b0 = back ?? size * 0.45;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = Math.hypot(x / (size * 1.05), (y - size * 0.22) / (size * 0.85), (z + b0 * 0.6) / (size * 1.25));
    const a = 1.06 - 0.36 * pool * Math.min(1, Math.max(0, (d - 0.3) / 1.0)) ** 1.4;
    col[i * 3] = a; col[i * 3 + 1] = a; col[i * 3 + 2] = a * (1 + 0.03 * pool * (1 - a));
  }
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = clay(backdrop, { detail: 0.5, prints: 0.15, scale: 1.2, boil: 0, shine: 0.1, tint: 0.35, wax: 0.3, vertexColors: true });
  const wall = new THREE.Mesh(geom, mat); wall.receiveShadow = true; root.add(wall);
  if (floor != null) {
    // The mat lies a hair above the sweep. It must not boil (the jitter would push it under the sweep) and it
    // is drawn with a polygon offset, because a 16-bit depth buffer cannot separate two surfaces this close.
    const fmat = clay(floor, { detail: 0.8, scale: 2.2, shine: 0.15, boil: 0 });
    Object.assign(fmat, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const fm = new THREE.Mesh(new THREE.CircleGeometry(size * 0.62, 96).rotateX(-Math.PI / 2), fmat);
    fm.position.y = 0.004; fm.receiveShadow = true; root.add(fm);
  }
  const key = new THREE.DirectionalLight(0xffffff, 1);
  key.castShadow = true;
  const ss = shadowSize ?? size * 0.7;
  Object.assign(key.shadow.camera, { left: -ss, right: ss, top: ss, bottom: -ss, near: 0.1, far: size * 6 });
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  const fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  const rim = new THREE.DirectionalLight(0xffffff, 1);
  root.add(key, key.target, fill, rim);
  const out = { root, key, fill, rim, backdrop: wall, exposure: 1 };
  out.setLight = (name) => {
    const [kc, ki, kd, fs, fg, fi, rc, ri, ex] = LIGHTS[name] || name;
    key.color.set(kc); key.intensity = ki; key.position.set(kd[0], kd[1], kd[2]).multiplyScalar(size / 4);
    fill.color.set(fs); fill.groundColor.set(fg); fill.intensity = fi;
    rim.color.set(rc); rim.intensity = ri; rim.position.set(-kd[0] * 0.6, kd[1] * 0.8, -Math.abs(kd[2]) - 2).multiplyScalar(size / 4);
    out.exposure = ex;
  };
  out.setLight(light);
  return out;
}

// A cyclorama: a flat floor that runs back past the subject (to z = -back) and curves up into a wall, like a
// paper sweep in a photo studio.
function sweepGeometry(width, depth, radius, height, segs, back) {
  const prof = [];
  prof.push([depth, 0]);
  prof.push([-back, 0]);
  for (let i = 1; i <= segs; i++) { const a = (i / segs) * Math.PI / 2; prof.push([-back - Math.sin(a) * radius, radius - Math.cos(a) * radius]); }
  prof.push([-back - radius, height]);
  const cols = 32, pos = [], nrm = [], idx = [];
  for (let r = 0; r < prof.length; r++) for (let c = 0; c <= cols; c++) {
    const [z, y] = prof[r];
    pos.push(-width / 2 + (c / cols) * width, y, z);
    nrm.push(0, 1, 0);
  }
  for (let r = 0; r < prof.length - 1; r++) for (let c = 0; c < cols; c++) {
    const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
    idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Stop-motion time and moves.

// A clock that only advances in whole frames: fps 12 is "on twos" (the classic look), 24 is "on ones" (smooth),
// 8 is rough and handmade. Read clock.t for the animation time and clock.frame for the boil.
export class StopClock {
  constructor({ fps = 12 } = {}) { this.fps = fps; this.t = 0; this.frame = 0; this.real = 0; }
  // Advance by real seconds dt; returns true when a new stop-motion frame was shot.
  tick(dt) {
    this.real += dt;
    const f = Math.floor(this.real * this.fps);
    if (f === this.frame) return false;
    this.frame = f; this.t = f / this.fps;
    boil(f);
    return true;
  }
  set(seconds) { this.real = seconds; this.frame = -1; return this.tick(0); }
}

// Show a clip action t seconds after it started: seek with the time since the clip started, on each new
// stop-motion frame. A loop cycles; a one-shot (LoopOnce) holds its last pose from its end on. three.js pauses
// a finished one-shot, and mixer.setTime then shows its first pose for good, so un-pause it and seek no
// further than its end.
export function seekClip(mixer, action, t) {
  if (action.loop === THREE.LoopOnce) { action.paused = false; action.enabled = true; t = Math.min(t, action.getClip().duration); }
  mixer.setTime(t);
}

// A light that flickers the way a set's practical lights should: it changes on every `every`th
// stop-motion frame, drifting smoothly within about ±amount, so a fire looks alive without pumping the
// whole room. A light reaches everything, so a light change shows everywhere at once (#12). Returns a
// multiplier near 1: light.intensity = base * flicker(clock.frame, { seed: 2 }).
// Give `loop` (the loop's length in frames) and it repeats exactly over the loop, with no jump at its seam.
export function flicker(frame, { every = 2, amount = 0.1, seed = 0, loop = null } = {}) {
  if (loop) {
    const steps = Math.max(1, Math.round(loop / every)), u = (2 * Math.PI * Math.floor((((frame % loop) + loop) % loop) / every)) / steps;
    return 1 + amount * (0.65 * Math.sin(u + seed) + 0.35 * Math.sin(2 * u + seed * 1.7));   // whole cycles over the loop
  }
  const s = Math.floor(frame / every) + seed * 37.1;
  // Slow waves: each step moves it only a few hundredths of its range, so it drifts, never jumps.
  const wave = 0.5 * Math.sin(s * 0.15 + seed) + 0.3 * Math.sin(s * 0.37 + seed * 1.7) + 0.2 * Math.sin(s * 0.71 + seed * 2.9);
  return 1 + amount * wave;
}

// Put one clay material's surface into a scene's scale. `f` is the mesh's world scale divided by the
// scene's clay unit (the world scale at which the surface looks as it does on the preview sheet; about
// the tallest puppet's height). Marks come `f` times as close in the mesh's units, so they're the same
// real size on every model; the boil goes 1/f as far, so it's the same real distance; and the marks'
// depth goes with the unit, so their slope (what the light shows) is the same as on the sheet.
// Code-built clay in world units (a room, a rug) is f = 1 / unit. Returns the material.
export function clayUnit(material, f, unit) {
  const u = material.userData.clay;
  if (!u) return material;
  u.uClayScale.value *= f; u.uClayBoil.value /= f; u.uClayDetail.value *= unit;
  return material;
}

// Squash and stretch that keeps the volume: s < 1 squashes (wider), s > 1 stretches (thinner). Scale about the
// object's base, so put the object's origin at its feet.
export function squash(obj, s) { const w = 1 / Math.sqrt(s); obj.scale.set(w, s, w); }

// Easing for poses. Stop-motion animators favour strong ease-in and ease-out with a small overshoot.
export const ease = {
  inOut: (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
  out: (t) => 1 - (1 - t) * (1 - t),
  back: (t) => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

// A hop: height and squash at time t within a hop of length dur. Anticipation squash, stretch in the air,
// squash on landing, settle. Returns { y, s }.
export function hop(t, dur = 0.8, height = 0.5) {
  const p = ((t % dur) + dur) % dur / dur;
  if (p < 0.18) return { y: 0, s: 1 - 0.22 * Math.sin((p / 0.18) * Math.PI / 2) };
  if (p < 0.72) { const q = (p - 0.18) / 0.54; return { y: height * 4 * q * (1 - q), s: 1 + 0.16 * Math.sin(q * Math.PI) * (q < 0.5 ? 1 : 0.6) }; }
  const q = (p - 0.72) / 0.28;
  return { y: 0, s: 1 - 0.25 * Math.sin(q * Math.PI) * (1 - q * 0.5) };
}

// Frame the camera for any screen shape. Looks at target from direction dir (need not be unit length) and backs
// off until a width x height window around the target fits the view, wide or tall. Call it again on resize.
// For tall screens (phones, reels) give tallDir, usually more top-down, so a wide set fills the height.
//   kit.frame(camera, aspect, { target: [0, 0.3, 0], dir: [0, 0.45, 1], width: 6, height: 3.2 })
export function frame(camera, aspect, { target = [0, 0, 0], dir = [0, 0.5, 1], tallDir = null, width = 4, height = 3, fov = 30, tallFov = 40 } = {}) {
  const tall = aspect < 1;
  if (tall && tallDir) dir = tallDir;
  camera.fov = tall ? tallFov : fov;
  camera.aspect = aspect;
  const v = Math.tan((camera.fov * Math.PI) / 360);
  const dist = Math.max(height / 2 / v, width / 2 / (v * aspect));
  const d = new THREE.Vector3(...dir).normalize();
  camera.position.set(target[0] + d.x * dist, target[1] + d.y * dist, target[2] + d.z * dist);
  camera.lookAt(target[0], target[1], target[2]);
  camera.updateProjectionMatrix();
  return dist;
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Render setup: a renderer tuned for clay (soft shadows, filmic tone, warm exposure).

export function setupRenderer(renderer, set) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // r186 dropped PCFSoftShadowMap; PCF with the light's shadow radius
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = set ? set.exposure : 1;
}

export { StopClock as Clock };

// Turn a loaded GLB into clay. Call it once per loaded model, then clone() (or SkeletonUtils.clone)
// for more copies: clones share the clay materials.
// claygen's GLBs carry their clay settings in each material's extras
// (GLTFLoader puts them in material.userData.claygen); any other GLB gets the defaults, keeping its
// colour, texture and vertex colours under the clay surface. opts override the clay settings.
// How much a model that's part of the set boils, as a share of a puppet's (see applyClay). 0: not at all.
// Even a quarter made set outlines shimmer against a dark wall (claygen#9).
export const STILL_BOIL = 0;

export function applyClay(root, opts = {}) {
  // { unit }: put each model's clay surface into the scene's scale (see clayUnit), so a 1.3 m tree and a
  // 14 cm gecko have finger marks of the same real size. Call it after the model is scaled and placed.
  // A model with no moves is part of the set. A real set isn't re-touched between frames the way a puppet is,
  // so it doesn't boil. { still: true } says so for any model (one made before claygen counted clips, or a
  // puppet used as set dressing); { still: false } boils it fully; { boil } sets the amount.
  // Each mesh goes by the claygen model it belongs to, so one call can cover a whole scene of them.
  const { still: stillOpt, unit = null, ...matOpts } = opts;
  if (unit) root.updateWorldMatrix(true, true);
  const ws = new THREE.Vector3();
  const stillOf = (o) => {
    if (stillOpt != null) return stillOpt;
    for (let p = o; p; p = p.parent) { const c = p.userData?.claygen; if (c && c.clips != null) return c.clips === 0; }
    return false;
  };
  const made = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const still = stillOf(o);
    const f = unit ? (o.getWorldScale(ws), (ws.x + ws.y + ws.z) / 3 / unit) : 1;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((m) => {
      // The kit's own clay (claySet's backdrop and mat, clay() pieces made in code) is left as it is.
      if (m.userData?.clay && !m.userData?.claygen) return m;
      const key = `${m.uuid}:${still}:${f.toFixed(5)}`;
      if (made.has(key)) return made.get(key);
      // A material clayed before keeps its claygen settings, so applying clay again rebuilds the same thing.
      const cg = m.userData?.claygen || {};
      let n;
      if (cg.kind === 'bead') n = bead(m.color.clone(), { gloss: cg.gloss ?? 1 });
      else if (cg.glass || cg.water) n = clear(m.color.clone(), cg.glass ? 'glass' : 'water');
      else {
        const { kind, colour, glow, glowStrength, ...settings } = cg;
        const boilAmount = (settings.boil ?? 0.004) * (still ? STILL_BOIL : 1);
        n = clay(m.color.clone(), { ...settings, boil: boilAmount, ...matOpts, vertexColors: !!o.geometry.attributes.color, side: m.side });
        if (unit) clayUnit(n, f, unit);
        // A glowing piece (a lamp's gills, embers, a window): claygen's glow, or the GLB's own emissive.
        if (glow != null) { n.emissive.set(glow); n.emissiveIntensity = glowStrength ?? 1; }
        else if (m.emissive && m.emissive.getHex() !== 0) { n.emissive.copy(m.emissive); n.emissiveIntensity = m.emissiveIntensity ?? 1; n.emissiveMap = m.emissiveMap || null; }
        if (m.map) { n.map = m.map; n.needsUpdate = true; }
        // Glass and cut-out leaves stay see-through.
        if (m.transparent || m.alphaTest > 0 || m.alphaMap) {
          Object.assign(n, { transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, alphaMap: m.alphaMap || null, depthWrite: m.depthWrite });
          n.needsUpdate = true;
        }
      }
      n.name = m.name; n.userData.claygen = cg; made.set(key, n); return n;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
    // Glass and water: drawn after the clay (water first, then the glass in front of it), casting no shadow.
    const see = out.map((m) => m.userData?.clear).find(Boolean);
    if (see) { o.castShadow = false; o.renderOrder = see === 'glass' ? 2 : 1; }
    clayShadow(o);
  });
  return root;
}

// Glass or water, as on a real set: clear glass or resin, slightly shiny, with a faint tint of its colour.
// Not clay: no finger marks and no boil, and it never hides what's inside it.
export function clear(color, kind = 'glass') {
  const glass = kind === 'glass';
  const m = new THREE.MeshPhysicalMaterial({
    color, metalness: 0, roughness: glass ? 0.05 : 0.15, clearcoat: glass ? 1 : 0.3, clearcoatRoughness: 0.05,
    transparent: true, opacity: glass ? 0.18 : 0.35, depthWrite: false, side: THREE.DoubleSide,
  });
  m.userData.clear = kind;
  return m;
}
