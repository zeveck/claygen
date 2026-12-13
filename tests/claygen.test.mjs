// Offline tests: no browser, no network. They cover the shapes, sculpting, baking, the GLB (read back
// with three.js's own GLTFLoader), the warnings, the CLI and the docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills/claygen');
const CLI = path.join(SKILL, 'claygen.cjs');
const FIX = path.join(ROOT, 'tests/fixtures');
const { sd, op, onSurface, handmade } = await import(pathToFileURL(path.join(SKILL, 'lib/shapes.js')).href);
const { sculpt } = await import(pathToFileURL(path.join(SKILL, 'lib/sculpt.js')).href);
const { bake } = await import(pathToFileURL(path.join(SKILL, 'lib/bake.js')).href);
const { readGlb } = await import(pathToFileURL(path.join(SKILL, 'lib/glb.js')).href);
const blob = await import(pathToFileURL(path.join(FIX, 'blob.model.js')).href);
const faulty = await import(pathToFileURL(path.join(FIX, 'faulty.model.js')).href);

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'claygen-test-'));
const cli = (args, cwd) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
  const last = r.stdout.trim().split('\n').pop();
  return { ...r, json: (() => { try { return JSON.parse(last); } catch { return null; } })() };
};

// Every point inside a shape lies inside its box.
function boxHolds(f, samples = 20000) {
  const b = f.box, w = [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < samples; i++) {
    // sample a region twice the box, so points outside it are tested too
    const p = [0, 1, 2].map((k) => b[k] - w[k] / 2 + rnd() * w[k] * 2);
    if (f(...p) < 0 && !(p[0] >= b[0] && p[0] <= b[3] && p[1] >= b[1] && p[1] <= b[4] && p[2] >= b[2] && p[2] <= b[5])) return false;
  }
  return true;
}

test('shapes measure distance', () => {
  const s = sd.sphere(0, 0, 0, 1);
  assert.ok(Math.abs(s(2, 0, 0) - 1) < 1e-9);
  assert.ok(s(0, 0, 0) < 0);
  assert.ok(Math.abs(sd.capsule([0, 0, 0], [0, 1, 0], 0.1)(0.3, 0.5, 0) - 0.2) < 1e-9);
});

test('bounds hold the shape after blends, moves, turns, scales and squashes', () => {
  const body = op.blend(0.1, sd.ellipsoid(0, 0.4, 0, 0.3, 0.4, 0.2), sd.capsule([0.2, 0.5, 0], [0.5, 0.2, 0.1], 0.08));
  for (const f of [body, op.move(body, 0.3, -0.2, 0.5), op.rotateY(body, 0.7), op.rotateX(body, -1.2), op.rotateZ(body, 2), op.scale(body, 1.5, 0.5, 1), op.squash(body, 0.7), op.mirrorX(body),
    op.skin(body, sd.sphere(0, 0.4, 0.2, 0.2)), op.carve(0.02, body, sd.sphere(0, 0.4, 0.2, 0.1)), handmade(body, { amount: 0.03, dents: 3 }), sd.coil([[0, 0, 0], [0.2, 0.3, 0], [0.1, 0.6, 0.2]], 0.05, 0.02), sd.spiral(0, 0, 0, 0.05, 0.3, 0.04)]) {
    assert.ok(boxHolds(f), `box of a shape holds it: ${f.box.map((v) => v.toFixed(2))}`);
  }
});

test('onSurface finds where a ray leaves a shape', () => {
  const p = onSurface(sd.sphere(0, 0.5, 0, 0.2), [0, 0.5, 0], [0, 0, 1]);
  assert.ok(Math.abs(p[2] - 0.2) < 1e-4 && Math.abs(p[1] - 0.5) < 1e-9);
  const sunk = onSurface(sd.sphere(0, 0.5, 0, 0.2), [0, 0.5, 0], [0, 0, 1], 0.05);
  assert.ok(Math.abs(sunk[2] - 0.15) < 1e-4);
  assert.throws(() => onSurface(sd.sphere(0, 0, 0, 0.1), [1, 1, 1], [0, 0, 1]), /inside/);
});

