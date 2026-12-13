// scene.js: a whole clay scene from a scene file, for a page or a game. Part of claygen's kit.
//
//   const world = await buildScene({ mod, load })  the models placed, sized and clayed, the room, the lights
//   world.frameShot(camera, aspect)               the framed shot (heroes framed, the set cropping at the edges)
//   world.seek(t)                                  the scene at a time: poses, boil, tick, lights, all on twos
//   world.warnings(aspect)                         floating models, models out of the shot, too many triangles
//   startScenePage({ mod, files })                 the interactive page that `claygen scene` writes
//
// The scene file is described in claygen's references/scenes.md.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { applyClay, clay, clayUnit, clayShadow, claySet, setupRenderer, seekClip, boil, frame as fit, flicker, boundsNow } from './clay.js';
import { clayLens } from './lens.js';
import { checkScene, placementOrder, loopFrames, loopSeams, seeded, orbitLimits, regionStats, refOf, hostOf, lightenAdvice } from './scene-plan.js';

const FPS = 12;

// What a loaded GLB says about itself: claygen's own record, or its bounding box for any other GLB.
export function modelInfo(gltf) {
  const cg = gltf.scene.userData?.claygen;
  const box = new THREE.Box3().setFromObject(gltf.scene);
  return {
    height: cg?.height || box.max.y - box.min.y || 1,
    // Clips from other tools don't say whether they loop: take them as loops, as most are (idle, walk).
    clips: gltf.animations.map((c) => ({ name: c.name, frames: c.userData?.frames ?? Math.round(c.duration * FPS), loop: cg ? !!c.userData?.loop : true })),
    floats: !!cg?.floats, claygen: !!cg,
    volumes: cg?.volumes || null,
    anchors: (() => { const n = []; gltf.scene.traverse((o) => { if (o.name) n.push(o.name); }); return n; })(),
  };
}

const below = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };
const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
const clayMats = (root) => { const out = new Set(); root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.userData?.clay) out.add(m); }); return out; };

// What share of `inner`'s surface lies inside `outer`'s shape, deeper than a hair: up to 300 sample points
// on inner's meshes, each tested with a ray (a point inside first meets the back of outer's surface).
function insideShare(inner, outer, innerBox) {
  const pts = [], v = new THREE.Vector3();
  inner.traverse((o) => { if (o.isMesh && shown(o)) { const pos = o.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 120)); for (let k = 0; k < pos.count; k += step) pts.push(v.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld).clone()); } });
  if (!pts.length) return 0;
  const sample = pts.length > 300 ? pts.filter((_, k) => k % Math.ceil(pts.length / 300) === 0) : pts;
  const sides = [];
  outer.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) { sides.push([m, m.side]); m.side = THREE.DoubleSide; } });
  const hair = 0.01 * (innerBox.max.y - innerBox.min.y), dir = new THREE.Vector3(1, 0.123, 0.071).normalize(), ray = new THREE.Raycaster();
  let inside = 0;
  for (const p of sample) {
    ray.set(p, dir);
    const hit = ray.intersectObject(outer, true).find((h) => h.object.isMesh && h.face);
    if (hit && hit.distance > hair && hit.face.normal.clone().transformDirection(hit.object.matrixWorld).dot(dir) > 0) inside++;
  }
  for (const [m, side] of sides) m.side = side;
  return inside / sample.length;
}

