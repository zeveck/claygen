// scene-plan.js: the plain parts of a clay scene, with no three.js, so the claygen CLI and tests can use
// them in Node. Part of claygen's kit; scene.js builds and shows the scene with these.
//
//   checkScene(mod, have)   check a scene file against the models it names; returns { errors, specs }
//   placementOrder(specs)   models in the order they can be placed (what one stands on comes first)
//   loopFrames(specs, have) a loop length that every puppet's looping clip divides evenly
//   seeded(text)            a random() that gives the same numbers for the same text
//   orbitLimits(...)        OrbitControls limits around the framed shot
//   regionStats(a, b, w, h) how much two frames differ, per screen region (the motion check)

// A small, fast seeded random (mulberry32), seeded from any text.
export function seeded(text) {
  let h = 2166136261;
  for (const c of String(text)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A reference to another model: 'tank', or 'tank.water' (a volume in it) or 'dresser.Shelf' (an anchor on
// it). A whole id wins (a model called 'fox.glb'), then the part before the last dot.
// Returns { id, sub } (sub: the volume or anchor, or null), or null when nothing matches.
export function refOf(value, ids) {
  if (value == null) return null;
  const v = String(value);
  if (ids.has(v)) return { id: v, sub: null };
  const i = v.lastIndexOf('.');
  if (i > 0 && ids.has(v.slice(0, i))) return { id: v.slice(0, i), sub: v.slice(i + 1) };
  return null;
}
// What a model is placed by: the model it's on, in or beside.
export const hostOf = (s, ids) => refOf(s.on ?? s.in ?? (Array.isArray(s.beside) ? s.beside[0] : null), ids);
export const SIDES = ['left', 'right', 'front', 'behind'];

const isVec = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const positive = (v) => typeof v === 'number' && v > 0 && Number.isFinite(v);

// have: { [model]: { height, clips: [{ name, frames, loop }], floats } } for each model claygen knows,
// or null for a model it can't look inside yet (a .glb from another tool: the page checks it).
// Returns { errors: [plain sentences], specs: the models with their defaults filled in }.
export function checkScene(mod, have = {}) {
  const errors = [];
  const meta = mod.meta || {}, scene = mod.scene;
  if (!meta.name) errors.push('The scene file needs meta.name (export const meta = { name: \'den\' }).');
  if (!scene || typeof scene !== 'object') return { errors: [...errors, 'The scene file needs export const scene = { models: [...] }.'], specs: [] };
  if (!Array.isArray(scene.models) || !scene.models.length) return { errors: [...errors, 'scene.models needs at least one model.'], specs: [] };
  for (const k of ['build', 'tick']) if (mod[k] != null && typeof mod[k] !== 'function') errors.push(`${k} must be a function.`);
  const ids = new Set(), specs = [];
  scene.models.forEach((m, i) => {
    const where = `scene.models[${i}]`;
    if (!m || typeof m.model !== 'string' || !m.model) { errors.push(`${where} needs model: the name of a model made with claygen make, or a .glb path.`); return; }
    const id = m.id ?? m.model;
    if (ids.has(id)) errors.push(`Two models are called ${id}: give the second its own id.`);
    ids.add(id);
    for (const k of ['height', 'scale']) if (m[k] != null && !positive(m[k])) errors.push(`${id}: ${k} must be a positive number.`);
    if (m.at != null && !isVec(m.at, 3) && !isVec(m.at, 2)) errors.push(`${id}: at is [x, y, z], or [x, z] standing on the floor or on what it's on.`);
    if (m.turn != null && !(typeof m.turn === 'number' && Number.isFinite(m.turn))) errors.push(`${id}: turn is an angle in radians.`);
    if ([m.on, m.in, m.beside].filter((x) => x != null).length > 1) errors.push(`${id}: give one of on, in or beside.`);
    if (m.beside != null && !(Array.isArray(m.beside) && typeof m.beside[0] === 'string' && SIDES.includes(m.beside[1]) && (m.beside[2] == null || (typeof m.beside[2] === 'number' && m.beside[2] >= 0))))
      errors.push(`${id}: beside is [id, 'left', 'right', 'front' or 'behind', gap in meters].`);
    if (m.against != null && m.against !== 'back') errors.push(`${id}: against can only be 'back' (the back wall).`);
    if (m.touches != null && !(Array.isArray(m.touches) && m.touches.every((t) => typeof t === 'string'))) errors.push(`${id}: touches is a list of the models it touches on purpose, by id.`);
    const info = have[m.model];
    if (info === undefined && !/\.glb$/i.test(m.model)) errors.push(`${id}: no model called ${m.model} (make it first: claygen make <${m.model}.model.js>).`);
    if (info && m.clip != null) {
      const names = (info.clips || []).map((c) => c.name);
      if (!names.includes(m.clip)) errors.push(`${id}: ${m.model} has no clip ${m.clip}${names.length ? ` (it has ${names.join(', ')})` : ' (it has none)'}.`);
    }
    specs.push({ ...m, id, offset: m.offset ?? 0, scale: m.scale ?? 1 });
  });
  const byId = new Map(specs.map((s) => [s.id, s]));
  for (const s of specs) for (const k of ['on', 'in', 'beside']) {
    const v = k === 'beside' ? (Array.isArray(s.beside) ? s.beside[0] : null) : s[k];
    if (v == null) continue;
    const r = refOf(v, ids);
    if (!r) { errors.push(`${s.id}: ${k} '${v}' isn't one of the scene's models.`); continue; }
    if (r.sub && k === 'beside') errors.push(`${s.id}: beside names a model, not a part of one ('${v}').`);
    const info = have[byId.get(r.id).model];
    if (r.sub && k === 'in' && info && info.volumes && !info.volumes[r.sub]) errors.push(`${s.id}: ${byId.get(r.id).model} has no volume ${r.sub}${Object.keys(info.volumes).length ? ` (it has ${Object.keys(info.volumes).join(', ')})` : ''}.`);
    if (r.sub && k === 'in' && info && !info.volumes) errors.push(`${s.id}: ${byId.get(r.id).model} has no volumes (give it one with part.volume('${r.sub}', box)).`);
    if (r.sub && k === 'on' && info && info.anchors && !info.anchors.includes(r.sub)) errors.push(`${s.id}: ${byId.get(r.id).model} has no attach point ${r.sub}${info.anchors.length ? ` (it has ${info.anchors.join(', ')})` : ''}.`);
  }
  for (const s of specs) for (const t of Array.isArray(s.touches) ? s.touches : []) if (!ids.has(t)) errors.push(`${s.id}: touches '${t}' isn't one of the scene's models.`);
  if (!errors.length) { try { placementOrder(specs); } catch (e) { errors.push(e.message); } }
  const cam = scene.camera || {};
  if (cam.target != null && !isVec(cam.target, 3)) errors.push('camera.target is [x, y, z].');
  if (cam.dir != null && !isVec(cam.dir, 3)) errors.push('camera.dir is [x, y, z].');
  for (const k of ['width', 'height', 'margin']) if (cam[k] != null && !positive(cam[k])) errors.push(`camera.${k} must be a positive number.`);
  if (cam.frame != null && !['heroes', 'all'].includes(cam.frame)) errors.push("camera.frame is 'heroes' or 'all'.");
  if (scene.focus != null && !isVec(scene.focus, 3)) errors.push('focus is a world point [x, y, z].');
  return { errors, specs };
}

// The order to place models in: a model goes after the one it stands on, sits in or stands beside.
export function placementOrder(specs) {
  const byId = new Map(specs.map((s) => [s.id, s])), ids = new Set(byId.keys()), out = [], state = new Map();
  const visit = (s, path) => {
    if (state.get(s.id) === 2) return;
    if (state.get(s.id) === 1) throw new Error(`These models stand on, sit in or stand beside each other in a circle: ${[...path, s.id].join(' → ')}.`);
    state.set(s.id, 1);
    const dep = hostOf(s, ids);
    if (dep) visit(byId.get(dep.id), [...path, s.id]);
    state.set(s.id, 2); out.push(s);
  };
  for (const s of specs) visit(s, []);
  return out;
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// A loop that every chosen looping clip divides evenly, so the loop has no jump at its seam: the least
// common multiple of their lengths in frames, if that's no longer than `max` frames, else the longest.
// With no looping clips: two seconds. `seconds` chooses it outright.
export function loopFrames(specs, have = {}, { fps = 12, max = 120, seconds = null } = {}) {
  if (seconds != null) return Math.max(1, Math.round(seconds * fps));
  const lengths = [];
  for (const s of specs) {
    const c = s.clip != null && have[s.model] ? (have[s.model].clips || []).find((x) => x.name === s.clip) : null;
    if (c && c.loop && c.frames > 0) lengths.push(c.frames);
  }
  if (!lengths.length) return 2 * fps;
  const lcm = lengths.reduce((a, b) => (a / gcd(a, b)) * b);
  return lcm <= max ? lcm : Math.max(...lengths);
}

// The looping clips that don't fit a loop of `frames` evenly: each jumps at the loop's seam.
export function loopSeams(specs, have = {}, frames) {
  const out = [];
  for (const s of specs) {
    const c = s.clip != null && have[s.model] ? (have[s.model].clips || []).find((x) => x.name === s.clip) : null;
    if (c && c.loop && c.frames > 0 && frames % c.frames) out.push(`${s.id}'s ${s.clip} (${c.frames} frames) doesn't fit the ${frames}-frame loop evenly, so it jumps at the seam: choose seconds that it divides`);
  }
  return out;
}

// Only when a scene is over its triangle budget (#17): which models to lighten, those that are small in the
// framed shot but heavy, with what to do. models: [{ id, model, triangles, screen }] (screen: the share of the
// shot's height it takes). Returns a warning, or null when the scene is within the budget.
export function lightenAdvice(models, total, limit = 300000) {
  if (total <= limit) return null;
  const small = models.filter((m) => m.screen < 0.25 && m.triangles > 0).sort((a, b) => b.triangles - a.triangles).slice(0, 3);
  const names = (small.length ? small : [...models].sort((a, b) => b.triangles - a.triangles).slice(0, 3))
    .map((m) => `${m.id} (${m.triangles.toLocaleString('en')} triangles, ${Math.round(m.screen * 100)}% of the shot's height)`);
  return `${total.toLocaleString('en')} triangles in all: over ${limit.toLocaleString('en')} is heavy for phones. Lighten ${small.length ? 'the ones that are small on screen' : 'the heaviest'}: ${names.join(', ')}. Make each again with a lower --detail (0.5 is about a quarter of the triangles).`;
}

// OrbitControls limits: the azimuth within ±yaw of the framed shot's, the polar angle (from straight up)
// within pitch, the distance within distance. The framed shot is always allowed.
export function orbitLimits({ azimuth, polar, distance }, { yaw = 0.9, pitch = [0.5, 1.52], distance: dist = null } = {}) {
  const d = dist || [distance * 0.45, distance * 1.6];
  return {
    minAzimuthAngle: azimuth - yaw, maxAzimuthAngle: azimuth + yaw,
    minPolarAngle: Math.min(pitch[0], polar), maxPolarAngle: Math.max(pitch[1], polar),
    minDistance: Math.min(d[0], distance), maxDistance: Math.max(d[1], distance),
  };
}

// How much frame b differs from frame a (RGBA bytes, w x h, rows in any order as long as both match),
// per region: the top 30% of the screen, and the left, centre and right thirds of the rest. For each,
// the mean change per pixel (0..255, the largest of R, G and B) and the share of pixels that changed by
// more than `strong` (12/255 by default): a set region should stay under 0.1% (0.001).
export function regionStats(a, b, w, h, { strong = 12, topDown = true } = {}) {
  const names = ['top', 'left', 'centre', 'right'];
  const acc = Object.fromEntries(names.map((n) => [n, { sum: 0, strong: 0, n: 0 }]));
  const topRows = Math.round(h * 0.3);
  for (let y = 0; y < h; y++) {
    const row = topDown ? y : h - 1 - y;
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const d = Math.max(Math.abs(a[o] - b[o]), Math.abs(a[o + 1] - b[o + 1]), Math.abs(a[o + 2] - b[o + 2]));
      const r = row < topRows ? 'top' : x < w / 3 ? 'left' : x < (2 * w) / 3 ? 'centre' : 'right';
      const s = acc[r]; s.sum += d; s.n++; if (d > strong) s.strong++;
    }
  }
  const out = {};
  for (const n of names) { const s = acc[n]; out[n] = { mean: +(s.sum / Math.max(1, s.n)).toFixed(3), strong: +(s.strong / Math.max(1, s.n)).toFixed(5) }; }
  return out;
}