test('sculpting a sphere gives a closed mesh of the right size', () => {
  const g = sculpt(sd.sphere(0, 0, 0, 0.5), { detail: 40, ao: 0 });
  const edges = new Map();
  for (let i = 0; i < g.indices.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = g.indices[i + k], b = g.indices[i + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
    edges.set(key, (edges.get(key) || 0) + 1);
  }
  assert.ok([...edges.values()].every((n) => n === 2), 'every edge is shared by two triangles');
  for (let i = 0; i < g.positions.length; i += 3) assert.ok(Math.abs(Math.hypot(g.positions[i], g.positions[i + 1], g.positions[i + 2]) - 0.5) < 0.01);
  assert.equal(g.clipped, false);
});

test('lumps stay within their amount, and contact shading darkens a crease', () => {
  const s = sd.sphere(0, 0, 0, 0.5), h = handmade(s, { amount: 0.02, seed: 3 });
  for (let i = 0; i < 2000; i++) { const p = [Math.sin(i) * 0.6, Math.cos(i * 1.3) * 0.6, Math.sin(i * 0.7) * 0.6]; assert.ok(Math.abs(h(...p) - s(...p)) <= 0.02 + 1e-9); }
  const two = op.union(sd.sphere(-0.25, 0, 0, 0.3), sd.sphere(0.25, 0, 0, 0.3));
  const g = sculpt(two, { detail: 48 });
  let crease = 1, outer = 0;
  for (let i = 0; i < g.positions.length; i += 3) {
    if (Math.abs(g.positions[i]) < 0.03 && g.positions[i + 1] > 0) crease = Math.min(crease, g.colors[i]);
    if (Math.abs(g.positions[i]) > 0.5) outer = Math.max(outer, g.colors[i]);
  }
  assert.ok(crease < outer - 0.2, `crease ${crease} is darker than the outside ${outer}`);
});

test('baking is deterministic, sized, standing on the floor and facing +Z', async () => {
  const a = await bake(blob, { height: 0.5 }), b = await bake(blob, { height: 0.5 });
  assert.ok(a.glb.equals(b.glb), 'same model, same bytes');
  assert.equal(a.info.height, 0.5);
  assert.deepEqual(a.info.warnings, []);
  assert.deepEqual(a.info.clips.map((c) => [c.name, c.frames, c.loop]), [['hop', 12, true], ['nod', 5, false]]);
  assert.ok(a.info.parts.some((p) => p.name === 'HeadTop' && p.attach));
});

test('the GLB loads in three.js with its clay settings, clips on twos and loops', async () => {
  const dir = tmp();
  const { glb } = await bake(blob, { height: 0.5 });
  fs.writeFileSync(path.join(dir, 'blob.glb'), glb);
  // Give the vendored three a package name, so GLTFLoader's `import 'three'` resolves in Node.
  const pkg = path.join(dir, 'node_modules/three');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'three', type: 'module', exports: { '.': './three.module.js', './addons/*': './addons/*' } }));
  for (const f of ['three.module.js', 'three.core.js', 'addons']) fs.cpSync(path.join(SKILL, 'vendor', f), path.join(pkg, f), { recursive: true });
  fs.writeFileSync(path.join(dir, 'load.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    const buf = fs.readFileSync('blob.glb');
    new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), '', (g) => {
      const meshes = []; g.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const box = new THREE.Box3().setFromObject(g.scene);
      const hop = g.animations.find((c) => c.name === 'hop');
      console.log(JSON.stringify({
        names: [], meshes: meshes.length, colors: meshes.every((m) => !!m.geometry.attributes.color || m.material.userData.claygen.kind === 'bead'),
        kinds: [...new Set(meshes.map((m) => m.material.userData.claygen && m.material.userData.claygen.kind))].sort(),
        minY: box.min.y, maxY: box.max.y, extras: g.scene.userData.claygen,
        clips: g.animations.map((c) => c.name), loop: hop.userData.loop, discrete: hop.tracks.every((t) => t.getInterpolation() === THREE.InterpolateDiscrete),
        hand: !!g.scene.getObjectByName('HeadTop'),
        // Play hop the way runtime.md says: seek to whole frames, see which pose each one shows.
        hopY: (() => { const m = new THREE.AnimationMixer(g.scene); m.clipAction(hop).play(); const body = g.scene.getObjectByName('body'), out = [];
          for (let f = 0; f < 14; f++) { m.setTime(f / 12); out.push(+body.position.y.toFixed(4)); } return out; })(),
        hopFrames: hop.userData.frames, hopDuration: hop.duration,
      }));
    }, (e) => { console.log(JSON.stringify({ error: String(e) })); });`);
  const r = spawnSync(process.execPath, ['load.mjs'], { cwd: dir, encoding: 'utf8' });
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(out.error, undefined, r.stderr);
  assert.ok(out.colors, 'clay meshes carry baked contact shading');
  assert.deepEqual(out.kinds, ['bead', 'clay']);
  assert.ok(Math.abs(out.minY) < 0.02, `stands on y = 0 (${out.minY})`);
  assert.ok(Math.abs(out.maxY - 0.5) < 0.03, `0.5 tall (${out.maxY})`);
  assert.equal(out.extras.height, 0.5);
  assert.deepEqual(out.clips, ['hop', 'nod']);
  assert.equal(out.loop, true);
  assert.ok(out.discrete, 'clips are STEP, played as InterpolateDiscrete: on twos in any engine');
  assert.ok(out.hand);
  // Every frame shows once, in order, the loop's last frame included, then it wraps to frame 0.
  const { sampleClip } = await import(pathToFileURL(path.join(SKILL, 'lib/puppet.js')).href);
  const { poses, clips } = blob.build({ sd, op, piece: () => ({ kind: 'clay' }), bead: () => ({ kind: 'bead' }), root: { part: () => ({ add() {}, part() { return this; }, attach() {} }) } });
  const want = sampleClip(clips.hop, poses).map((f) => f.pose.body?.move?.[1] || 0);
  assert.equal(out.hopFrames, 12);
  assert.ok(Math.abs(out.hopDuration - 1) < 0.001, `a 12-frame loop lasts 1 s (${out.hopDuration})`);
  // Same shape as the sampled poses (the GLB is scaled to its height, so compare relative heights).
  const k = Math.max(...out.hopY.slice(0, 12)) / Math.max(...want);
  out.hopY.slice(0, 12).forEach((y, f) => assert.ok(Math.abs(y - want[f] * k) < 1e-3, `frame ${f}: ${y} vs ${want[f] * k} (${out.hopY})`));
  assert.equal(out.hopY[12], out.hopY[0], 'frame 12 wraps to frame 0');
  fs.rmSync(dir, { recursive: true, force: true });
});

// A folder where the vendored three.js resolves as 'three' in Node, with the kit beside it.
function kitDir() {
  const dir = tmp();
  const pkg = path.join(dir, 'node_modules/three');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'three', type: 'module', exports: { '.': './three.module.js', './addons/*': './addons/*' } }));
  for (const f of ['three.module.js', 'three.core.js', 'addons']) fs.cpSync(path.join(SKILL, 'vendor', f), path.join(pkg, f), { recursive: true });
  fs.cpSync(path.join(SKILL, 'kit'), path.join(dir, 'kit'), { recursive: true });
  return dir;
}

test('seekClip: a one-shot holds its last pose after it ends, and plays again from the start (#7)', async () => {
  const dir = kitDir();
  const { glb } = await bake(blob, { height: 0.5 });
  fs.writeFileSync(path.join(dir, 'blob.glb'), glb);
  fs.writeFileSync(path.join(dir, 'seek.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { seekClip } from './kit/clay.js';
    const buf = fs.readFileSync('blob.glb');
    new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), '', (g) => {
      const nod = g.animations.find((c) => c.name === 'nod'), body = g.scene.getObjectByName('body');
      const play = (seek) => {
        const m = new THREE.AnimationMixer(g.scene), a = m.clipAction(nod);
        a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.reset().play();
        const y = (t) => { seek(m, a, t); return +body.position.y.toFixed(4); };
        const out = [0, 1, 2, 3, 4, 5, 8, 12, 2].map((f) => y(f / 12 + 1e-4));
        a.reset().play(); out.push(y(1e-4));                       // played again
        return out;
      };
      console.log(JSON.stringify({ loop: nod.userData.loop, frames: nod.userData.frames,
        fixed: play(seekClip), plain: play((m, a, t) => m.setTime(t)) }));
    }, (e) => console.log(JSON.stringify({ error: String(e) })));`);
  const r = spawnSync(process.execPath, ['seek.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const out = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.equal(out.error, undefined, r.stderr);
  assert.equal(out.loop, false, 'nod is a one-shot');
  const [f0, , , , f4, f5, f8, f12, back, again] = out.fixed;
  assert.notEqual(f4, f0, `the nod moves (${out.fixed})`);
  for (const y of [f5, f8, f12]) assert.equal(y, f4, `holds its last pose after the end (${out.fixed})`);
  assert.equal(back, out.fixed[2], 'seeking back still shows the right frame');
  assert.equal(again, f0, 'playing it again starts from its first pose');
  // Without it, three.js snaps a finished one-shot back to its first pose: the bug this guards against.
  assert.equal(out.plain[5], out.plain[0], `plain setTime shows the first pose after the end (${out.plain})`);
});