// A room shell in clay, built in code: floorboards, a back wall and two side walls with panelling and a
// dado rail, a rug and a window. Sizes in meters; the back wall's face is at z = back. By default it's big
// enough that no view the orbit allows sees past its walls (span: the framed shot's width). Nothing in it
// boils.
function buildRoom(R, { back, sceneClay, random, span = 1 }) {
  const g = new THREE.Group(); g.name = 'room';
  const W = R.width ?? Math.max(6, span * 7), H = R.height ?? 2.6, front = back + (R.depth ?? Math.max(4, span * 5));
  const box = (w, h, d, colour, x, y, z, o = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), sceneClay(colour, o));
    m.position.set(x, y, z); m.receiveShadow = true; m.castShadow = !!o.cast; g.add(m); return m;
  };
  if (R.floor !== false) {
    const base = new THREE.Color(typeof R.floor === 'number' ? R.floor : 0x8a5a3a), hsl = {};
    base.getHSL(hsl);
    const n = Math.ceil((front - back) / 0.15);
    for (let i = 0; i < n; i++) {
      const c = new THREE.Color().setHSL(hsl.h + (random() - 0.5) * 0.02, hsl.s * (0.9 + random() * 0.2), hsl.l * (0.88 + random() * 0.22));
      box(W, 0.03, 0.146, c, (random() - 0.5) * 0.3, -0.015 - random() * 0.002, back + (i + 0.5) * 0.15, { detail: 0.8, prints: 0.2 });
    }
    box(W + 0.4, 0.01, front - back, 0x2a1c14, 0, -0.035, (back + front) / 2);   // the dark between the boards
  }
  const wall = R.wall ?? 0x5f7a64, mid = (back + front) / 2, D = front - back;
  box(W, H, 0.06, wall, 0, H / 2, back - 0.03, { detail: 0.6, prints: 0.15 });
  for (const s of [-1, 1]) box(0.06, H, D, wall, s * (W / 2 + 0.03), H / 2, mid, { detail: 0.6, prints: 0.15 });
  let face = back;
  if (R.panelling != null) {
    const ph = R.panellingHeight ?? 0.9, pc = R.panelling;
    for (const s of [-1, 1]) box(0.025, ph, D, pc, s * (W / 2 - 0.0125), ph / 2, mid, { detail: 0.6 });
    box(W, ph, 0.025, pc, 0, ph / 2, back + 0.0125, { detail: 0.6 });
    box(W, 0.045, 0.045, new THREE.Color(pc).multiplyScalar(0.92), 0, ph, back + 0.022, { detail: 0.6, cast: true });
    for (let x = -W / 2 + ph * 0.6; x < W / 2; x += ph * 1.3) box(0.03, ph * 0.8, 0.012, new THREE.Color(pc).multiplyScalar(0.9), x, ph * 0.45, back + 0.03, { detail: 0.5 });
    face = back + 0.025;
  }
  if (R.rug != null) {
    const r = typeof R.rug === 'object' ? R.rug : { colour: R.rug };
    const [rw, rd] = r.size ?? [1.8, 1.2], [rx, rz] = r.at ?? [0, back + 1.1];
    const mat = sceneClay(r.colour ?? 0xa8383a, { detail: 1.2, prints: 0.3 });
    Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const rug = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.007, 64), mat);
    rug.scale.set(rw, 1, rd); rug.position.set(rx, 0.0035, rz); rug.receiveShadow = true; g.add(rug);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.006, 8, 64).rotateX(Math.PI / 2), sceneClay(r.trim ?? new THREE.Color(r.colour ?? 0xa8383a).lerp(new THREE.Color(0xf0e0c0), 0.25), { detail: 0.8 }));
    rim.scale.set(rw, 1, rd); rim.position.set(rx, 0.005, rz); rim.receiveShadow = true; g.add(rim);
  }
  if (R.window) {
    const w = typeof R.window === 'object' ? R.window : {};
    const [ww, wh] = w.size ?? [0.9, 0.8], [wx, wy] = w.at ?? [0, H * 0.58], fc = w.frame ?? 0xe8dcc6, t = 0.06;
    const night = (w.view ?? 'night') === 'night';
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), sceneClay(night ? 0x1e2f55 : 0xbcd6ea, { detail: 0.4, prints: 0 }));
    pane.material.emissive.set(night ? 0x2a4478 : 0xd8ecfa); pane.material.emissiveIntensity = night ? 0.5 : 0.8;
    pane.position.set(wx, wy, back + 0.004); g.add(pane);
    box(ww + t * 2, t, t, fc, wx, wy + wh / 2 + t / 2, back + t / 2, { cast: true });
    box(ww + t * 2 + 0.08, t * 0.8, t * 2, fc, wx, wy - wh / 2 - t * 0.4, back + t, { cast: true });   // the sill
    for (const s of [-1, 1]) box(t, wh, t, fc, wx + s * (ww / 2 + t / 2), wy, back + t / 2, { cast: true });
    box(t * 0.5, wh, t * 0.5, fc, wx, wy, back + t / 4);
    box(ww, t * 0.5, t * 0.5, fc, wx, wy, back + t / 4);
  }
  return { group: g, face, width: W, height: H, front, back };
}

