// Offline tests: no browser, no network. They cover the shapes, sculpting, baking, the GLB (read back
// with three.js's own GLTFLoader), the warnings, the CLI and the docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills/claygen');
const CLI = path.join(SKILL, 'claygen.cjs');
const FIX = path.join(ROOT, 'tests/fixtures');
const { sd, op, onSurface, handmade } = await import(pathToFileURL(path.join(SKILL, 'lib/shapes.js')).href);
const { sculpt } = await import(pathToFileURL(path.join(SKILL, 'lib/sculpt.js')).href);
const { bake, runModel } = await import(pathToFileURL(path.join(SKILL, 'lib/bake.js')).href);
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
    const shadows = async (f) => { const g = await load(f); applyClay(g.scene); const out = []; g.scene.traverse((o) => { if (o.isMesh && o.material.userData.clay) out.push(!o.customDepthMaterial ? 'none' : o.customDepthMaterial === o.material.userData.clayDepth ? 'same' : 'other'); }); return [...new Set(out)]; };
    console.log(JSON.stringify({
      clips: { blob: (await load('blob.glb')).scene.userData.claygen.clips, ball: (await load('ball.glb')).scene.userData.claygen.clips },
      puppet: await fresh('blob.glb'), set: await fresh('ball.glb'),
      puppetStill: await fresh('blob.glb', { still: true }), setMoving: await fresh('ball.glb', { still: false }),
      chosen: await fresh('ball.glb', { boil: 0.002 }),
      shadowPuppet: await shadows('blob.glb'), shadowSet: await shadows('ball.glb'),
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
  assert.deepEqual(out.shadowPuppet, ['same'], 'a boiling mesh casts a shadow that boils with it (#5)');
  assert.deepEqual(out.shadowSet, ['none'], 'a still one needs none');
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
  const dir2 = kitDir();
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
  assert.ok(Math.max(...steps) < 0.035, `each step drifts a little, never jumps (${Math.max(...steps).toFixed(3)})`);
  // Given the loop's length, it repeats over it with no bigger step at the seam.
  const r2 = spawnSync(process.execPath, ['-e', `import('./kit/clay.js').then(({ flicker }) => console.log(JSON.stringify([...Array(96).keys()].map((f) => flicker(f, { loop: 48, seed: 2 })))))`], { cwd: dir2, encoding: 'utf8' });
  const w = JSON.parse(r2.stdout.trim() || '[]');
  assert.equal(w.length, 96, r2.stderr);
  assert.equal(w[48], w[0], 'the same at the start of every loop');
  const ws = w.slice(1).map((x, i) => Math.abs(x - w[i]));
  assert.ok(Math.abs(w[48] - w[47]) <= Math.max(...ws.slice(0, 46)) + 1e-9, 'no jump at the seam');
  assert.ok(Math.max(...ws) < 0.04);
  fs.rmSync(dir2, { recursive: true, force: true });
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

test('the preview sheet has five views, the fifth low from near the floor (#4)', () => {
  const sheet = fs.readFileSync(path.join(SKILL, 'viewer/sheet.html'), 'utf8');
  assert.match(sheet, /const cols = 5 \+ \(ref \? 1 : 0\)/);
  assert.match(sheet, /grab\(4 \* T, 0, 'low'\)/);
  assert.match(sheet, /stage\.camera\.position\.y = 0\.05;/, 'the low camera sits just above the floor');
  for (const f of ['SKILL.md', 'references/concepts.md']) assert.doesNotMatch(fs.readFileSync(path.join(SKILL, f), 'utf8'), /four views/, f);
});

test('drawing efficiently: the guide, the demo and the scene page (#18)', () => {
  const rt = fs.readFileSync(path.join(SKILL, 'references/runtime.md'), 'utf8');
  assert.match(rt, /## Drawing efficiently/);
  assert.match(rt, /\*\*Cap the pixels on every device\*\*/);
  assert.match(rt, /antialias: false/);
  assert.match(rt, /\*\*Draw only when something changed\*\*/);
  assert.match(fs.readFileSync(path.join(ROOT, 'examples/demo/index.html'), 'utf8'), /antialias: false/);
  const sc = fs.readFileSync(path.join(SKILL, 'kit/scene.js'), 'utf8');
  assert.match(sc, /antialias: false/); assert.match(sc, /Math\.min\(devicePixelRatio, 1\.5\)/); assert.match(sc, /if \(dirty\)/); assert.match(sc, /median > Math\.max\(25, display \* 1\.6\) && pixelRatio > 1/);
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

const plan = await import(pathToFileURL(path.join(SKILL, 'kit/scene-plan.js')).href);

test('scene plan: checks a scene file and says what is wrong in plain words', () => {
  const have = { blob: { height: 0.5, clips: [{ name: 'hop', frames: 12, loop: true }] }, ball: { height: 1, clips: [] } };
  const ok = plan.checkScene({ meta: { name: 'a' }, scene: { models: [{ model: 'ball' }, { model: 'blob', on: 'ball', clip: 'hop' }, { id: 'b2', model: 'blob', at: [1, 0] }] } }, have);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.specs.map((s) => s.id), ['ball', 'blob', 'b2']);
  const bad = plan.checkScene({ meta: {}, scene: { models: [{ model: 'frog' }, { model: 'blob', clip: 'swim', height: -1 }, { model: 'blob', on: 'nowhere' }] } }, have).errors.join('\n');
  assert.match(bad, /meta\.name/);
  assert.match(bad, /no model called frog \(make it first: claygen make <frog\.model\.js>\)/);
  assert.match(bad, /has no clip swim \(it has hop\)/);
  assert.match(bad, /height must be a positive number/);
  assert.match(bad, /Two models are called blob/);
  assert.match(bad, /on 'nowhere' isn't one of the scene's models/);
  const circle = plan.checkScene({ meta: { name: 'c' }, scene: { models: [{ id: 'a', model: 'ball', on: 'b' }, { id: 'b', model: 'ball', on: 'a' }] } }, have).errors.join();
  assert.match(circle, /in a circle/);
  assert.match(plan.checkScene({ meta: { name: 't' }, scene: { models: [{ model: 'ball', touches: ['nobody'] }] } }, have).errors.join(), /touches 'nobody' isn't one of the scene's models/);
  const dotted = plan.checkScene({ meta: { name: 't' }, scene: { models: [{ model: 'ball' }, { id: 'x', model: 'blob', in: 'ball.water' }, { id: 'y', model: 'blob', beside: ['ball', 'up'] }, { id: 'z', model: 'blob', on: 'ball.Hand' }] } }, { ...have, ball: { ...have.ball, volumes: { inside: {} }, anchors: ['body'] } }).errors.join('\n');
  assert.match(dotted, /x: ball has no volume water \(it has inside\)/);
  assert.match(dotted, /y: beside is \[id, 'left', 'right', 'front' or 'behind', gap in meters\]/);
  assert.match(dotted, /z: ball has no attach point Hand \(it has body\)/);
  assert.equal(plan.refOf('fox.glb', new Set(['fox.glb'])).id, 'fox.glb', 'a whole id with a dot wins');
});

test('scene plan: loops every clip fits evenly, orbit limits, motion per region, seeded random', () => {
  const have = { a: { clips: [{ name: 'idle', frames: 24, loop: true }, { name: 'odd', frames: 35, loop: true }] }, b: { clips: [{ name: 'look', frames: 36, loop: true }] } };
  assert.equal(plan.loopFrames([{ model: 'a', clip: 'idle' }, { model: 'b', clip: 'look' }], have), 72);
  assert.equal(plan.loopFrames([{ model: 'a', clip: 'odd' }, { model: 'b', clip: 'look' }], have), 36, 'too long a common length: the longest clip');
  assert.equal(plan.loopFrames([{ model: 'a' }], have), 24, 'no clips: two seconds');
  assert.equal(plan.loopFrames([], have, { seconds: 3 }), 36);
  const seams = plan.loopSeams([{ id: 'x', model: 'a', clip: 'odd' }, { id: 'y', model: 'b', clip: 'look' }], have, 36).join();
  assert.match(seams, /x's odd \(35 frames\) doesn't fit the 36-frame loop/); assert.doesNotMatch(seams, /y's/);
  const l = plan.orbitLimits({ azimuth: 0.2, polar: 1.2, distance: 4 }, { yaw: 0.5 });
  assert.deepEqual([l.minAzimuthAngle, l.maxAzimuthAngle], [0.2 - 0.5, 0.2 + 0.5]);
  assert.ok(l.minDistance < 4 && l.maxDistance > 4 && l.minPolarAngle <= 1.2 && l.maxPolarAngle >= 1.2);
  const w = 30, h = 10, a = new Uint8Array(w * h * 4), b = new Uint8Array(w * h * 4);
  b[((9 * w) + 25) * 4] = 200;                               // one bright pixel in the bottom row, right third
  const r = plan.regionStats(a, b, w, h);
  assert.equal(r.right.strong, +(1 / 70).toFixed(5)); assert.equal(r.left.strong, 0); assert.equal(r.top.strong, 0);
  assert.equal(plan.regionStats(a, b, w, h, { topDown: false }).top.strong, +(1 / 90).toFixed(5), 'rows read bottom-up');
  // #17: advice only over the budget, naming the heavy models that are small on screen.
  const ms = [{ id: 'hero', triangles: 90000, screen: 0.5 }, { id: 'tree', triangles: 160000, screen: 0.1 }, { id: 'cup', triangles: 70000, screen: 0.05 }];
  assert.equal(plan.lightenAdvice(ms, 290000), null, 'within the budget: nothing');
  const adv = plan.lightenAdvice(ms, 320000);
  assert.match(adv, /320,000 triangles in all/); assert.match(adv, /tree \(160,000 triangles, 10% of the shot's height\), cup/); assert.doesNotMatch(adv, /hero/);
  assert.match(adv, /lower --detail/);
  assert.match(plan.lightenAdvice([{ id: 'a', triangles: 200000, screen: 0.6 }, { id: 'b', triangles: 150000, screen: 0.4 }], 350000), /Lighten the heaviest: a \(200,000/, 'nothing small on screen: the heaviest');
  const x = plan.seeded('den'), y = plan.seeded('den'), z = plan.seeded('other');
  const xs = [x(), x(), x()];
  assert.deepEqual(xs, [y(), y(), y()]); assert.notDeepEqual(xs, [z(), z(), z()]);
});

test('kit scene.js: sizes, placement, clay unit, the set still, clips with offsets, tick, warnings', async () => {
  const dir = kitDir();
  const ball = { meta: { name: 'ball' }, build: ({ sd, op, piece, root }) => { root.part('body').add(piece(op.intersect(sd.sphere(0, 0.5, 0, 0.5), sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001)), 0xcc9966, { detail: 20, floor: 0 })); } };
  fs.writeFileSync(path.join(dir, 'blob.glb'), (await bake(blob, { height: 0.5 })).glb);
  fs.writeFileSync(path.join(dir, 'ball.glb'), (await bake(ball, { height: 1 })).glb);
  fs.writeFileSync(path.join(dir, 'den.scene.js'), `
    export const meta = { name: 'test-den' };
    export const scene = {
      models: [
        { id: 'table', model: 'ball', height: 0.5, glowLight: { colour: 0xffa050 } },
        { id: 'blob', model: 'blob', on: 'table', clip: 'hop', hero: true, height: 0.2 },
        { id: 'blob2', model: 'blob', at: [0.5, 0.5], clip: 'hop', offset: 0.25, height: 0.2, hero: true },
        { id: 'float', model: 'ball', at: [-0.7, 0.3, 0], height: 0.1 },
        { id: 'far', model: 'ball', at: [40, 0], height: 0.1 },
        { id: 'quiet', model: 'blob', at: [-0.3, 0.3], height: 0.1 },
        { id: 'sunk', model: 'ball', at: [0.12, 0.2, 0], height: 0.15 },
        { id: 'pal', model: 'ball', at: [-0.7, 0.6], height: 0.2, touches: ['pal2'] },
        { id: 'pal2', model: 'ball', at: [-0.62, 0.6], height: 0.2 },
      ],
      room: { back: -0.6, panelling: 0xe6d3b0, rug: 0xa8383a },
    };
    export const ticks = [];
    export function build({ clay, add, THREE }) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), clay(0x888888)); m.name = 'crate'; m.position.set(-2, 0.05, 0); add(m); return { crate: m }; }
    export function tick({ frame, crate }) { ticks.push([frame, !!crate]); }`);
  fs.writeFileSync(path.join(dir, 'run.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { buildScene } from './kit/scene.js';
    import * as mod from './den.scene.js';
    const load = (n) => new Promise((ok, no) => { const b = fs.readFileSync(n + '.glb'); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', ok, no); });
    const w = await buildScene({ mod, load });
    const phoneWorld = await buildScene({ mod, load, phone: true });
    const phonePrints = new Set(); phoneWorld.scene.traverse((o) => { if (o.isMesh && o.material.userData?.clay) phonePrints.add(o.material.userData.clay.uClayPrints.value); });
    const box = (id) => new THREE.Box3().setFromObject(w.models[id]);
    const boils = (id) => { const s = new Set(); w.models[id].traverse((o) => { if (o.isMesh && o.material.userData.clay) s.add(o.material.userData.clay.uClayBoil.value); }); return [...s]; };
    const times = () => w.actors.map((a) => +a.action.time.toFixed(4));
    w.seek(0); const t0 = times(); w.seek(0.5); const t1 = times();
    w.seek(0.5, { poseT: 0 }); const held = [times(), mod.ticks[mod.ticks.length - 1][0]];
    const lights = []; w.scene.traverse((o) => { if (o.isPointLight) lights.push({ i: o.intensity / w.set.key.intensity, y: o.position.y }); });
    const walls = []; w.room.group.traverse((o) => { if (o.isMesh && o.geometry.parameters.height === w.room.height) walls.push(o.position.x); });
    const crate = w.scene.getObjectByName('crate');
    const rep = w.warnings();
    console.log(JSON.stringify({ blobH: box('blob').max.y - box('blob').min.y, blobFoot: box('blob').min.y, tableTop: box('table').max.y,
      blob2Foot: box('blob2').min.y, boilBlob: boils('blob'), boilTable: boils('table'), boilQuiet: boils('quiet'), unit: w.unit, frames: w.frames,
      phonePrints: [...phonePrints], t0, t1, held, lights, walls, roomWidth: w.room.width, ticks: mod.ticks.slice(0, 2), crateBoil: crate.material.userData.clay.uClayBoil.value, crateScale: crate.material.userData.clay.uClayScale.value, rep }));`);
  const r = spawnSync(process.execPath, ['run.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const o = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  assert.ok(o.rep, r.stderr);
  assert.ok(Math.abs(o.blobH - 0.2) < 0.01, `shown at its height (${o.blobH})`);
  assert.ok(Math.abs(o.blobFoot - o.tableTop) < 0.01, `stands on the table (${o.blobFoot} on ${o.tableTop})`);
  assert.ok(o.blob2Foot > 0.005 && o.blob2Foot < 0.02, `stands on the rug, not under it (${o.blob2Foot})`);
  assert.ok(o.boilBlob.every((b) => b > 0), 'the puppet boils');
  assert.deepEqual(o.boilTable, [0], 'the set does not');
  assert.deepEqual(o.boilQuiet, [0], 'a puppet with no clip chosen stands still');
  assert.equal(o.crateBoil, 0, 'clay made in build() does not boil');
  assert.ok(Math.abs(o.crateScale - 4 / o.unit) < 1e-6, 'and is in the scene\'s clay unit');
  assert.equal(o.frames, 12, 'the loop: the hop clip');
  assert.deepEqual(o.phonePrints, [0], 'on phones, no fingerprints anywhere, the room included');
  assert.deepEqual(o.t0, [0, 0.25], 'clips start with their offsets');
  assert.deepEqual(o.t1, [0.5, 0.75]);
  assert.deepEqual(o.ticks, [[0, true], [6, true]], 'tick gets the frame and what build returned');
  assert.deepEqual(o.held, [[0, 0.25], 0], 'the motion check can hold the poses and tick at an earlier frame');
  assert.equal(o.lights.length, 1);
  assert.ok(Math.abs(o.lights[0].i / (0.3 * 0.5 * 0.5) - 1) < 0.05, `a glow light is 0.3 of the key one model-height away (${o.lights[0].i})`);
  assert.equal(o.walls.length, 3, 'a back wall and two side walls');
  assert.ok(o.roomWidth >= 6);
  const warn = o.rep.warnings.join('\n');
  assert.match(warn, /float floats/);
  assert.match(warn, /far is outside the framed shot/);
  assert.match(warn, /quiet has moves \(hop, nod\) but no clip/);
  assert.match(warn, /sunk passes into table/, 'a model sunk into another by mistake');
  assert.doesNotMatch(warn, /pal2? passes into pal/, 'two that touch on purpose (holding hands)');
  assert.doesNotMatch(warn, /blob passes|passes into blob|blob2|quiet passes|float passes/, 'standing on it is on purpose; apart is apart');
  assert.doesNotMatch(warn, /blob floats/, warn);
});

test('bending limbs: a skinned chain along the part, weights from distance, children follow (#2)', async () => {
  const dir = kitDir();
  const beast = { meta: { name: 'beast' }, build: ({ sd, op, piece, root }) => {
    const body = root.part('body');
    body.add(piece(op.intersect(sd.ellipsoid(0, 0.3, 0, 0.25, 0.3, 0.25), sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001)), 0x8a6a4a, { detail: 30, floor: 0 }));
    const tail = body.part('tail', { at: [0, 0.3, -0.22] }).bend({ bones: 3 });
    tail.add(piece(sd.capsule([0, 0.3, -0.22], [0, 0.3, -0.82], 0.05, 0.03), 0x8a6a4a, { detail: 60 }));
    tail.attach('TailTip', [0, 0.3, -0.8]);
    return { poses: { curl: { tail: { bend: [1.2, 0, 0] } }, elbow: { tail: { bend: [[0, 0, 0], [1.4, 0, 0]] } } },
      clips: { curl: { loop: false, keys: [[0, 'rest'], [4, 'curl']] }, elbow: { loop: false, keys: [[0, 'rest'], [4, 'elbow']] } } };
  } };
  const { glb, info } = await bake(beast, { height: 0.5 });
  assert.deepEqual(info.warnings, []);
  fs.writeFileSync(path.join(dir, 'beast.glb'), glb);
  fs.writeFileSync(path.join(dir, 'bend.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
    import { applyClay, boundsNow } from './kit/clay.js';
    const b = fs.readFileSync('beast.glb');
    new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', (g) => {
      let tail = null; g.scene.traverse((o) => { if (o.isSkinnedMesh) tail = o; });
      const w = tail.geometry.attributes.skinWeight, idx = tail.geometry.attributes.skinIndex;
      let sumOk = true; for (let i = 0; i < w.count; i++) { const s = w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i); if (Math.abs(s - 1) > 1e-4) sumOk = false; }
      const pos = tail.geometry.attributes.position;
      let tip = 0, root = 0; for (let i = 0; i < pos.count; i++) { if (pos.getZ(i) < pos.getZ(tip)) tip = i; if (Math.abs(pos.getZ(i)) + Math.abs(pos.getY(i)) < Math.abs(pos.getZ(root)) + Math.abs(pos.getY(root))) root = i; }
      const at = (i) => { g.scene.updateMatrixWorld(true); const v = new THREE.Vector3().fromBufferAttribute(pos, i); tail.applyBoneTransform(i, v); return v.applyMatrix4(tail.matrixWorld); };
      const socket = () => { g.scene.updateMatrixWorld(true); return g.scene.getObjectByName('TailTip').getWorldPosition(new THREE.Vector3()); };
      const restTip = at(tip), restRoot = at(root), restSock = socket();
      const mixer = new THREE.AnimationMixer(g.scene), play = (n) => { mixer.stopAllAction(); const a = mixer.clipAction(g.animations.find((c) => c.name === n)); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); mixer.setTime(10); };
      play('curl'); const curlTip = at(tip), curlRoot = at(root), curlSock = socket();
      const curlTop = boundsNow(g.scene).max.y, restTop = (mixer.stopAllAction(), mixer.setTime(0), boundsNow(g.scene).max.y); play('curl');
      play('elbow'); const elbowTip = at(tip);
      // No crease: points in the same ring round the tail (it runs along -z from its pivot) have the same
      // blended bone number (sum of weight x bone); the old weights jumped by 0.05 at the segments' middles.
      const order = [...Array(pos.count).keys()].sort((a, c) => pos.getZ(c) - pos.getZ(a));
      const e = (i) => w.getX(i) * idx.getX(i) + w.getY(i) * idx.getY(i) + w.getZ(i) * idx.getZ(i) + w.getW(i) * idx.getW(i);
      let worst = 0;
      for (let k = 1; k < order.length; k++) if (Math.abs(pos.getZ(order[k]) - pos.getZ(order[k - 1])) < 0.002) worst = Math.max(worst, Math.abs(e(order[k]) - e(order[k - 1])));
      const copy = SkeletonUtils.clone(g.scene); applyClay(copy); let clayed = false; copy.traverse((o) => { if (o.isSkinnedMesh && o.material.userData.clay && o.customDepthMaterial) clayed = true; });
      console.log(JSON.stringify({ skinned: !!tail, bones: tail.skeleton.bones.length, sumOk, maxBones: Math.max(...Array.from({ length: idx.count }, (_, i) => (w.getZ(i) > 0) + (w.getW(i) > 0))),
        tipMoved: curlTip.distanceTo(restTip), rootMoved: curlRoot.distanceTo(restRoot), sockMoved: curlSock.distanceTo(restSock), elbowTip: elbowTip.distanceTo(restTip), worst, clayed, curlTop, restTop }));
    }, (e) => console.log(JSON.stringify({ error: String(e) })));`);
  const r = spawnSync(process.execPath, ['bend.mjs'], { cwd: dir, encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  const o = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  assert.equal(o.skinned, true, r.stderr + r.stdout);
  assert.equal(o.bones, 3);
  assert.ok(o.sumOk, 'weights sum to 1');
  assert.equal(o.maxBones, 0, 'two bones at most per vertex');
  assert.ok(o.tipMoved > 0.1, `the tip moves (${o.tipMoved})`);
  assert.ok(o.rootMoved < 0.02, `the root stays (${o.rootMoved})`);
  assert.ok(o.sockMoved > 0.1, `a child on the bend follows it (${o.sockMoved})`);
  assert.ok(o.elbowTip > 0.05, `a per-bone bend (an elbow) moves the tip (${o.elbowTip})`);
  assert.ok(o.clayed, 'a copy (SkeletonUtils.clone) takes clay, with a boiling shadow');
  assert.ok(o.curlTop > o.restTop + 0.01, `a bent pose is measured as posed, not as at rest (${o.restTop} -> ${o.curlTop})`);
  assert.ok(o.worst < 0.03, `no crease: points in one ring round the limb blend alike (worst step ${o.worst.toFixed(3)} of a bone)`);
  const forgot = { ...beast, build: (k) => { const r = beast.build(k); k.root.all().forEach((p) => { delete p.bendBones; }); return r; } };
  assert.match((await bake(forgot)).info.warnings.join('\n'), /pose curl bends tail, which can't bend: make it with \.bend\(\{ bones \}\)/);
});

test('scenes: glass and water, volumes, attach points and beside (#16)', async () => {
  const dir = kitDir();
  const tank = { meta: { name: 'tank' }, build: ({ sd, op, piece, root }) => {
    const b = root.part('body');
    b.add(piece(op.carve(0.004, sd.box(0, 0.3, 0, 0.4, 0.3, 0.25, 0.01), sd.box(0, 0.35, 0, 0.35, 0.3, 0.2, 0.01)), 0xcfe8f0, { glass: true, detail: 45, floor: 0 }));
    b.add(piece(sd.box(0, 0.27, 0, 0.34, 0.2, 0.19, 0.01), 0x6aa0c0, { water: true, detail: 40 }));
    b.add(piece(sd.box(0, 0.07, 0, 0.34, 0.03, 0.19, 0.01), 0x887766, { detail: 80, floor: 0 }));
    b.volume('water', [-0.34, 0.1, -0.19, 0.34, 0.47, 0.19]);
  } };
  const fish = { meta: { name: 'fish', floats: true }, build: ({ sd, piece, root }) => { root.part('body').add(piece(sd.ellipsoid(0, 0.5, 0, 0.3, 0.15, 0.1), 0xd06040, { detail: 40 })); } };
  const ball = { meta: { name: 'ball' }, build: ({ sd, op, piece, root }) => { root.part('body').add(piece(op.intersect(sd.sphere(0, 0.5, 0, 0.5), sd.box(0, 0.6, 0, 1, 0.6, 1, 0.001)), 0xcc9966, { detail: 24, floor: 0 })); } };
  const t = await bake(tank, { height: 0.4 });
  assert.deepEqual(t.info.warnings, [], 'thin glass is fine at 2 cells');
  assert.deepEqual(t.info.volumes, { water: { part: 'body', box: [-0.34, 0.1, -0.19, 0.34, 0.47, 0.19] } });
  const { json } = readGlb(t.glb);
  const glassMat = json.materials.find((m) => m.extras.claygen.glass), waterMat = json.materials.find((m) => m.extras.claygen.water);
  assert.equal(glassMat.alphaMode, 'BLEND'); assert.equal(glassMat.pbrMetallicRoughness.baseColorFactor[3], 0.18);
  assert.equal(waterMat.pbrMetallicRoughness.baseColorFactor[3], 0.35);
  fs.writeFileSync(path.join(dir, 'tank.glb'), t.glb);
  fs.writeFileSync(path.join(dir, 'fish.glb'), (await bake(fish, { height: 0.08 })).glb);
  fs.writeFileSync(path.join(dir, 'ball.glb'), (await bake(ball, { height: 0.2 })).glb);
  fs.writeFileSync(path.join(dir, 'blob.glb'), (await bake(blob, { height: 0.3 })).glb);
  fs.writeFileSync(path.join(dir, 'tank.scene.js'), `
    export const meta = { name: 'tank-test' };
    export const scene = { light: 'cozy-night', models: [
      { id: 'tank', model: 'tank' },
      { id: 'fish', model: 'fish', in: 'tank.water', at: [0.05, 0.1, 0] },
      { id: 'pebble', model: 'ball', in: 'tank.water', height: 0.05 },
      { id: 'ball', model: 'ball', beside: ['tank', 'left', 0.03] },
      { id: 'blob', model: 'blob', beside: ['tank', 'right'] },
      { id: 'hat', model: 'ball', on: 'blob.HeadTop', height: 0.05 },
      { id: 'tank2', model: 'tank', at: [1.2, 0] },
    ] };
    export const seen = {};
    export function build({ volumes }) { seen.volumes = volumes; }`);
  fs.writeFileSync(path.join(dir, 'run.mjs'), `
    import fs from 'node:fs';
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { buildScene } from './kit/scene.js';
    import { LIGHTS } from './kit/clay.js';
    import { clayLens } from './kit/lens.js';
    import * as mod from './tank.scene.js';
    const load = (n) => new Promise((ok, no) => { const b = fs.readFileSync(n + '.glb'); new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', ok, no); });
    const w = await buildScene({ mod, load });
    const box = (id) => new THREE.Box3().setFromObject(w.models[id]);
    const tank = box('tank'), fishC = box('fish').getCenter(new THREE.Vector3());
    const water = mod.seen.volumes['tank.water'];
    const host = w.models.tank.children[0].children[0], lo = host.localToWorld(new THREE.Vector3(...water.min)), hi = host.localToWorld(new THREE.Vector3(...water.max));
    const clear = []; w.models.tank.traverse((o) => { if (o.isMesh && o.material.userData.clear) clear.push({ kind: o.material.userData.clear, transparent: o.material.transparent, shadow: o.castShadow, order: o.renderOrder, depth: !!o.customDepthMaterial, clay: !!o.material.userData.clay }); });
    const hat = w.models.hat, anchor = w.models.blob.getObjectByName('HeadTop');
    // lens.track: the focus follows a point (a fake renderer: nothing is drawn).
    const renderer = { getSize: (v) => v.set(320, 180), getPixelRatio: () => 1, capabilities: { isWebGL2: true }, extensions: { has: () => true }, setRenderTarget() {}, render() {}, clear() {}, getRenderTarget: () => null };
    const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100); cam.position.set(0, 0, 5); cam.lookAt(0, 0, 0);
    const lens = clayLens(renderer, new THREE.Scene(), cam, {}); lens.track(new THREE.Vector3(0, 1, 0)); try { lens.render(0); } catch {}
    const focus = lens.composer.passes[1].uniforms.uFocus.value;
    console.log(JSON.stringify({ dbg: { fishC, lo, hi }, rep: w.warnings(), fishIn: fishC.x > lo.x && fishC.x < hi.x && fishC.y > lo.y && fishC.y < hi.y && fishC.z > lo.z && fishC.z < hi.z,
      pebbleFloor: box('pebble').min.y - lo.y, ballGap: tank.min.x - box('ball').max.x, ballFloor: box('ball').min.y - tank.min.y, blobGap: box('blob').min.x - tank.max.x,
      tank2Kids: (() => { let n = 0; w.models.tank2.traverse((o) => { if (o.name === 'fish' || o.name === 'pebble') n++; }); return n; })(), hatParent: hat.parent === anchor, hatFeet: box('hat').min.y - anchor.getWorldPosition(new THREE.Vector3()).y, clear, presets: process.env.LIGHT_NAMES.split(',').every((n) => !!LIGHTS[n]), focus }));`);
  // Every light the help offers exists in the kit.
  const lightNames = cli(['--help']).stdout.match(/--light <preset>\s+(.*)/)[1].replace(' or ', ', ').split(', ').map((x) => x.trim());
  const r = spawnSync(process.execPath, ['run.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, LIGHT_NAMES: lightNames.join(',') } });
  fs.rmSync(dir, { recursive: true, force: true });
  const o = JSON.parse(r.stdout.trim().split('\n').pop() || '{}');
  assert.ok(o.rep, r.stderr);
  assert.equal(lightNames.length, 8, lightNames.join());
  assert.ok(o.fishIn, `the fish is inside the tank's water ${JSON.stringify(o.dbg)}`);
  assert.ok(Math.abs(o.pebbleFloor) < 0.006, `a model that doesn't float sits on the volume's floor (${o.pebbleFloor})`);
  assert.ok(Math.abs(o.ballGap - 0.03) < 0.005, `beside, with its gap (${o.ballGap})`);
  assert.ok(Math.abs(o.ballFloor) < 0.005, 'at the same level');
  assert.ok(Math.abs(o.blobGap - 0.02) < 0.005, `the default gap (${o.blobGap})`);
  assert.equal(o.hatParent, true, 'on an attach point: it hangs from it, so it moves with it');
  assert.equal(o.tank2Kids, 0, 'a second copy of a model doesn\'t carry what was put in the first');
  assert.ok(Math.abs(o.hatFeet) < 0.005, `its feet on the point (${o.hatFeet})`);
  assert.deepEqual(o.clear.map((c) => c.kind).sort(), ['glass', 'water']);
  for (const c of o.clear) { assert.ok(c.transparent && !c.shadow && !c.depth && !c.clay, JSON.stringify(c)); assert.equal(c.order, c.kind === 'glass' ? 2 : 1); }
  assert.equal(o.presets, true);
  assert.ok(Math.abs(o.focus - (0.5 + 0.5 * (1 / (5 * Math.tan(Math.PI / 12))))) < 0.02, `lens.track sets the focus (${o.focus})`);
  assert.doesNotMatch(o.rep.warnings.join('\n'), /passes into|floats|outside/, o.rep.warnings.join('\n'));
});

test('CLI scene: checks, dry run, the folder, --embed, and never writes over another folder', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'models/blob'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'models/blob/blob.glb'), (await bake(blob, { height: 0.2 })).glb);
  fs.writeFileSync(path.join(dir, 'models/blob/claygen.json'), JSON.stringify({ name: 'blob', height: 0.2, clips: [{ name: 'hop', frames: 12, loop: true }, { name: 'nod', frames: 5, loop: false }] }));
  fs.writeFileSync(path.join(dir, 'den.scene.js'), "export const meta = { name: 'Den <1>', title: 'Den & <1>' };\nexport const scene = { models: [{ model: 'blob', clip: 'hop', hero: true }] };\n");
  fs.writeFileSync(path.join(dir, 'bad.scene.js'), "export const meta = { name: 'bad' };\nexport const scene = { models: [{ model: 'frog' }, { model: 'blob', clip: 'swim' }] };\n");
  const bad = cli(['scene', 'bad.scene.js', '--dir', 'models'], dir);
  assert.equal(bad.json.success, false);
  assert.match(bad.json.error, /no model called frog \(make it first/); assert.match(bad.json.error, /no clip swim/);
  const dry = cli(['scene', 'den.scene.js', '--dir', 'models', '--dry-run'], dir);
  assert.equal(dry.json.success, true, dry.stdout + dry.stderr);
  assert.equal(dry.json.frames, 12); assert.equal(dry.json.out, path.join(dir, 'scenes/den-1'));
  assert.ok(!fs.existsSync(path.join(dir, 'scenes')), 'a dry run writes nothing');
  const made = cli(['scene', 'den.scene.js', '--dir', 'models', '--no-render'], dir);
  assert.equal(made.json.success, true, made.stdout + made.stderr);
  const out = path.join(dir, 'scenes/den-1'), html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /<title>Den &amp; &lt;1&gt;<\/title>/, 'the title is escaped');
  const map = JSON.parse(html.match(/<script type="importmap">(.*?)<\/script>/s)[1]).imports;
  for (const f of [map.three, map['three/addons/'] + 'controls/OrbitControls.js', './vendor/claygen/kit/scene.js', './vendor/claygen/kit/scene-plan.js', './scene.js', './models/blob.glb']) assert.ok(fs.existsSync(path.join(out, f)), `the folder has ${f}`);
  assert.deepEqual(JSON.parse(html.match(/id="config">(.*?)<\/script>/s)[1]), { files: { blob: 'models/blob.glb' }, seconds: null });
  const rec = JSON.parse(fs.readFileSync(path.join(out, 'claygen-scene.json'), 'utf8'));
  assert.equal(rec.models[0].clip, 'hop'); assert.ok(!JSON.stringify(rec).includes(dir), 'no private paths in the record');
  const emb = cli(['scene', 'den.scene.js', '--dir', 'models', '--no-render', '--embed'], dir);
  assert.equal(emb.json.success, true, emb.stdout);
  assert.ok(!fs.existsSync(path.join(out, 'models/blob.glb')), 'remade: the old model file is gone');
  const j = JSON.parse(fs.readFileSync(path.join(out, 'models/blob.glb.json'), 'utf8'));
  assert.ok(Buffer.from(j.glb, 'base64').equals(fs.readFileSync(path.join(dir, 'models/blob/blob.glb'))), 'the embedded model is the same bytes');
  fs.mkdirSync(path.join(dir, 'other')); fs.copyFileSync(path.join(dir, 'models/blob/blob.glb'), path.join(dir, 'other/blob.glb'));
  fs.writeFileSync(path.join(dir, 'two.scene.js'), "export const meta = { name: 'two', title: 'A $& B' };\nexport const scene = { models: [{ model: 'blob' }, { id: 'b2', model: 'other/blob.glb' }] };\n");
  const two = cli(['scene', 'two.scene.js', '--dir', 'models', '--no-render'], dir);
  assert.equal(two.json.success, true, two.stdout);
  const thtml = fs.readFileSync(path.join(dir, 'scenes/two/index.html'), 'utf8');
  assert.deepEqual(JSON.parse(thtml.match(/id="config">(.*?)<\/script>/s)[1]).files, { blob: 'models/blob.glb', 'other/blob.glb': 'models/blob-2.glb' }, 'two files called blob each keep their own');
  assert.match(thtml, /<title>A \$&amp; B<\/title>/, 'a $ in the title stays as written');
  fs.mkdirSync(path.join(dir, 'mine')); fs.writeFileSync(path.join(dir, 'mine/notes.txt'), 'mine');
  const clash = cli(['scene', 'den.scene.js', '--dir', 'models', '--no-render', '--out', 'mine'], dir);
  assert.match(clash.json.error, /already has other things in it/);
  fs.rmSync(dir, { recursive: true, force: true });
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

test('CLI view: serves the viewer and the model on this computer until stopped (#3)', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'm/blob'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'm/blob/blob.glb'), (await bake(blob, { height: 0.3 })).glb);
  const dry = cli(['view', 'blob', '--dir', 'm', '--port', '8799', '--dry-run'], dir);
  assert.match(dry.json.url, /^http:\/\/127\.0\.0\.1:8799\/viewer\/view\.html\?glb=\/model\.glb/);
  const { spawn } = await import('node:child_process');
  const p = spawn(process.execPath, [CLI, 'view', 'blob', '--dir', 'm', '--port', '8799'], { cwd: dir });
  const line = await new Promise((ok) => { let out = ''; p.stdout.on('data', (d) => { out += d; if (out.includes('\n')) ok(out.split('\n')[0]); }); });
  const j = JSON.parse(line);
  assert.equal(j.success, true);
  const page = await fetch(j.url), model = await fetch('http://127.0.0.1:8799/model.glb');
  assert.equal(page.status, 200); assert.match(await page.text(), /window\.claygenView/);
  assert.equal(model.status, 200);
  const exited = new Promise((ok) => p.on('exit', ok));
  p.kill('SIGTERM');
  await exited;
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI make: a model that imports a shared helper keeps it in source/, and remakes from there', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'clay/lib'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'clay/lib/body.js'), "export const R = 0.3;\n");
  fs.writeFileSync(path.join(dir, 'clay/shape.js'), "import { R } from './lib/body.js';\nexport function body({ sd, piece, root }) { root.part('body').add(piece(sd.sphere(0, R, 0, R), 0xc6914c, { seed: 1, detail: 30, floor: 0 })); }\n");
  fs.writeFileSync(path.join(dir, 'clay/ball.model.js'), "import { body } from './shape.js';\nexport const meta = { name: 'ball' };\nexport function build(t) { body(t); return {}; }\n");
  const a = cli(['make', 'clay/ball.model.js', '--dir', 'out', '--no-preview'], dir);
  assert.equal(a.json.success, true, a.stdout + a.stderr);
  assert.deepEqual(a.json.warnings, []);
  for (const f of ['ball.model.js', 'shape.js', 'lib/body.js']) assert.ok(fs.existsSync(path.join(dir, 'out/ball/source', f)), f);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, 'out/ball/claygen.json'), 'utf8'));
  assert.equal(rec.model.imports.length, 2); assert.ok(rec.model.imports.every((i) => i.sha1));
  const again = cli(['make', 'out/ball/source/ball.model.js', '--dir', 'out2', '--no-preview'], dir);
  assert.equal(again.json.success, true, again.stdout + again.stderr);
  // A helper outside the model's folder can't be kept: it says so.
  fs.writeFileSync(path.join(dir, 'clay/lib/up.model.js'), "import { body } from '../shape.js';\nexport const meta = { name: 'up' };\nexport function build(t) { body(t); return {}; }\n");
  const up = cli(['make', 'clay/lib/up.model.js', '--dir', 'out', '--no-preview'], dir);
  assert.equal(up.json.success, true, up.stdout + up.stderr);
  assert.ok(up.json.warnings.some((w) => /outside the model's folder/.test(w)), JSON.stringify(up.json.warnings));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI sprites: options are checked, a dry run says what it would write (gamegen#63)', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'm/blob'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'm/blob/blob.glb'), (await bake(blob, { height: 0.3 })).glb);
  const dry = cli(['sprites', 'blob', '--dir', 'm', '--angle', 'top', '--dirs', '4', '--size', '128', '--no-shadow', '--dry-run'], dir);
  assert.equal(dry.json.success, true, dry.stdout);
  assert.deepEqual([dry.json.angle, dry.json.dirs, dry.json.size, dry.json.shadow], ['top', 4, 128, false]);
  assert.match(dry.json.out, /m[\\/]blob[\\/]sprites$/);
  assert.match(cli(['sprites', 'blob', '--dir', 'm', '--angle', 'below', '--dry-run'], dir).json.error, /--angle is side, three-quarter or top/);
  assert.match(cli(['sprites', 'blob', '--dir', 'm', '--dirs', '3', '--dry-run'], dir).json.error, /--dirs is 1, 4 or 8/);
  assert.match(cli(['sprites', 'blob', '--dir', 'm', '--size', 'hd', '--dry-run'], dir).json.error, /frame height in pixels/);
  const page = fs.readFileSync(path.join(SKILL, 'viewer/sprites.html'), 'utf8');
  assert.match(page, /alpha: true/); assert.match(page, /OrthographicCamera/); assert.match(page, /ShadowMaterial/);
  assert.match(page, /un-premultiplied/, 'edges carry no dark fringe');
  assert.match(page, /set\.key\.castShadow = false/, 'the key stays where the set puts it, as on the sheet');
  assert.match(page, /new THREE\.DirectionalLight\(0xffffff, 0\)/, 'the contact shadow comes from a light that adds no light');
  assert.doesNotMatch(page, /set\.key\.position\.set/, 'the key is not moved overhead');
  assert.match(page, /o\.getVertexPosition\(i, v\); vb\.expandByPoint\(v\.applyMatrix4\(m\)\)/, 'the frame is measured from the posed points, seen through the camera');
  assert.match(page, /res\.heightPx = Math\.round\(H \/ \(top - bottom\)\)/, 'the JSON says how many pixels the model\'s height takes');
  const src = fs.readFileSync(path.join(SKILL, 'claygen.cjs'), 'utf8');
  assert.match(src, /height: state\.height, heightPx: state\.heightPx/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sprites: attach points in pixels from the anchor, per clip, direction and frame (#24)', async () => {
  const { pixelOf, fromAnchor } = await import(pathToFileURL(path.join(SKILL, 'viewer/sprite-points.js')).href);
  const box = { left: -0.5, right: 0.5, top: 1.1, bottom: -0.1 }, frame = [100, 120];
  const anchor = pixelOf([0, 0], box, frame).map(Math.round);
  assert.deepEqual(anchor, [50, 110], 'the feet: the floor point under the origin');
  assert.deepEqual(pixelOf([-0.5, 1.1], box, frame), [0, 0], 'the box\'s top left is the frame\'s');
  assert.deepEqual(fromAnchor(pixelOf([0.25, 0.5], box, frame), anchor), [25, -50], 'right of and above the feet: +dx, -dy');
  const page = fs.readFileSync(path.join(SKILL, 'viewer/sprites.html'), 'utf8');
  assert.match(page, /import \{ pixelOf, fromAnchor, .*\} from '\.\/sprite-points\.js'/);
  assert.match(page, /const anchor = pixelOf\(\[feet\.x, feet\.y\]/, 'points and the anchor use one projection');
  assert.match(page, /o\.getWorldPosition\(new THREE\.Vector3\(\)\)\.applyMatrix4\(inv\)/, 'measured as posed, for each frame and direction');
  const src = fs.readFileSync(path.join(SKILL, 'claygen.cjs'), 'utf8');
  assert.match(src, /t\.info\.parts\.filter\(\(p\) => p\.attach\)/, 'the attach points come from claygen.json');
  assert.match(src, /state\.attach && state\.attach\[c\.name\] \? \{ attach: state\.attach\[c\.name\] \} : \{\}/, 'a model with none writes nothing new');
  const rt = fs.readFileSync(path.join(SKILL, 'references/runtime.md'), 'utf8');
  assert.match(rt, /\*\*Attach points\*\*/); assert.match(rt, /uses `-dx`/);
});

test('sprites: the box round what shows, per clip and direction (#23)', async () => {
  const { opaqueBox, bothBoxes } = await import(pathToFileURL(path.join(SKILL, 'viewer/sprite-points.js')).href);
  const W = 8, H = 6, data = new Uint8ClampedArray(W * H * 4), put = (x, y, a) => { data[(y * W + x) * 4 + 3] = a; };
  assert.equal(opaqueBox(data, W, H), null, 'nothing shows');
  put(2, 1, 255); put(5, 4, 200); put(0, 5, 82); put(7, 0, 120); // the last two: a shadow, a faint edge
  assert.deepEqual(opaqueBox(data, W, H), [2, 1, 6, 5], 'x1 and y1 are just past the last pixel');
  put(7, 5, 255); assert.deepEqual(opaqueBox(data, W, H), [2, 1, 8, 6], 'up to the frame\'s edge');
  assert.deepEqual(bothBoxes([2, 1, 6, 5], [1, 3, 4, 6]), [1, 1, 6, 6]);
  assert.deepEqual([bothBoxes(null, [1, 2, 3, 4]), bothBoxes([1, 2, 3, 4], null), bothBoxes(null, null)], [[1, 2, 3, 4], [1, 2, 3, 4], null]);
  const page = fs.readFileSync(path.join(SKILL, 'viewer/sprites.html'), 'utf8');
  assert.match(page, /opacity: 0\.32/, 'the shadow is a third solid, under the half that counts');
  assert.match(page, /opaque = bothBoxes\(opaque, shoot\(clip, f, turn, f \* W\)\)/, 'over every frame of the strip');
  const src = fs.readFileSync(path.join(SKILL, 'claygen.cjs'), 'utf8');
  assert.match(src, /opaque: Object\.values\(opaque\[c\.name\]\)\.reduce\(bothBoxes, null\)/, 'over every direction');
  assert.match(src, /dirs > 1 \? \{ opaqueByDirection: opaque\[c\.name\] \}/);
});

test('sd.cylinder lies along x or z when asked (#23)', () => {
  const up = sd.cylinder(0.1, 0.2, 0.3, 0.1, 0.4, 0.02), z = sd.cylinder(0.1, 0.2, 0.3, 0.1, 0.4, 0.02, 'z'), x = sd.cylinder(0.1, 0.2, 0.3, 0.1, 0.4, 0.02, 'x');
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} vs ${b}`));
  for (const [a, b] of [[0, 0], [0.05, 0.39], [0.12, 0.1], [0.02, 0.5]]) {
    const d = up(0.1 + a, 0.2 + b, 0.3); near([z(0.1 + a, 0.2, 0.3 + b), x(0.1 + b, 0.2 + a, 0.3)], [d, d]);
  }
  near(z.box, [0, 0.1, -0.1, 0.2, 0.3, 0.7]); near(x.box, [-0.3, 0.1, 0.2, 0.5, 0.3, 0.4]);
  assert.throws(() => sd.cylinder(0, 0, 0, 1, 1, 0.1, 'up'), /axis is/);
});

test('meters(): a prop written at its real size is the same clay as one in puppet units (#23)', async () => {
  // One prop twice: in puppet units with --height, and in meters (0.4 m to a unit), with every kind of length.
  const make = (tk, k) => {
    const { sd, op, piece, bead, root, onSurface, walkCycle } = tk, D = 1 / k;
    const body = root.part('body', { at: [0, 0.1 * k, 0] });
    const ball = sd.ellipsoid(0, 0.4 * k, 0, 0.3 * k, 0.4 * k, 0.3 * k);
    body.add(piece(ball, 0xc6914c, { seed: 3, detail: 40 * D, floor: 0.06 * k }), piece(op.skin(ball, sd.sphere(0, 0.4 * k, 0.3 * k, 0.2 * k)), 0xdcbb88, { seed: 4, detail: 60 * D }),
      piece(sd.cylinder(0, 0.85 * k, 0, 0.1 * k, 0.05 * k), 0x884422, { seed: 5 }), piece(sd.box(0, 0.95 * k, 0, 0.1 * k, 0.05 * k, 0.1 * k), 0x884422, { seed: 6 }),
      bead(onSurface(ball, [0, 0.4 * k, 0], [0.2, 0.3, 1], 0.01 * k), 0.03 * k));
    body.attach('Top', [0, k, 0]); body.volume('inside', [-0.1 * k, 0.2 * k, -0.1 * k, 0.1 * k, 0.5 * k, 0.1 * k]);
    const walk = walkCycle({ legs: ['body', 'body'], arms: ['body', 'body'] });
    return { poses: { ...walk.poses, up: { body: { move: [0, 0.2 * k, 0], turn: [0.1, 0, 0] } } }, clips: { walk: walk.clip, hop: { loop: true, keys: [[0, 'rest'], [3, 'up'], [6, 'rest']] } } };
  };
  const units = await bake({ build: (tk) => make(tk, 1) }, { name: 'x' });
  const meters = await bake({ build: (tk) => make(tk.meters(0.4), 0.4) }, { name: 'x' });
  const a = readGlb(units.glb), b = readGlb(meters.glb);
  assert.deepEqual(b.json.nodes[0].scale, [0.4, 0.4, 0.4], 'it bakes at its real size');
  assert.equal(meters.info.triangles, units.info.triangles, 'the same detail over the whole');
  const near = (x, y, what) => { assert.equal(x.length, y.length, what); x.forEach((v, i) => assert.ok(Math.abs(v - y[i]) < 1e-4, `${what}: ${v} vs ${y[i]}`)); };
  near([meters.info.size.width, meters.info.size.height, meters.info.size.depth], [units.info.size.width, units.info.size.height, units.info.size.depth].map((v) => v * 0.4), 'size');
  a.json.meshes.forEach((m, i) => m.primitives.forEach((p, j) => {
    const q = b.json.meshes[i].primitives[j], A = a.json.accessors[p.attributes.POSITION], B = b.json.accessors[q.attributes.POSITION];
    near(B.min, A.min, `mesh ${i}.${j} min`); near(B.max, A.max, `mesh ${i}.${j} max`);
  }));
  a.json.nodes.slice(1).forEach((n, i) => { if (n.translation) near(b.json.nodes[i + 1].translation, n.translation, n.name); });
  // Everything else in the file too: colours, normals, and every clip's moves and turns.
  const numbers = (g, i) => {
    const c = g.json.accessors[i], v = g.json.bufferViews[c.bufferView], T = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[c.componentType];
    const n = c.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[c.type], at = (v.byteOffset || 0) + (c.byteOffset || 0);
    return [...new T(g.bin.buffer.slice(g.bin.byteOffset + at, g.bin.byteOffset + at + n * T.BYTES_PER_ELEMENT))];
  };
  assert.ok(a.json.animations.length === 2 && b.json.accessors.length === a.json.accessors.length);
  a.json.accessors.forEach((c, i) => near(numbers(b, i), numbers(a, i), `accessor ${i}`));
  near(b.json.scenes[0].extras.claygen.volumes.inside.box, a.json.scenes[0].extras.claygen.volumes.inside.box, 'volume');
  assert.deepEqual(meters.info.parts.find((p) => p.name === 'Top').pivot, [0, 0.4, 0], 'the record is in meters');
  // Told to be another height, it is; two sizes, or none, are refused.
  assert.ok(Math.abs((await bake({ build: (tk) => make(tk.meters(0.4), 0.4) }, { height: 1 })).info.height - 1) < 1e-3);
  for (const first of [1.5, 1]) await assert.rejects(bake({ build: (tk) => { tk.meters(first); tk.meters(0.2); return {}; } }), /called twice/);
  // Warnings speak in meters: a 10 cm ball whose underside is 15 cm up.
  const high = await bake({ build: (tk) => { const m = tk.meters(0.2); m.root.part('ball').add(m.piece(m.sd.sphere(0, 0.2, 0, 0.05), 0x884422, { detail: 300, lumps: 0, dents: 0 })); return {}; } });
  assert.match(high.info.warnings.join('; '), /it floats 0\.1(4|5)\d above the floor/);
  await assert.rejects(bake({ build: (tk) => { tk.meters(); return {}; } }), /how big the model is/);
});

// A puppet of a body and two legs in shoes, sculpted off the shape a walk helper might assume.
const walker = (opts, legs = [[1, 'legL', 0.3], [-1, 'legR', 0.3]], feet = false) => (tk) => {
  const { sd, piece, root, walkCycle } = tk, body = root.part('body');
  body.add(piece(sd.ellipsoid(0, 0.6, 0, 0.2, 0.32, 0.2), 0x884422, { detail: 24 }));
  for (const [s, n, h, z = 0] of legs) {
    const leg = body.part(n, { at: [s * 0.1, h, z] }); leg.add(piece(sd.capsule([s * 0.1, h, z], [s * 0.1, 0.1, z], 0.05), 0xcc8866, { detail: 40, lumps: 0, dents: 0 }));
    const foot = feet ? leg.part(n.replace('leg', 'foot'), { at: [s * 0.1, 0.1, z] }) : leg;
    foot.add(piece(sd.ellipsoid(s * 0.1, 0.05, z + 0.04, 0.06, 0.06, 0.12), 0x3344aa, { detail: 50, lumps: 0, dents: 0, floor: 0 }));
  }
  const w = walkCycle(opts); return { poses: w.poses, clips: { go: w.clip } };
};
// What each leg's lowest points do in the finished file, frame by frame: how high the lowest is, and how far
// the one that's down strays from the ground going by at stride / frames.
const footing = (glb, legNames) => {
  const { json, bin } = readGlb(glb), clip = json.animations[0], { frames, stride } = clip.extras;
  const acc = (i) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0); return new Float32Array(bin.buffer.slice(at, at + a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type] * 4)); };
  const parent = []; json.nodes.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));
  const world = (f, i, p) => {
    for (let k = i; k != null; k = parent[k]) {
      const n = json.nodes[k], at = { translation: n.translation || [0, 0, 0], rotation: n.rotation || [0, 0, 0, 1], scale: n.scale || [1, 1, 1] };
      for (const c of clip.channels) if (c.target.node === k) { const w = c.target.path === 'rotation' ? 4 : 3; at[c.target.path] = acc(clip.samplers[c.sampler].output).subarray(f * w, f * w + w); }
      const [x, y, z, w] = at.rotation, v = p.map((q, j) => q * at.scale[j]), t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
      p = [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]].map((q, j) => q + at.translation[j]);
    }
    return p;
  };
  return { frames, stride, legs: legNames.map((name) => {
    const pts = []; json.nodes.forEach((n, i) => { let k = i; while (k != null && json.nodes[k].name !== name) k = parent[k]; if (k == null || n.mesh == null) return;
      for (const p of json.meshes[n.mesh].primitives) { const a = acc(p.attributes.POSITION); for (let q = 0; q < a.length; q += 9) if (a[q + 1] < -0.1) pts.push([i, [a[q], a[q + 1], a[q + 2]]]); } });
    const all = Array.from({ length: frames }, (_, f) => pts.map(([i, p]) => world(f, i, p)));
    return all.map((now, f) => {
      const next = all[(f + 1) % frames], low = Math.min(...now.map((p) => p[1]));
      const slips = now.map((p, i) => [p, next[i]]).filter(([p, q]) => p[1] < 0.015 && q[1] < 0.015).map(([p, q]) => Math.abs(p[2] - q[2] - stride / frames));
      return { low, slip: slips.length ? Math.min(...slips) : null };
    });
  }) };
};

test('a planted walk: the foot that is down stays put, whatever the legs are like (#19)', async () => {
  const four = [[1, 'legL', 0.3, -0.2], [-1, 'legR', 0.3, -0.2], [1, 'foreL', 0.42, 0.2], [-1, 'foreR', 0.42, 0.2]];
  for (const [what, opts, legs, feet] of [['a walk', { arms: [], planted: true }], ['8 frames', { arms: [], planted: true, frames: 8 }], ['feet of their own', { arms: [], planted: true, feet: ['footL', 'footR'] }, undefined, true],
    ['on four', { planted: true, front: ['foreL', 'foreR'] }, four]]) {
    const { glb, info } = await bake({ build: walker(opts, legs, feet) }, { name: 'x' });
    const names = (legs || [[0, 'legL'], [0, 'legR']]).map((l) => l[1]), { frames, stride, legs: seen } = footing(glb, names);
    assert.equal(info.clips[0].stride, stride); assert.equal(frames, opts.frames || 12);
    assert.ok(stride > 0.3 && stride < 0.8, `${what}: a stride of ${stride}`);
    seen.forEach((rows, i) => {
      const start = [0, frames / 2, frames / 2, 0][i];   // the frame its foot lands on
      for (let k = 0; k < frames; k++) {
        const { low, slip } = rows[(start + k) % frames], say = `${what}: ${names[i]}, frame ${(start + k) % frames}`;
        assert.ok(low > -0.012, `${say} is ${low.toFixed(3)} into the floor`);
        if (k < frames / 2) assert.ok(low < 0.012, `${say} floats ${low.toFixed(3)}`);
        if (k < frames / 2 - 1) assert.ok(slip !== null && slip < 0.006, `${say} slides ${slip}`);
        if (k === Math.floor(frames * 0.75)) assert.ok(low > 0.015, `${say} is lifted past (${low.toFixed(3)})`);
      }
    });
  }
});

test('a run has both feet in the air between steps, and a longer stride (#19)', async () => {
  const walk = footing((await bake({ build: walker({ arms: [], planted: true }) }, { name: 'x' })).glb, ['legL', 'legR']);
  const run = footing((await bake({ build: walker({ arms: [], run: true, frames: 8 }) }, { name: 'x' })).glb, ['legL', 'legR']);
  assert.ok(run.stride > walk.stride * 1.6, `${run.stride} against ${walk.stride}`);
  assert.ok(run.legs.every((rows) => rows[3].low > 0.02 && rows[7].low > 0.02), 'in the air at frames 3 and 7');
  assert.ok(run.legs[0][0].low < 0.012 && run.legs[1][4].low < 0.012, 'and they land');
  await assert.rejects(bake({ build: walker({ arms: [], run: true, frames: 6 }) }, { name: 'x' }), /8 frames or more/);
  // The stride grows with --height, and a model written in meters gets the same walk at its size.
  const two = (tk, k) => { const { sd, piece, root, walkCycle } = tk, body = root.part('body');
    for (const [s, n] of [[1, 'legL'], [-1, 'legR']]) body.part(n, { at: [s * 0.1 * k, 0.5 * k, 0] }).add(piece(sd.capsule([s * 0.1 * k, 0.5 * k, 0], [s * 0.1 * k, 0.06 * k, 0], 0.06 * k), 0xcc8866, { detail: 40 / k }));
    const w = walkCycle({ arms: [], planted: true }); return { poses: w.poses, clips: { go: w.clip } }; };
  const at = async (mod, o) => (await bake({ build: mod }, { name: 'x', ...o })).info, plain = await at((tk) => two(tk, 1)), tall = await at((tk) => two(tk, 1), { height: plain.height * 3 }), meters = await at((tk) => two(tk.meters(0.4), 0.4));
  assert.ok(Math.abs(tall.clips[0].stride / plain.clips[0].stride - 3) < 0.01); assert.ok(Math.abs(meters.clips[0].stride / plain.clips[0].stride - 0.4) < 0.002, `${meters.clips[0].stride}`);
  // The body's dip and the legs' moves scale with it too, and a leg never stretches out of its hip: it goes up into the body, if anywhere.
  const poses = async (tk) => { let out; const root = await runModel({ build: (kit) => (out = two(...tk(kit))) }); return root.poses; };
  const a = await poses((tk) => [tk, 1]), b = await poses((tk) => [tk.meters(0.4), 0.4]);
  const dips = Object.values(a).map((p) => p.body.move[1]);
  assert.ok(Math.max(...dips) - Math.min(...dips) > 0.01, `the body dips as the feet land: ${dips}`);
  for (const [name, p] of Object.entries(a)) {
    assert.ok(Math.abs(b[name].body.move[1] - p.body.move[1]) < 1e-3, `${name}: ${b[name].body.move[1]} against ${p.body.move[1]}`);
    for (const l of ['legL', 'legR']) assert.ok((p[l].move?.[1] ?? 0) > -0.012, `${name}: ${l} drops ${p[l].move?.[1]} from its hip`);
  }
});

test('walkCycle: arms go against the legs, only where there are arms, and two walks can live in one model (#19)', async () => {
  const build = (arms, more = {}) => (tk) => { const { sd, piece, root, walkCycle } = tk, body = root.part('body');
    for (const [s, n] of [[1, 'legL'], [-1, 'legR']]) body.part(n, { at: [s * 0.1, 0.5, 0] }).add(piece(sd.capsule([s * 0.1, 0.5, 0], [s * 0.1, 0.06, 0], 0.06), 0xcc8866, { detail: 40 }));
    if (arms) for (const [s, n] of [[1, 'armL'], [-1, 'armR']]) body.part(n, { at: [s * 0.2, 0.8, 0] }).add(piece(sd.capsule([s * 0.2, 0.8, 0], [s * 0.2, 0.5, 0], 0.04), 0xcc8866, { detail: 40 }));
    const walk = walkCycle({ planted: true }), sneak = walkCycle({ planted: true, name: 'sneak', swing: 0.2, ...more });
    return { poses: { ...walk.poses, ...sneak.poses }, clips: { walk: walk.clip, sneak: sneak.clip } }; };
  const { poses, clips } = await runModel({ build: build(true) });
  assert.ok(poses['walk-0'].legL.turn[0] * poses['walk-0'].armL.turn[0] < 0 && poses['walk-0'].legL.turn[0] * poses['walk-0'].armR.turn[0] > 0, 'arms against the legs');
  assert.ok(poses['walk-0'] && poses['sneak-0'] && clips.walk.keys[0][1] === 'walk-0' && clips.sneak.keys[0][1] === 'sneak-0');
  assert.ok(clips.sneak.stride < clips.walk.stride * 0.6);
  const bare = await bake({ build: build(false) }, { name: 'x' }); assert.deepEqual(bare.info.warnings.filter((w) => /arm/.test(w)), []);
});

test('walkCycle as it was: the same poses and clip, with frames and armSwing (#19)', async () => {
  const { walkCycle } = await import(pathToFileURL(path.join(SKILL, 'lib/puppet.js')).href);
  const w = walkCycle({ swing: 0.4 });
  assert.deepEqual(w.clip, { loop: true, ease: 'inOut', keys: [[0, 'walk-a'], [3, 'walk-pass'], [6, 'walk-b'], [9, 'walk-pass'], [12, 'walk-a']] });
  assert.deepEqual(w.poses['walk-pass'], { body: { move: [0, 0.03, 0] } }); assert.equal(w.poses['walk-a'].armL.turn[0], -0.4 * 0.8);
  assert.equal(walkCycle({ frames: 8 }).clip.keys.at(-1)[0], 8); assert.equal(walkCycle({ armSwing: 1 }).poses['walk-a'].armR.turn[0], 0.45);
  assert.throws(() => walkCycle({ frames: 3 }), /frames/); assert.throws(() => walkCycle({ feet: ['a', 'b'] }), /planted/);
  assert.throws(() => walkCycle({ planted: true }), /given to build/);
});

test('the triangle warning names the heaviest pieces, in a draft too; cells keeps thin ones whole (#20)', async () => {
  const mod = { build: ({ sd, piece, root }) => { root.part('head').add(piece(sd.ellipsoid(0, 0.5, 0, 0.3, 0.5, 0.3), 0xc6914c, { detail: 60 }), piece(sd.ellipsoid(0, 0.4, 0.2, 0.25, 0.3, 0.2), 0xddbb88, { seed: 9, detail: 120 }),
    piece(sd.capsule([-0.1, 0.6, 0.3], [0.1, 0.6, 0.3], 0.01), 0x332211, { seed: 7, detail: 100, cells: 4 })); return {}; } };
  const full = await bake(mod, { name: 'x' }), draft = await bake(mod, { name: 'x', detailScale: 0.5, draft: true });
  const number = (w) => Number(w.match(/([\d,]+) triangles/)[1].replace(/,/g, ''));
  assert.equal(full.info.warnings.length, 1, full.info.warnings.join('; ')); assert.equal(draft.info.warnings.length, 1, draft.info.warnings.join('; '));
  assert.match(full.info.warnings[0], /heaviest pieces: head: piece seed 9 \(#ddbb88, at 0, 0\.4, 0\.2\), [\d,]+; head: piece seed 1/);
  assert.match(draft.info.warnings[0], /^about [\d,]+ triangles at full detail.*seed 9/);
  assert.deepEqual((await bake(mod, { name: 'x', detailScale: 0.4 })).info.warnings, [], '--detail 0.4 is the size it is meant to be: nothing to warn of');
  assert.equal(number(full.info.warnings[0]), full.info.triangles); assert.ok(Math.abs(number(draft.info.warnings[0]) / full.info.triangles - 1) < 0.03);
});

test('cells: a slanted face line is measured by its own thickness, with no false warning (#20)', async () => {
  for (const [what, make] of [['a slanted brow', (sd) => sd.capsule([0.02, 0.8, 0.2], [0.12, 0.85, 0.15], 0.006)], ['a grin', (sd) => sd.coil([[-0.1, 0.8, 0.15], [-0.05, 0.77, 0.19], [0, 0.76, 0.2], [0.05, 0.77, 0.19], [0.1, 0.8, 0.15]], 0.006)],
    ['a flat patch', (sd) => sd.ellipsoid(0, 0.5, 0.2, 0.05, 0.05, 0.006)]]) for (const detailScale of [1, 0.5]) {
    let shape; const { glb, info } = await bake({ build: ({ sd, piece, root }) => { shape = make(sd); root.part('head').add(piece(sd.ellipsoid(0, 0.3, 0, 0.2, 0.3, 0.2), 0xc6914c, { detail: 20 }));
      root.part('line').add(piece(shape, 0x332211, { lumps: 0, dents: 0, detail: 30, cells: 4 })); return {}; } }, { name: 'x', detailScale, draft: detailScale < 1 });
    assert.deepEqual(info.warnings.filter((w) => /cells/.test(w)), [], what);
    // Whole: every point of the line's middle is inside the clay, so its volume is near the shape's own.
    const { json, bin } = readGlb(glb), i = json.nodes.findIndex((n) => n.name === 'line'), mesh = json.nodes.find((n, k) => n.mesh != null && (k === i || (json.nodes[i].children || []).includes(k))).mesh;
    const read = (n, T, w) => { const a = json.accessors[n], v = json.bufferViews[a.bufferView], at = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0); return new T(bin.buffer.slice(at, at + a.count * w * T.BYTES_PER_ELEMENT)); };
    const pr = json.meshes[mesh].primitives[0], P = read(pr.attributes.POSITION, Float32Array, 3), A = json.accessors[pr.indices], I = read(pr.indices, A.componentType === 5125 ? Uint32Array : Uint16Array, 1);
    let volume = 0; for (let t = 0; t < I.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => P.subarray(I[t + k] * 3, I[t + k] * 3 + 3)); volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
    const b = shape.box, n = 60, d = [0, 1, 2].map((k) => (b[k + 3] - b[k]) / n); let own = 0;
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) if (shape(b[0] + (x + 0.5) * d[0], b[1] + (y + 0.5) * d[1], b[2] + (z + 0.5) * d[2]) < 0) own += d[0] * d[1] * d[2];
    const kept = volume / (own * json.nodes[0].scale?.[0] ** 3 || own); assert.ok(kept > 0.75 && kept < 1.35, `${what} at ${detailScale}: ${kept.toFixed(2)} of its clay`);
  }
});

test('sprites --height-px, the stride in their JSON, and the sheet\'s side frames (#19, #20, #21)', () => {
  const run = (...a) => { try { return JSON.parse(execFileSync(process.execPath, [path.join(SKILL, 'claygen.cjs'), 'sprites', path.join(ROOT, 'examples/assets/claygen/puppet/puppet.glb'), '--dry-run', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { return JSON.parse(e.stdout); } };
  assert.equal(run('--height-px', '160').heightPx, 160); assert.equal(run().size, 256);
  assert.match(run('--height-px', '160', '--size', '256').error, /not both/); assert.match(run('--height-px', '4').error, /16 to 1024/);
  const page = fs.readFileSync(path.join(SKILL, 'viewer/sprites.html'), 'utf8'), sheet = fs.readFileSync(path.join(SKILL, 'viewer/sheet.html'), 'utf8');
  assert.match(fs.readFileSync(path.join(SKILL, 'claygen.cjs'), 'utf8'), /&heightPx=\$\{tall\}/); assert.match(page, /drawingBufferWidth < W \* ss/);
  assert.match(page, /Math\.round\(Number\(q\.get\('heightPx'\)\) \* \(top - bottom\)\)/); assert.match(page, /stride: c\.userData\.stride/);
  assert.match(fs.readFileSync(path.join(SKILL, 'claygen.cjs'), 'utf8'), /c\.stride \? \{ stride: c\.stride \}/);
  assert.match(sheet, /holder\.rotation\.y = Math\.PI \/ 2/, 'facing right, as sprites do'); assert.match(sheet, /the same, from the side/);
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
  const commands = ['make', 'preview', 'render', 'inspect', 'kit', 'scene', 'view', 'sprites'];
  assert.ok(flags.length >= 15);
  for (const f of flags) { assert.ok(skill.includes(`\`${f}`), `SKILL.md has ${f}`); assert.ok(readme.includes(`\`${f}`), `README has ${f}`); }
  for (const c of commands) { assert.ok(skill.includes(`\`${c} `), `SKILL.md has ${c}`); assert.ok(readme.includes(`\`${c} `), `README has ${c}`); }
  for (const r of skill.match(/references\/[a-z-]+\.md/g)) assert.ok(fs.existsSync(path.join(SKILL, r)), r);
  assert.ok(skill.match(/^argument-hint: (.*)$/m)[1].length <= 110);
});

test('docs for 2D sprites: the side a sprite shows, which way turns go, floating anchors, feet, skins (#22)', async () => {
  const { quat } = await import(pathToFileURL(path.join(SKILL, 'lib/glb.js')).href);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  // op.rotate*: a point at +y on the shape lands at +z after +x (the shape is inside where it was turned to).
  const ball = (x, y, z) => sd.sphere(x, y, z, 0.1);
  assert.ok(op.rotateX(ball(0, 1, 0), Math.PI / 2)(0, 0, 1) < 0, 'rotateX + tips +y toward +z');
  assert.ok(op.rotateY(ball(0, 0, 1), Math.PI / 2)(1, 0, 0) < 0, 'rotateY + turns +z toward +x');
  assert.ok(op.rotateZ(ball(0, 1, 0), Math.PI / 2)(-1, 0, 0) < 0, 'rotateZ + leans +y toward -x');
  // A part's turn: the same sense, Euler XYZ (three.js's order: Z, then Y, then X about the parent's axes).
  const q = quat([0.3, 0, 0]); near(q[0], Math.sin(0.15)); near(q[3], Math.cos(0.15));
  const turnVec = ([x, y, z, w], v) => { // rotate v by quaternion
    const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
  };
  const r = turnVec(quat([Math.PI / 2, Math.PI / 2, 0]), [0, 0, 1]); // Z, then Y: +z -> +x, then X leaves +x
  near(r[0], 1); near(r[1], 0); near(r[2], 0);
  const md = fs.readFileSync(path.join(SKILL, 'references/modelling.md'), 'utf8');
  assert.match(md, /\*\*Which way turns go\.\*\*/);
  assert.match(md, /turns about Z first, then Y, then X/);
  assert.match(md, /at\s+least about 0\.011 thick/);
  assert.match(fs.readFileSync(path.join(SKILL, 'references/puppets.md'), 'utf8'), /\*\*Feet as their own parts\.\*\*/);
  // The side a sprite shows: facing right is a +PI/2 turn seen from +Z (the model's -X side); the sheet's side is -PI/2.
  assert.match(fs.readFileSync(path.join(SKILL, 'viewer/sprites.html'), 'utf8'), /1: \[\['right', Math\.PI \/ 2\]\]/);
  assert.match(fs.readFileSync(path.join(SKILL, 'viewer/sheet.html'), 'utf8'), /\['side', -Math\.PI \/ 2\]/);
  const rt = fs.readFileSync(path.join(SKILL, 'references/runtime.md'), 'utf8');
  assert.match(rt, /\*\*Which side a sprite shows\.\*\*/);
  assert.match(rt, /character's own right side \(−X\)/);
  assert.match(rt, /\*\*A floating model\*\*/);
});