test('applyClay: puppets boil, a model with no moves (the set) does not (#9)', async () => {
  const dir = kitDir();
  const ball = { meta: { name: 'ball' }, build: ({ sd, piece, root }) => { root.part('body').add(piece(sd.sphere(0, 0.5, 0, 0.5), 0xcc9966, { detail: 20 })); } };
  fs.writeFileSync(path.join(dir, 'blob.glb'), (await bake(blob, { height: 0.5 })).glb);
  fs.writeFileSync(path.join(dir, 'ball.glb'), (await bake(ball, { height: 4 })).glb);
  fs.writeFileSync(path.join(dir, 'still.mjs'), `
    import fs from 'node:fs';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { applyClay } from './kit/clay.js';
    const load = (f) => new Promise((ok, no) => { const b = fs.readFileSync(f); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', ok, no); });
    const boil = (root) => { const out = new Set(); root.traverse((o) => { if (o.isMesh && o.material.userData.clay) out.add(o.material.userData.clay.uClayBoil.value); }); return [...out]; };
    const fresh = async (f, opts) => { const g = await load(f); applyClay(g.scene, opts); return boil(g.scene); };
    console.log(JSON.stringify({
      clips: { blob: (await load('blob.glb')).scene.userData.claygen.clips, ball: (await load('ball.glb')).scene.userData.claygen.clips },
      puppet: await fresh('blob.glb'), set: await fresh('ball.glb'),
      puppetStill: await fresh('blob.glb', { still: true }), setMoving: await fresh('ball.glb', { still: false }),
      chosen: await fresh('ball.glb', { boil: 0.002 }),
    }));`);
  const r = spawnSync(process.execPath, ['still.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const out = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  assert.deepEqual(out.clips, { blob: 2, ball: 0 }, r.stderr);
  assert.deepEqual(out.puppet, [0.004], 'a puppet boils as baked');
  assert.deepEqual(out.set, [0], 'a model with no clips does not boil');
  assert.deepEqual(out.puppetStill, [0], '{ still: true } stills any model');
  assert.deepEqual(out.setMoving, [0.004], '{ still: false } boils it fully');
  assert.deepEqual(out.chosen, [0.002], 'an explicit boil wins');
});

test('applyClay { unit }: the clay surface is the same real size on a small puppet and a big prop', async () => {
  const dir = kitDir();
  const ball = { meta: { name: 'ball' }, build: ({ sd, piece, root }) => { root.part('body').add(piece(sd.sphere(0, 0.5, 0, 0.5), 0xcc9966, { detail: 20 })); } };
  fs.writeFileSync(path.join(dir, 'blob.glb'), (await bake(blob, { height: 0.15 })).glb);
  fs.writeFileSync(path.join(dir, 'ball.glb'), (await bake(ball, { height: 1.3 })).glb);
  fs.writeFileSync(path.join(dir, 'unit.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { applyClay, clay, clayUnit } from './kit/clay.js';
    const load = (f) => new Promise((ok, no) => { const b = fs.readFileSync(f); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', ok, no); });
    const scene = new THREE.Scene();
    const place = async (f, k) => { const g = await load(f), w = new THREE.Group(); w.add(g.scene); w.scale.setScalar(k); scene.add(w); return w; };
    const [puppet, tree, tree2] = [await place('blob.glb', 1), await place('ball.glb', 1), await place('ball.glb', 0.5)];
    const s = (o) => { let m; o.traverse((x) => { if (x.isMesh && !m && x.material.userData.claygen?.kind === 'clay') m = x; }); const v = new THREE.Vector3(); m.getWorldScale(v); return { s: v.x, u: m.material.userData.clay }; };
    const U = s(puppet).s;
    for (const w of [puppet, tree, tree2]) applyClay(w, { unit: U });
    const row = (w) => { const { s: k, u } = s(w); return { s: k, scale: u.uClayScale.value, boil: u.uClayBoil.value, detail: u.uClayDetail.value }; };
    const code = clayUnit(clay(0x888888, { boil: 0 }), 1 / U, U).userData.clay;
    console.log(JSON.stringify({ U, puppet: row(puppet), tree: row(tree), tree2: row(tree2), code: { scale: code.uClayScale.value, detail: code.uClayDetail.value },
      shared: s(tree).u === s(tree2).u }));`);
  const r = spawnSync(process.execPath, ['unit.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const o = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  assert.ok(o.puppet, r.stderr);
  const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);
  // Marks per real meter, the boil's real distance and the marks' slope are the same on every model.
  for (const m of [o.puppet, o.tree, o.tree2]) {
    close(m.scale / m.s, 4 / o.U, 'marks per meter');
    close(m.detail * m.scale / m.s, 0.007 * 4, 'slope of the marks, as on the sheet');
  }
  close(o.puppet.boil * o.puppet.s, 0.004 * o.U, 'the puppet boils as at its sheet size');
  assert.equal(o.tree.boil, 0, 'the set still does not boil');
  assert.equal(o.shared, false, 'one model shown at two sizes gets its own materials');
  close(o.code.scale, 4 / o.U, 'code-built clay in world units'); close(o.code.detail, 0.007 * o.U, 'its depth');
});

test('flicker: steps every few frames, stays within its amount, drifts rather than jumps (#12)', () => {
  const dir = kitDir();
  fs.writeFileSync(path.join(dir, 'f.mjs'), `import { flicker } from './kit/clay.js';
    console.log(JSON.stringify([...Array(240).keys()].map((f) => flicker(f, { every: 2, amount: 0.1, seed: 3 }))));`);
  const r = spawnSync(process.execPath, ['f.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const v = JSON.parse(r.stdout.trim().split('\n').pop() || '[]');
  assert.equal(v.length, 240, r.stderr);
  for (let i = 0; i < v.length; i += 2) assert.equal(v[i], v[i + 1], 'it holds for two frames');
  assert.ok(v.every((x) => Math.abs(x - 1) <= 0.1 + 1e-9), 'within ±10%');
  assert.ok(Math.max(...v) - Math.min(...v) > 0.1, 'it does change');
  const steps = v.slice(2).map((x, i) => Math.abs(x - v[i]));
  assert.ok(Math.max(...steps) < 0.12, `no step jumps across the whole range (${Math.max(...steps).toFixed(3)})`);
});

test('applyClay: again gives the same clay, a group goes model by model, glass stays clear', async () => {
  const dir = kitDir();
  const ball = { meta: { name: 'ball' }, build: ({ sd, piece, root }) => { root.part('body').add(piece(sd.sphere(0, 0.5, 0, 0.5), 0xcc9966, { detail: 20, material: { shine: 0.9 } })); } };
  fs.writeFileSync(path.join(dir, 'blob.glb'), (await bake(blob, { height: 0.5 })).glb);
  fs.writeFileSync(path.join(dir, 'ball.glb'), (await bake(ball, { height: 4 })).glb);
  fs.writeFileSync(path.join(dir, 'again.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { applyClay, clay } from './kit/clay.js';
    const load = (f) => new Promise((ok, no) => { const b = fs.readFileSync(f); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', (g) => ok(g.scene), no); });
    const look = (root) => { const out = []; root.traverse((o) => { if (o.isMesh) { const m = o.material; out.push([m.userData.clay ? 'clay' : 'bead', +m.roughness.toFixed(3), m.userData.clay ? m.userData.clay.uClayBoil.value : null]); } }); return JSON.stringify(out.sort()); };
    const blob = await load('blob.glb'), ball = await load('ball.glb');
    applyClay(blob); applyClay(ball);
    const once = { blob: look(blob), ball: look(ball) };
    applyClay(blob); applyClay(ball, { still: true });
    const twice = { blob: look(blob), ball: look(ball) };
    // A whole scene in one call, puppet and prop in either order, with the kit's own clay in it.
    const scene1 = new THREE.Group(), p1 = await load('blob.glb'), s1 = await load('ball.glb'); scene1.add(s1, p1);
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(), clay(0x884422, { boil: 0 })); scene1.add(mat);
    applyClay(scene1);
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xddeeff, transparent: true, opacity: 0.2, depthWrite: false });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(), glassMat); applyClay(glass);
    console.log(JSON.stringify({ once, twice, puppetInScene: look(p1), propInScene: look(s1), kitMat: mat.material.userData.clay.uClayBoil.value,
      glass: [glass.material.transparent, glass.material.opacity, glass.material.depthWrite, !!glass.material.userData.clay] }));`);
  const r = spawnSync(process.execPath, ['again.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const out = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  assert.ok(out.once, r.stderr);
  assert.match(out.once.blob, /"bead"/, 'the blob has bead eyes');
  assert.equal(out.twice.blob, out.once.blob, 'clayed again: bead eyes stay beads, every piece keeps its settings');
  assert.equal(out.twice.ball, out.once.ball, 'a prop asked to be still again is the same still prop');
  assert.equal(out.puppetInScene, out.once.blob, 'in a scene, the puppet boils as a puppet');
  assert.equal(out.propInScene, out.once.ball, 'and the prop as part of the set');
  assert.equal(out.kitMat, 0, "the kit's own clay is left alone");
  assert.deepEqual(out.glass, [true, 0.2, false, true], 'glass becomes clay and stays see-through');
});

test('the lens skips its blur passes at blur 0, and keeps the vignette and grain (#8)', () => {
  const dir = kitDir();
  fs.writeFileSync(path.join(dir, 'lens.mjs'), `
    import * as THREE from 'three';
    import { clayLens } from './kit/lens.js';
    // Just enough of a renderer to build the passes; nothing is drawn.
    const renderer = { getSize: (v) => v.set(320, 180), getPixelRatio: () => 1, capabilities: { isWebGL2: true },
      extensions: { has: () => true }, setRenderTarget() {}, render() {}, clear() {}, getRenderTarget: () => null };
    const passes = (lens) => lens.composer.passes.map((p) => p.enabled);
    const off = clayLens(renderer, new THREE.Scene(), new THREE.PerspectiveCamera(), { blur: 0 });
    const a = passes(off); off.set({ blur: 1.5 }); const b = passes(off); off.set({ focus: 0.3 }); const c = passes(off);
    off.set({ blur: 0 }); const d = passes(off);
    console.log(JSON.stringify({ a, b, c, d }));`);
  const r = spawnSync(process.execPath, ['lens.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const out = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  // The passes: render, horizontal blur, vertical blur, output, vignette and grain.
  assert.deepEqual(out.a, [true, false, false, true, true], r.stderr);
  assert.deepEqual(out.b, [true, true, true, true, true]);
  assert.deepEqual(out.c, out.b, 'changing the focus leaves the blur as it was');
  assert.deepEqual(out.d, out.a);
});

test('a glowing piece carries its glow into the GLB', async () => {
  const mod = { build: ({ sd, piece, root }) => { root.part('lamp').add(piece(sd.sphere(0, 0.3, 0, 0.3), 0xffffff, { detail: 30, material: { glow: 0xff8000, glowStrength: 0.5 } })); } };
  const { glb } = await bake(mod);
  const m = readGlb(glb).json.materials[0];
  assert.equal(m.extras.claygen.glow, 0xff8000);
  assert.ok(m.emissiveFactor[0] > 0.4 && m.emissiveFactor[2] === 0);
});

test('big pieces use 32-bit indices', async () => {
  const g = sculpt(sd.sphere(0, 0, 0, 0.5), { detail: 160, ao: 0 });
  assert.ok(g.positions.length / 3 > 65535);
  assert.ok(g.indices instanceof Uint32Array);
});

test('warnings catch floating, thin parts, eyes facing away and loops that jump', async () => {
  const { info } = await bake(faulty);
  const w = info.warnings.join('\n');
  assert.match(w, /floats/);
  assert.match(w, /cells across/);
  assert.match(w, /face away from \+Z/);
  assert.match(w, /spin loops/);
  assert.match(w, /piece seed 1 \(#888888, at 0\.3, 0\.5, 0\)/, 'a thin piece is named by its seed, colour and place (#11)');
});

test('warnings stay quiet for props that are right: baubles, a fish that floats (#11)', async () => {
  // A tree with baubles all round it (more behind than in front), no head: not eyes.
  const tree = { meta: { name: 'tree' }, build: ({ sd, piece, bead, root }) => {
    const p = root.part('body');
    p.add(piece(op.intersect(sd.ellipsoid(0, 0.5, 0, 0.3, 0.5, 0.3), sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001)), 0x3a6b3a, { detail: 30, floor: 0 }));
    for (let i = 0; i < 7; i++) { const a = i * 0.9 + 2; p.add(bead([Math.sin(a) * 0.29, 0.3 + i * 0.07, Math.cos(a) * 0.29 - 0.05], 0.02, 0xcc3333)); }
  } };
  assert.deepEqual((await bake(tree)).info.warnings, []);
  // A fish meant to float, with its eye beads on a head part facing +Z.
  const fish = { meta: { name: 'fish', floats: true }, build: ({ sd, piece, bead, root }) => {
    const h = root.part('head', { at: [0, 0.5, 0] });
    h.add(piece(sd.ellipsoid(0, 0.5, 0, 0.15, 0.12, 0.3), 0x3366aa, { detail: 30 }));
    h.add(bead([0.1, 0.55, 0.2], 0.02), bead([-0.1, 0.55, 0.2], 0.02), bead([0, 0.5, -0.29], 0.02, 0x444444, { eye: false }));
  } };
  assert.deepEqual((await bake(fish)).info.warnings, []);
  // The same fish without meta.floats is still warned.
  assert.match((await bake({ ...fish, meta: { name: 'fish' } })).info.warnings.join(), /floats .* meta\.floats/);
});

test('CLI: version, help, errors and dry runs', () => {
  const v = cli(['--version']);
  assert.equal(v.json.success, true);
  assert.match(v.json.version, /^\d{4}\.\d{1,2}\.\d{1,2}(\.\d+)?$/);
  const h = cli(['--help']);
  for (const c of ['make', 'preview', 'render', 'inspect', 'kit', '--dir', '--height', '--draft', '--dry-run']) assert.ok(h.stdout.includes(c), c);
  assert.equal(cli(['nonsense']).json.success, false);
  const dir = tmp();
  const d = cli(['make', path.join(FIX, 'blob.model.js'), '--dir', 'out', '--dry-run'], dir);
  assert.equal(d.json.success, true); assert.equal(d.json.dryRun, true); assert.ok(!fs.existsSync(path.join(dir, 'out')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: make writes the GLB, the record and the model; remakes reuse their folder; others never overwrite', () => {
  const dir = tmp();
  const a = cli(['make', path.join(FIX, 'blob.model.js'), '--dir', 'out', '--no-preview', '--height', '0.4'], dir);
  assert.equal(a.json.success, true, a.stdout + a.stderr);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, 'out/blob/claygen.json'), 'utf8'));
  assert.equal(rec.height, 0.4); assert.equal(rec.creditsUsed, 0); assert.ok(rec.model.sha1);
  assert.ok(fs.existsSync(path.join(dir, 'out/blob/source/blob.model.js')));
  const again = cli(['make', path.join(FIX, 'blob.model.js'), '--dir', 'out', '--no-preview'], dir);
  assert.equal(again.json.name, 'blob');
  fs.writeFileSync(path.join(dir, 'other.model.js'), fs.readFileSync(path.join(FIX, 'blob.model.js'), 'utf8') + '\n// a different model\n');
  const other = cli(['make', 'other.model.js', '--dir', 'out', '--no-preview', '--name', 'blob'], dir);
  assert.equal(other.json.name, 'blob-v2');
  const i = cli(['inspect', 'blob', '--dir', 'out'], dir);
  assert.equal(i.json.success, true);
  assert.deepEqual(i.json.clips.map((c) => [c.name, c.stepped]), [['hop', true], ['nod', true]]);
  const k = cli(['kit', 'game/vendor/claygen'], dir);
  assert.equal(k.json.success, true);
  for (const f of ['kit/clay.js', 'kit/lens.js', 'kit/stage.js', 'three/three.module.js', 'three/LICENSE', 'three/addons/loaders/GLTFLoader.js']) assert.ok(fs.existsSync(path.join(dir, 'game/vendor/claygen', f)), f);
  // A preview needs the browser; without playwright-cli on the PATH it says so plainly.
  const p = cli(['preview', 'blob', '--dir', 'out'], dir);
  assert.equal(p.json.success, false); assert.match(p.json.error, /playwright-cli/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: an edited model remade from another folder keeps its folder; paths are kept relative to it', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'clay')); fs.mkdirSync(path.join(dir, 'sub'));
  fs.copyFileSync(path.join(FIX, 'blob.model.js'), path.join(dir, 'clay/blob.model.js'));
  const a = cli(['make', 'clay/blob.model.js', '--dir', 'out', '--no-preview', '--reference', 'clay/blob.png'], dir);
  assert.equal(a.json.success, true, a.stdout + a.stderr);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, 'out/blob/claygen.json'), 'utf8'));
  assert.equal(rec.model.file, '../../clay/blob.model.js', 'relative to the model folder, never anyone\'s home folder');
  assert.equal(rec.reference, '../../clay/blob.png');
  // Edit it, then remake it from somewhere else: the same folder, not blob-v2.
  fs.appendFileSync(path.join(dir, 'clay/blob.model.js'), '\n// a little bigger nose\n');
  const b = cli(['make', '../clay/blob.model.js', '--dir', '../out', '--no-preview'], path.join(dir, 'sub'));
  assert.equal(b.json.name, 'blob', b.stdout + b.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('release files agree', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills/.claude-plugin/plugin.json'), 'utf8'));
  const top = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').match(/^## v(\S+)/m);
  assert.equal(top[1], plugin.version, 'CHANGELOG top heading matches plugin.json');
  assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version, plugin.version);
  assert.equal(fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8'), fs.readFileSync(path.join(ROOT, 'skills/LICENSE'), 'utf8'));
});

test('every command and option is in the help, SKILL.md and the README', () => {
  const help = cli(['--help']).stdout;
  const skill = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8'), readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const flags = [...new Set(help.match(/--[a-z][a-z-]+/g))].filter((f) => !['--version', '--help'].includes(f));
  const commands = ['make', 'preview', 'render', 'inspect', 'kit'];
  assert.ok(flags.length >= 15);
  for (const f of flags) { assert.ok(skill.includes(`\`${f}`), `SKILL.md has ${f}`); assert.ok(readme.includes(`\`${f}`), `README has ${f}`); }
  for (const c of commands) { assert.ok(skill.includes(`\`${c} `), `SKILL.md has ${c}`); assert.ok(readme.includes(`\`${c} `), `README has ${c}`); }
  for (const r of skill.match(/references\/[a-z-]+\.md/g)) assert.ok(fs.existsSync(path.join(SKILL, r)), r);
  assert.ok(skill.match(/^argument-hint: (.*)$/m)[1].length <= 110);
});