// mod: the scene file's module ({ meta, scene, build, tick }). load(model) gives a loaded GLTF for a model
// name. Returns the world: { scene, set, camera, seek, frameShot, warnings, ... }.
export async function buildScene({ mod, load, onProgress = null, phone = false, seconds = null }) {
  const meta = mod.meta || {}, S = mod.scene || {};
  const names = [...new Set((S.models || []).map((m) => m.model))];
  const gltfs = {}, have = {};
  let n = 0;
  // An untouched copy of each model, for its later copies: the first copy gets things placed in or on it.
  const pristine = {};
  for (const name of names) {
    gltfs[name] = await load(name);
    have[name] = modelInfo(gltfs[name]);
    if (onProgress) onProgress(++n, names.length);
  }
  const { errors, specs } = checkScene(mod, have);
  if (errors.length) throw new Error(errors.join(' '));

  const scene = new THREE.Scene();
  const world = new THREE.Group(); world.name = 'models'; scene.add(world);
  const R = S.room || null;
  const back = R ? (R.back ?? -1) : (S.set?.back != null ? -S.set.back : -1);
  const roomFace = R ? back + (R.panelling != null ? 0.025 : 0) : back;
  const placed = new Map(), used = new Set(), ids = new Set(specs.map((s) => s.id));
  // A model in another, or on one of its attach points, hangs from it and moves with it.
  const attached = (s) => s.in != null || refOf(s.on, ids)?.sub != null;
  const boxOf = (o) => boundsNow(o);

  // Place each model: sized to its height, turned, then put on, in or against what it names.
  for (const s of placementOrder(specs)) {
    const gltf = gltfs[s.model], info = have[s.model];
    if (!pristine[s.model] && specs.filter((x) => x.model === s.model).length > 1) pristine[s.model] = SkeletonUtils.clone(gltf.scene);   // before anything is put in or on it
    const inst = used.has(s.model) ? SkeletonUtils.clone(pristine[s.model]) : gltf.scene; used.add(s.model);   // keeps bending limbs' bones
    const w = new THREE.Group(); w.name = s.id; w.add(inst);
    const k = ((s.height ?? info.height) / info.height) * s.scale;
    w.rotation.y = s.turn ?? 0;
    const at = s.at ?? [0, 0, 0], xyz = at.length === 3;
    const inRef = refOf(s.in, ids), onRef = refOf(s.on, ids);
    const rootNode = (p) => p.inst.children[0] || p.inst;
    const setScaleUnder = (parent) => { parent.updateWorldMatrix(true, false); const v = new THREE.Vector3(); parent.getWorldScale(v); w.scale.setScalar(k / v.x); };
    if (inRef) {
      // Inside another model, in that model's own units (its root node carries its sculpting scale). In a
      // volume ('tank.water'): at the volume's centre, or on its floor for a model that doesn't float.
      const host = placed.get(inRef.id), node = rootNode(host);
      node.add(w); setScaleUnder(node);
      let base = [0, 0, 0];
      if (inRef.sub) {
        const vol = host.info.volumes?.[inRef.sub];
        if (!vol) throw new Error(`${s.id}: ${host.spec.model} has no volume ${inRef.sub}.`);
        const b = vol.box, floats = s.floats || info.floats;
        base = [(b[0] + b[3]) / 2, floats ? (b[1] + b[4]) / 2 : b[1], (b[2] + b[5]) / 2];
      }
      w.position.set(base[0] + at[0], base[1] + (xyz ? at[1] : 0), base[2] + (xyz ? at[2] : at[1]));
      if (inRef.sub) {
        // A model that doesn't float: its lowest point on the volume's floor. One that floats (a fish): its
        // middle at the volume's middle (a floating model's origin is the floor below it, not its middle).
        const floats = s.floats || info.floats, ob = boxOf(w), ns = new THREE.Vector3();
        const want = node.localToWorld(new THREE.Vector3(0, base[1] + (xyz ? at[1] : 0), 0)).y;
        node.getWorldScale(ns); w.position.y += (want - (floats ? (ob.min.y + ob.max.y) / 2 : ob.min.y)) / ns.y;
      }
    } else if (onRef && onRef.sub) {
      // On an attach point ('dresser.Shelf', a hand): parented to it, so it moves with it; feet on the point.
      const host = placed.get(onRef.id);
      const anchor = host.inst.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(onRef.sub)) || host.inst.getObjectByName(onRef.sub);
      if (!anchor) throw new Error(`${s.id}: ${host.spec.model} has no attach point ${onRef.sub}.`);
      anchor.add(w); setScaleUnder(anchor);
      w.position.set(at[0], xyz ? at[1] : 0, xyz ? at[2] : at[1]);
      w.updateWorldMatrix(true, true);
      const ob = boxOf(w), ap = anchor.getWorldPosition(new THREE.Vector3());
      const lift = new THREE.Vector3(0, ap.y - ob.min.y, 0), wsc = new THREE.Vector3(); anchor.getWorldScale(wsc);
      w.position.y += lift.y / wsc.y;
    } else {
      world.add(w); w.scale.setScalar(k);
      let x = at[0], z = xyz ? at[2] : at[1], y = xyz ? at[1] : 0;
      let level = null;
      if (onRef) {
        // Stand on the model below: its surface straight under this one's spot (or its top).
        const base = placed.get(onRef.id).wrapper, bb = boxOf(base), c = bb.getCenter(new THREE.Vector3());
        x += c.x; z += c.z;
        const hit = new THREE.Raycaster(new THREE.Vector3(x, bb.max.y + 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(base, true)[0];
        y = (hit ? hit.point.y : bb.max.y) + (xyz ? at[1] : 0);
        level = y;
      }
      w.position.set(0, 0, 0);
      const ob = boxOf(w);
      if (Array.isArray(s.beside)) {
        // Beside another model, by their bounds, with a gap; standing at the same level as it, centred on it.
        const bb = boxOf(placed.get(refOf(s.beside[0], ids).id).wrapper), gap = s.beside[2] ?? 0.02;
        const cx = (bb.min.x + bb.max.x) / 2 - (ob.min.x + ob.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2 - (ob.min.z + ob.max.z) / 2;
        const side = s.beside[1];
        x += side === 'left' ? bb.min.x - gap - ob.max.x : side === 'right' ? bb.max.x + gap - ob.min.x : cx;
        z += side === 'front' ? bb.max.z + gap - ob.min.z : side === 'behind' ? bb.min.z - gap - ob.max.z : cz;
        level = bb.min.y + (xyz ? at[1] : 0);
      }
      w.position.set(x, level != null ? level - ob.min.y : xyz ? y : y - ob.min.y, z);
      if (s.against === 'back') { const b2 = boxOf(w); w.position.z += roomFace + 0.004 - b2.min.z; }
    }
    placed.set(s.id, { spec: s, wrapper: w, inst, gltf, info });
  }
  world.updateMatrixWorld(true);

  // The clay: puppets boil, the set doesn't, and every surface is sized for the scene (its clay unit).
  const nodeScale = (p) => { const v = new THREE.Vector3(); (p.inst.children[0] || p.inst).getWorldScale(v); return v.x; };
  const all = [...placed.values()];
  const puppets = all.filter((p) => p.spec.clip != null && !p.spec.still);
  const unit = S.unit ?? Math.max(...(puppets.length ? puppets : all).map(nodeScale));
  for (const s of placementOrder(specs)) {
    const p = placed.get(s.id);
    applyClay(p.inst, { unit, still: !(s.clip != null && !s.still), ...(phone ? { prints: 0 } : {}) });
  }

  // The framed shot: the heroes (or everything) with room around them, slightly from above.
  const cam = S.camera || {};
  const heroes = all.filter((p) => p.spec.hero && !attached(p.spec));
  const framed = (cam.frame === 'all' || !heroes.length) ? all.filter((p) => !attached(p.spec)) : heroes;
  const hb = new THREE.Box3(); for (const p of framed) hb.union(boxOf(p.wrapper));
  const hs = hb.getSize(new THREE.Vector3()), hc = hb.getCenter(new THREE.Vector3());
  const margin = cam.margin ?? 2;
  const shotSpec = {
    target: cam.target ?? [hc.x, hc.y, hc.z],
    dir: cam.dir ?? [0, 0.24, 1],
    width: cam.width ?? Math.max(hs.x, hs.z * 0.7) * margin,
    height: cam.height ?? hs.y * 1.7,
    fov: cam.fov ?? 30,
    tallDir: cam.tallDir ?? null, tallFov: cam.tallFov ?? 44,
  };
  if (!shotSpec.tallDir) { const d = shotSpec.dir; shotSpec.tallDir = [d[0], d[1] + 0.08, d[2]]; }
  const focusPoint = new THREE.Vector3(...(S.focus ?? [hc.x, hc.y, hc.z]));

  // The set: lights scaled to the framed shot, the shadow aimed at it; the sweep hidden in a room.
  const setOpts = S.set || {};
  const size = setOpts.size ?? Math.max(1, shotSpec.width * 1.6);
  const L = typeof S.light === 'string' ? { preset: S.light } : (S.light || {});
  const set = claySet(scene, { size, light: L.preset ?? 'studio', backdrop: setOpts.backdrop ?? 0xead2bd, back: -back, shadowSize: setOpts.shadowSize ?? shotSpec.width * 0.8 });
  if (phone) set.backdrop.material.userData.clay.uClayPrints.value = 0;
  for (const [k, light] of [['key', set.key], ['fill', set.fill], ['rim', set.rim]]) if (L[k] != null) light.intensity = L[k];
  if (L.exposure != null) set.exposure = L.exposure;
  const tg = new THREE.Vector3(...shotSpec.target);
  set.key.position.add(tg); set.rim.position.add(tg); set.key.target.position.copy(tg);
  const random = seeded(meta.name || 'scene');
  // On phones, no fingerprints anywhere (the costliest part of the clay), the room's clay included.
  const sceneClay = (colour, o = {}) => clayUnit(clay(colour, { boil: 0, ...o, ...(phone ? { prints: 0 } : {}) }), 1 / unit, unit);
  let room = null;
  if (R) {
    set.backdrop.visible = false; room = buildRoom(R, { back, sceneClay, random, span: shotSpec.width }); scene.add(room.group);
    // Models standing on the floor stand on what the room put there (a rug, the boards), and what
    // stands on them moves up with them.
    room.group.updateMatrixWorld(true);
    const lift = new Map();
    for (const s of placementOrder(specs)) {
      if (attached(s)) continue;
      const p = placed.get(s.id);
      const h = hostOf(s, ids), beside = Array.isArray(s.beside);
      let dy = h && !beside ? lift.get(h.id) || 0 : 0;
      // On the floor, or beside something: stand on what the room put under this one's own spot.
      if ((!h || beside) && !(s.at && s.at.length === 3)) {
        const b = boxOf(p.wrapper), hit = new THREE.Raycaster(new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y + 1, (b.min.z + b.max.z) / 2), new THREE.Vector3(0, -1, 0)).intersectObject(room.group, true).find((i) => i.point.y < b.min.y + 0.05);
        if (hit && hit.point.y > b.min.y) dy = hit.point.y - b.min.y;
      }
      if (dy) { p.wrapper.position.y += dy; lift.set(s.id, dy); }
    }
    world.updateMatrixWorld(true);
  }

  // Practical lights at glowing pieces (a fire, a lamp, a tree's lights), without shadows, flickering slowly.
  const glows = [];
  for (const p of all) {
    const gl = p.spec.glowLight; if (!gl) continue;
    const g = new THREE.Box3();
    p.inst.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => m.emissive && m.emissive.getHex() !== 0)) g.union(new THREE.Box3().setFromObject(o)); });
    const at = g.isEmpty() ? boxOf(p.wrapper).getCenter(new THREE.Vector3()) : g.getCenter(new THREE.Vector3());
    // At the glow, a hair in front, as a fire behind a stove's window lights the room and not the stove.
    // A point light fades with the square of the distance, so its strength is given relative to the key
    // light one model-height away (0.3: about a third as bright as the key there).
    const mb = boxOf(p.wrapper), h = mb.max.y - mb.min.y, fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(p.wrapper.getWorldQuaternion(new THREE.Quaternion()));
    const light = new THREE.PointLight(gl.colour ?? 0xffa050, (gl.intensity ?? 0.3) * set.key.intensity * h * h, gl.distance ?? h * 6, 2);
    light.position.copy(at).addScaledVector(fwd, h * 0.06); scene.add(light);
    glows.push({ light, base: light.intensity, flicker: gl.flicker !== false, seed: glows.length + 1 });
  }

  // Code-built scenery: the scene file's build().
  const models = Object.fromEntries(all.map((p) => [p.spec.id, p.wrapper]));
  // Each model's volumes, for things placed in them (a fish's swim path), in that model's own units.
  const volumes = {};
  for (const p of all) for (const [n, v] of Object.entries(p.info.volumes || {})) volumes[`${p.spec.id}.${n}`] = { min: v.box.slice(0, 3), max: v.box.slice(3), part: v.part };
  const add = (...objs) => { for (const o of objs) { o.traverse((m) => { if (m.isMesh && !m.material?.transparent) { m.castShadow = m.receiveShadow = true; clayShadow(m); } }); world.add(o); } };
  const built = mod.build ? (await mod.build({ THREE, clay: sceneClay, add, models, volumes, set, room, random, unit, scene })) || {} : {};

  // Clips: one mixer per animated model, seeked on twos.
  const actors = [];
  for (const p of all) {
    if (p.spec.clip == null) continue;
    const clip = p.gltf.animations.find((c) => c.name === p.spec.clip);
    const mixer = new THREE.AnimationMixer(p.inst), action = mixer.clipAction(clip);
    if (p.info.claygen && !clip.userData?.loop) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
    action.play();
    actors.push({ p, mixer, action, offset: p.spec.offset ?? 0, mats: p.spec.still ? null : clayMats(p.inst) });
  }
  const puppetMats = new Set(actors.flatMap((a) => (a.mats ? [...a.mats] : [])));
  const setMats = [...clayMats(scene)].filter((m) => !puppetMats.has(m));
  const frames = loopFrames(specs, have, { fps: FPS, seconds: seconds ?? S.seconds ?? null });
  let flickerOn = true;
  const flick = (frame, o) => (flickerOn ? flicker(frame, { loop: frames, ...o }) : 1);

  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 100);
  const out = {
    scene, set, camera, room, models, built, unit, specs, frames, fps: FPS, seconds: frames / FPS, focusPoint,
    have, placed, actors,
    setFlicker(on) { flickerOn = on; },
    // Frame the shot for a screen shape. Returns where the camera is, for the orbit's limits.
    frameShot(c = camera, aspect = 16 / 9) {
      const dist = fit(c, aspect, shotSpec);
      c.near = Math.max(0.01, dist / 60); c.far = dist * 20; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
      const off = c.position.clone().sub(tg), sph = new THREE.Spherical().setFromVector3(off);
      return { target: tg.clone(), distance: dist, azimuth: sph.theta, polar: sph.phi };
    },
    // The scene at time t (seconds, looping): poses, the boil, tick(), the lights. Options for the
    // motion check: hold the puppets' poses (and tick's motion) at poseT, their boil at puppetBoil, the
    // set's at setBoil.
    seek(t, { poseT = null, puppetBoil = null, setBoil = null } = {}) {
      const wrap = (x) => ((Math.round(x * FPS) % frames) + frames) % frames;
      const f = wrap(t), tt = f / FPS, hf = poseT != null ? wrap(poseT) : f;
      for (const a of actors) seekClip(a.mixer, a.action, Math.max(0, (poseT ?? tt) + a.offset));
      boil(f);
      if (puppetBoil != null) for (const m of puppetMats) m.userData.clay.uClaySeed.value = puppetBoil % 997;
      if (setBoil != null) for (const m of setMats) m.userData.clay.uClaySeed.value = setBoil % 997;
      // ±6%: within a short loop a light has to drift faster to come round again, so it moves less.
      for (const g of glows) g.light.intensity = g.base * (g.flicker ? flick(f, { seed: g.seed, amount: 0.06 }) : 1);
      if (mod.tick) mod.tick({ t: hf / FPS, frame: hf, loop: frames / FPS, frames, models, volumes, set, room, random: seeded(`${meta.name}:${hf}`), flicker: flick, unit, THREE, ...built });
      return f;
    },
    // What to look at again: models floating or sunk, out of the shot, too many triangles, puppets with
    // moves but no clip. Measured at the scene's first frame.
    warnings(aspect = 16 / 9) {
      out.seek(0); scene.updateMatrixWorld(true);
      const warn = [], notes = [];
      const c = camera.clone(); out.frameShot(c, aspect);
      for (const p of all) {
        const s = p.spec, b = boxOf(p.wrapper), h = b.max.y - b.min.y;
        if (!attached(s) && !s.floats && !p.info.floats) {
          // Floating: five rays down across its footprint, taking the highest surface at or below its feet
          // (one ray alone can fall through a gap between floorboards). Sinking: the centre ray only, so a cat
          // under a table isn't taken for the floor.
          const tol = 0.003 + 0.02 * h, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, dx = (b.max.x - b.min.x) / 4, dz = (b.max.z - b.min.z) / 4;
          let support = -Infinity, centre = null;
          [[0, 0], [dx, 0], [-dx, 0], [0, dz], [0, -dz]].forEach(([ox, oz], k) => {
            const ray = new THREE.Raycaster(new THREE.Vector3(cx + ox, b.max.y + 0.001, cz + oz), new THREE.Vector3(0, -1, 0));
            const hits = ray.intersectObject(scene, true).filter((i) => i.object.isMesh && !below(i.object, p.wrapper) && shown(i.object));
            if (k === 0) centre = hits[0] ? hits[0].point.y : 0;
            const low = hits.find((i) => i.point.y <= b.min.y + tol);
            if (low) support = Math.max(support, low.point.y);
          });
          const gap = b.min.y - (support === -Infinity ? 0 : support), sunk = centre - b.min.y;
          if (gap > tol) warn.push(`${s.id} floats ${gap.toFixed(3)} above what's under it (if it's meant to, say floats: true)`);
          else if (sunk > tol * 2 && sunk < h * 0.5) warn.push(`${s.id} sinks ${sunk.toFixed(3)} into what's under it`);
        }
        if (!attached(s)) {
          const pts = [];
          for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(c));
          const inside = (v) => Math.abs(v.x) <= 1.02 && Math.abs(v.y) <= 1.02 && v.z < 1;
          if (pts.every((v) => !inside(v))) warn.push(`${s.id} is outside the framed shot`);
          else if (s.hero && !pts.every(inside)) warn.push(`${s.id} (a hero) is cut off at the edge of the framed shot`);
        }
        if (s.clip == null && !s.still && p.info.clips.length) warn.push(`${s.id} has moves (${p.info.clips.map((x) => x.name).join(', ')}) but no clip: choose one, or say still: true`);
        if (!p.info.claygen) notes.push(`${s.id} (${s.model}) isn't a claygen model: it has the clay surface, not sculpted clay`);
      }
      // Models passing into each other by mistake: not ones placed on or in each other on purpose.
      const free = all.filter((p) => !attached(p.spec));
      for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
        const a = free[i], b = free[j], sa = a.spec, sb = b.spec;
        // On it, or touching it on purpose (two friends holding hands: touches: ['friend']).
        if (refOf(sa.on, ids)?.id === sb.id || refOf(sb.on, ids)?.id === sa.id || (sa.touches || []).includes(sb.id) || (sb.touches || []).includes(sa.id)) continue;
        const ba = boxOf(a.wrapper), bb = boxOf(b.wrapper);
        if (!ba.intersectsBox(bb)) continue;
        const [small, big] = ba.getSize(new THREE.Vector3()).length() < bb.getSize(new THREE.Vector3()).length() ? [a, b] : [b, a];
        const share = insideShare(small.wrapper, big.wrapper, boxOf(small.wrapper));
        if (share > 0.03) warn.push(`${small.spec.id} passes into ${big.spec.id} (${Math.round(share * 100)}% of its surface is inside it): move it, or put it on or in ${big.spec.id}`);
      }
      const tris = (root) => { let n = 0; root.traverse((o) => { if (o.isMesh && shown(o)) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; };
      const triangles = tris(scene);
      // Only over the budget: name the models that are heavy but small in the framed shot.
      // Each model's own meshes, not those of models placed in or on it.
      const wrappers = new Set(all.map((p) => p.wrapper));
      const own = (p) => { const out = []; const walk = (o) => { if (o !== p.wrapper && wrappers.has(o)) return; if (o.isMesh && shown(o)) out.push(o); o.children.forEach(walk); }; walk(p.wrapper); return out; };
      const sized = all.map((p) => {
        const meshes = own(p), b = new THREE.Box3();
        for (const m of meshes) b.union(boundsNow(m));
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
        const lo = new THREE.Vector3(cx, b.min.y, cz).project(c), hi = new THREE.Vector3(cx, b.max.y, cz).project(c);
        const n = meshes.reduce((s, o) => s + (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3, 0);
        return { id: p.spec.id, model: p.spec.model, triangles: Math.round(n), screen: b.isEmpty() ? 0 : Math.min(1, Math.abs(hi.y - lo.y) / 2) };
      });
      const advice = lightenAdvice(sized, Math.round(triangles));
      if (advice) warn.push(advice);
      warn.push(...loopSeams(specs, have, frames));
      return { warnings: [...new Set(warn)], notes: [...new Set(notes)], triangles };
    },
  };
  return out;
}

// The interactive page: drag to look around, starting on the framed shot, within limits so the camera
// can't swing behind the set. files: { [model]: url } (.glb, or .glb.json holding { glb: base64 } for
// hosts that won't serve .glb). ?shoot&w=&h= is the render mode claygen uses: a fixed size, no controls,
// and window.__scene to draw a time on request.
export async function startScenePage({ mod, files, seconds = null, canvas = document.getElementById('scene') }) {
  const q = new URLSearchParams(location.search), shoot = q.has('shoot');
  const $ = (id) => document.getElementById(id);
  const meta = mod.meta || {};
  if ($('title') && meta.title) $('title').textContent = meta.title;
  try {
    const phone = !shoot && matchMedia('(pointer: coarse)').matches;
    const loader = new GLTFLoader();
    const load = async (name) => {
      const url = files[name] ?? name;
      if (!/\.json$/i.test(url)) return loader.loadAsync(url);
      const j = await (await fetch(url)).json(), bin = Uint8Array.from(atob(j.glb), (c) => c.charCodeAt(0));
      return loader.parseAsync(bin.buffer, '');
    };
    const world = await buildScene({ mod, load, phone, seconds, onProgress: (i, n) => { if ($('load')) $('load').textContent = `Loading ${i} of ${n}`; } });
    // No antialiasing on the canvas: the lens draws into its own multisampled buffer, so it would be wasted.
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: shoot });
    let W = shoot ? Number(q.get('w') || 960) : innerWidth, H = shoot ? Number(q.get('h') || 540) : innerHeight;
    // At most 1.5 device pixels per CSS pixel: the clay's fingerprints are worked out per pixel, and twice
    // the resolution would be four times that work for little you can see.
    let pixelRatio = shoot ? 1 : Math.min(devicePixelRatio, 1.5);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(W, H, !shoot);
    setupRenderer(renderer, world.set);
    renderer.shadowMap.autoUpdate = false;
    const camera = world.camera;
    const lensOpts = { focus: 0.5, band: 0.22, blur: 1.4, vignette: 0.3, grain: 0.015, ...(mod.scene.lens || {}) };
    if (phone) lensOpts.blur = 0;
    const lens = clayLens(renderer, world.scene, camera, lensOpts);
    let shot = world.frameShot(camera, W / H);
    lens.track(world.focusPoint);   // the sharp band stays on the heroes as the camera moves
    const draw = (frame, newPose = true) => {
      if (newPose) renderer.shadowMap.needsUpdate = true;
      lens.render(frame);
    };
    const resize = (w, h) => { W = w; H = h; renderer.setSize(W, H, !shoot); lens.setSize(); shot = world.frameShot(camera, W / H); };
    const report = world.warnings(W / H);
    if ($('load')) $('load').remove();

    if (shoot) {
      const read = () => { const gl = renderer.getContext(), px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
      window.__scene = {
        // Draw the scene at time t (at w x h if given) and return it as a PNG data URL.
        shot(t = 0, w = null, h = null) { if (w && (w !== W || h !== H)) resize(w, h); draw(world.seek(t)); return canvas.toDataURL('image/png'); },
        // The motion check (claygen#10): frame n and n + 1, with one cause switched off at a time.
        // Frames 5 and 6 by default: a step for lights changing on twos and on threes.
        motion(frame = 5) {
          const t0 = frame / world.fps, t1 = (frame + 1) / world.fps, f0 = frame;
          const run = (o) => {
            world.setFlicker(o.flicker !== false); lens.set({ grain: o.grain === false ? 0 : lensOpts.grain });
            draw(world.seek(t0)); const a = read();
            draw(world.seek(t1, { poseT: o.hold ? t0 : null, puppetBoil: o.hold || o.boil === false ? f0 : null, setBoil: o.setBoil === false || o.boil === false ? f0 : null }));
            return regionStats(a, read(), W, H, { topDown: false });
          };
          const res = {
            shipped: run({}), noGrain: run({ grain: false }), noFlicker: run({ flicker: false }),
            noSetBoil: run({ setBoil: false }), noBoil: run({ boil: false }),
            set: run({ grain: false, hold: true }),   // the puppets and tick() held: what's left is the set shimmering
          };
          world.setFlicker(true); lens.set({ grain: lensOpts.grain });
          return res;
        },
      };
      window.claygenScene = { ok: true, name: meta.name, frames: world.frames, fps: world.fps, unit: +world.unit.toFixed(4), ...report };
      return;
    }

    // Orbit within limits, starting on the framed shot.
    const controls = new OrbitControls(camera, canvas);
    const limit = () => {
      controls.target.copy(shot.target);
      Object.assign(controls, orbitLimits(shot, mod.scene.orbit || {}));
      controls.update();
    };
    Object.assign(controls, { enablePan: false, enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.6, zoomSpeed: 0.6 });
    limit();
    // Draw only when something changed: a new stop-motion frame (12 a second), the camera moving, a resize.
    let dirty = true;
    controls.addEventListener('start', () => { if ($('hint')) $('hint').classList.add('gone'); });
    controls.addEventListener('change', () => { dirty = true; });
    addEventListener('resize', () => { resize(innerWidth, innerHeight); limit(); dirty = true; });
    window.claygenScene = { ok: true, name: meta.name, frames: world.frames, fps: world.fps, ...report };
    let real = 0, last = -1, prev = performance.now();
    // For tests and checks: draw now (at time t, if given) and return the picture (a screenshot can time
    // out on a busy page).
    window.__scene = { world, camera, controls, draws: 0, pixelRatio: () => pixelRatio, snap: (t = null) => { const f = t == null ? Math.max(0, last) : world.seek(t); draw(f, true); return canvas.toDataURL('image/jpeg', 0.9); } };
    // If drawing is still slow on this computer, drop to one pixel per CSS pixel, without moving the camera.
    // Slow means frames drawn back to back (as while dragging) come more than 25 ms apart and clearly later
    // than the display's own frames (a 30 Hz display isn't slow). The time between frames counts the
    // graphics chip's work, which timing the draw call alone wouldn't. Gaps over 200 ms (a tab coming back,
    // a pause) don't count.
    const times = [], idle = [];
    let drewLast = false, lastDraw = 0, lastTick = 0;
    const loop = (now) => {
      real += Math.min(0.1, (now - prev) / 1000); prev = now;
      const f = Math.floor(real * world.fps) % world.frames;
      const fresh = f !== last;
      if (fresh) { world.seek(f / world.fps); last = f; dirty = true; }
      controls.update();   // damping: keeps sending 'change' while the camera settles
      if (dirty) {
        const gap = now - lastDraw;
        if (drewLast && gap < 200) times.push(gap);
        draw(f, fresh); dirty = false; drewLast = true; lastDraw = now; window.__scene.draws++;
        if (times.length === 24) {
          const median = times.sort((a, b) => a - b)[12];
          const display = idle.length >= 12 ? [...idle].sort((a, b) => a - b)[idle.length >> 1] : 1000 / 60;
          if (median > Math.max(25, display * 1.6) && pixelRatio > 1) { pixelRatio = 1; renderer.setPixelRatio(1); lens.setSize(); dirty = true; }
          times.length = 0;
        }
      } else {
        // a frame with nothing to draw: the display's own pace
        if (!drewLast && now - lastTick < 200) { idle.push(now - lastTick); if (idle.length > 60) idle.shift(); }
        drewLast = false;
      }
      lastTick = now;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } catch (e) {
    window.claygenScene = { error: String(e && e.stack || e) };
    if ($('load')) $('load').textContent = `This scene couldn't load: ${String(e && e.message || e)}`;
  }
}
