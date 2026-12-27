#!/usr/bin/env node
// claygen: stop-motion clay models sculpted in code. Zero dependencies; Node 20.12 or newer.
// Every command prints one JSON line on stdout (the last line); progress goes to stderr.
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const crypto = require("node:crypto");
const { execFile, execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const SKILL_DIR = __dirname;
const VERSION = JSON.parse(fs.readFileSync(path.join(SKILL_DIR, "..", ".claude-plugin", "plugin.json"), "utf8")).version;
const SIZES = { small: [480, 360], sd: [640, 480], wide: [960, 540], hd: [1280, 720], square: [720, 720] };

const HELP = `claygen ${VERSION}: stop-motion clay models sculpted in code

Usage: node claygen.cjs <command> [target] [options]

Commands
  make <model.js>         Sculpt a model file, bake <name>.glb, write claygen.json and the preview sheet
  preview <name|file.glb> Make the preview sheet again (--clips, --light)
  render <name|file.glb>  A still (--still <frame>) or a loop (--loop, needs ffmpeg) on the set
  inspect <name|file.glb> Size, parts, triangles, clips (instant)
  kit <folder>            Copy the runtime kit and three.js into a game or page
  sprites <name|file.glb> Clay sprites for 2D games: each clip as a strip of transparent frames from one
                          angle, with a JSON of frame size and feet anchor
  view <name|file.glb>    Look at a model in your browser: orbit, play its clips, show its joints
                          (on this computer only, until you stop it)
  scene <scene.js>        Put models made with make into a whole scene: a folder with an interactive
                          page, a still, a looping WebP and a motion check (see references/scenes.md)

Options
  --dir <path>        Where model folders go (default assets/claygen)
  --name <name>       Folder and file name (default: the model's meta.name)
  --height <meters>   Real height of the model (default: its own units, about 1)
  --detail <x>        Scale every piece's detail (0.5 for quick looks and lighter files)
  --draft             Same as --detail 0.5
  --no-preview        Skip the preview sheet (no browser)
  --reference <file>  A concept picture to show beside the views (default: the model's meta.reference)
  --clips <a,b>       Clips for preview, render and sprites
  --clip <name>       The clip for render
  --still <frame>     render: one frame (default 0)
  --loop              render: every frame of --clip as an animated WebP (needs ffmpeg)
  --size <s>          render: small, sd, wide, hd, square or WxH (default small; scene: wide);
                      sprites: a frame's height in pixels (default 256)
  --height-px <n>     sprites: the model's own height in pixels, whatever room its clips need (instead of --size)
  --light <preset>    studio, morning, golden, overcast, night, cozy-night, morning-kitchen or rainy-day
  --turn <radians>    render: turn the model (default -0.45, three-quarter)
  --out <file>        render: where to write (default <folder>/renders/...); scene: the folder
                      (default scenes/<name>); sprites: the folder (default <folder>/sprites)
  --seconds <n>       scene: the loop's length (default: one every clip fits into evenly)
  --embed             scene: models as .glb.json text files, for hosts that won't serve .glb
  --no-render         scene: write the folder only (no browser)
  --port <n>          view: the port to serve on (default 8738)
  --angle <a>         sprites: side, three-quarter or top (default side)
  --dirs <n>          sprites: directions it faces, 1 (right; mirror it for left), 4 or 8 (default 1)
  --no-shadow         sprites: no soft contact shadow under the feet
  --dry-run           Say what would happen, without sculpting or opening a browser
  --version, --help

Previews and renders use playwright-cli (npm install -g @playwright/cli, then npx playwright install chromium).
claygen calls no web service and needs no key.`;

class ClaygenError extends Error {}
const say = (m) => process.stderr.write(`${m}\n`);
const emit = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

function parseArgs(argv) {
  const opts = { _: [] };
  const flags = new Set(["draft", "no-preview", "loop", "dry-run", "version", "help", "embed", "no-render", "no-shadow"]);
  const valued = new Set(["dir", "name", "height", "detail", "reference", "clips", "clip", "still", "size", "light", "turn", "out", "seconds", "port", "angle", "dirs", "height-px"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { opts._.push(a); continue; }
    const key = a.slice(2);
    if (flags.has(key)) { opts[key] = true; continue; }
    if (!valued.has(key)) throw new ClaygenError(`Unknown option --${key}. Run --help for the list.`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) {
      if (key === "still") { opts.still = "0"; continue; }
      throw new ClaygenError(`--${key} needs a value`);
    }
    opts[key] = v; i++;
  }
  return opts;
}

const libUrl = (f) => pathToFileURL(path.join(SKILL_DIR, "lib", f)).href;

// --- Asset folders -----------------------------------------------------------------------------

function baseDir(opts) { return path.resolve(opts.dir || path.join("assets", "claygen")); }
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } }
function safeName(n) {
  const s = String(n || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!s) throw new ClaygenError("Give the model a name (meta.name in the model file, or --name).");
  return s;
}

// The folder for a new make: reuse the folder this same model file made before; never overwrite
// a folder made from something else (that one becomes name-v2, name-v3, ...).
function folderFor(opts, name, modelFile) {
  const root = baseDir(opts);
  for (let v = 1; v < 1000; v++) {
    const n = v === 1 ? name : `${name}-v${v}`, dir = path.join(root, n), j = readJson(path.join(dir, "claygen.json"));
    if (!fs.existsSync(dir)) return { name: n, dir };
    if (j && j.model && (stored(dir, j.model.file).includes(path.resolve(modelFile)) || path.resolve(modelFile) === path.join(dir, "source", path.basename(modelFile)) || j.model.sha1 === sha1Of(modelFile))) return { name: n, dir };
  }
  throw new ClaygenError(`Too many versions of ${name}.`);
}

// Paths in claygen.json are relative to the model's own folder, so they hold wherever claygen runs from
// and carry no one's home folder. Records from 2026.12.12 were relative to where it ran: try that too.
const rel = (dir, f) => (f ? path.relative(dir, f).split(path.sep).join("/") || "." : f);
const stored = (dir, f) => (f ? [path.resolve(dir, f), path.resolve(f)] : []);
// The local files a model imports, and theirs in turn (relative paths only: './biped.js', '../lib/x.js').
function localImports(file, seen = new Set()) {
  const out = [];
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
    const f = path.resolve(path.dirname(file), m[1]);
    if (seen.has(f) || !fs.existsSync(f)) continue;
    seen.add(f); out.push(f, ...localImports(f, seen));
  }
  return out;
}
function sha1Of(f) { return crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex"); }

function resolveTarget(opts, target) {
  if (!target) throw new ClaygenError("Name a model or a .glb file.");
  if (/\.glb$/i.test(target)) {
    if (!fs.existsSync(target)) throw new ClaygenError(`File not found: ${target}`);
    const file = path.resolve(target), dir = path.dirname(file);
    return { file, dir, name: path.basename(file, ".glb"), info: readJson(path.join(dir, "claygen.json")) };
  }
  const dir = path.join(baseDir(opts), target), file = path.join(dir, `${target}.glb`);
  if (!fs.existsSync(file)) throw new ClaygenError(`No model called ${target} in ${baseDir(opts)} (make it first).`);
  return { file, dir, name: target, info: readJson(path.join(dir, "claygen.json")) };
}

// --- The browser (playwright-cli) ---------------------------------------------------------------

// Serve root (the skill folder, or a scene's folder) and a few named files, to this computer only.
function serve(files, root = SKILL_DIR, port = 0) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) { res.writeHead(403); res.end(); return; }
    let url; try { url = decodeURIComponent(req.url.split("?")[0]); } catch { url = null; }
    if (!url || url.includes("\0")) { res.writeHead(400); res.end(); return; }
    let file = files[url];
    if (!file) {
      file = path.join(root, path.normalize(url));
      if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": types[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((ok, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", () => ok(server)); });
}

function playwright(args, cwd, timeout = 120000) {
  return new Promise((ok, fail) => {
    execFile("playwright-cli", args, { encoding: "utf8", timeout, maxBuffer: 256 * 1024 * 1024, cwd }, (err, stdout, stderr) => {
      if (err && err.code === "ENOENT") { fail(new ClaygenError("Previews and renders need playwright-cli: npm install -g @playwright/cli, then npx playwright install chromium. Use --no-preview to skip.")); return; }
      ok(`${stdout || ""}${stderr || ""}`);
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Open a page, wait for window[flag], optionally screenshot a canvas, and always close the browser.
// work(value): more steps in the open page; value(expr, timeoutMs) evaluates expr there and returns it.
async function inBrowser(page, files, flag, { screenshot = null, evalToFile = null, wait = 180, root = SKILL_DIR, work = null } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "claygen-"));
  const config = path.join(tmp, "cli.config.json");
  fs.writeFileSync(config, JSON.stringify({ browser: { browserName: "chromium", launchOptions: { headless: true, args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } }, outputDir: tmp }));
  const server = await serve(files, root);
  const session = `-s=claygen-${process.pid}`;
  // If claygen is stopped (Ctrl-C, or a tool's time limit), close its browser on the way out.
  const bail = () => { try { execFileSync("playwright-cli", [session, "close"], { stdio: "ignore", timeout: 15000, cwd: tmp }); } catch {} process.exit(130); };
  process.once("SIGINT", bail); process.once("SIGTERM", bail);
  try {
    const url = `http://127.0.0.1:${server.address().port}/${page}`;
    const opened = await playwright([session, "open", url, "--config", config], tmp);
    if (/Error|not found/i.test(opened) && !/Page URL/i.test(opened)) throw new ClaygenError(`Couldn't open the browser: ${opened.trim().split("\n").slice(-3).join(" ")}`);
    let state = null;
    for (let i = 0; i < wait && !state; i++) {
      const r = await playwright([session, "eval", `JSON.stringify(window.${flag} || null)`], tmp);
      const m = r.match(/### Result\s*\n"(.*)"/);
      if (m) { const v = JSON.parse(JSON.parse(`"${m[1]}"`)); if (v) state = v; }
      if (!state) await sleep(1000);
    }
    if (!state) throw new ClaygenError("The page didn't finish rendering.");
    if (state.error) throw new ClaygenError(`The page couldn't render: ${state.error.split("\n")[0]}`);
    if (!work) await playwright([session, "resize", "4000", "4000"], tmp);
    if (screenshot) {
      fs.mkdirSync(path.dirname(screenshot.file), { recursive: true });
      await playwright([session, "screenshot", screenshot.selector, "--filename", screenshot.file], tmp);
      if (!fs.existsSync(screenshot.file)) throw new ClaygenError("The screenshot wasn't saved.");
    }
    if (work) {
      let n = 0;
      const value = async (expr, timeout = 120000) => {
        const f = path.join(tmp, `value-${n++}.json`);
        const r = await playwright([session, "eval", `JSON.stringify(${expr})`, "--filename", f], tmp, timeout);
        if (!fs.existsSync(f)) throw new ClaygenError(`The page didn't answer: ${r.trim().split("\n").slice(-2).join(" ")}`);
        const raw = fs.readFileSync(f, "utf8"); fs.rmSync(f, { force: true });
        return JSON.parse(JSON.parse(raw.replace(/^[^"[]*/, "")));
      };
      await work(value, state);
    }
    if (evalToFile) {
      const f = path.join(tmp, "frames.json");
      await playwright([session, "eval", evalToFile, "--filename", f], tmp);
      state.data = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    }
    return state;
  } finally {
    process.removeListener("SIGINT", bail); process.removeListener("SIGTERM", bail);
    await playwright([session, "close"], tmp).catch(() => {});
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function makeSheet(glbFile, outFile, { reference = null, clips = null, light = null } = {}) {
  const files = { "/model.glb": glbFile };
  let query = "glb=/model.glb";
  if (reference && fs.existsSync(reference)) { files["/reference" + path.extname(reference)] = reference; query += `&ref=/reference${path.extname(reference)}`; }
  if (clips) query += `&clips=${encodeURIComponent(clips.join(","))}`;
  if (light) query += `&light=${encodeURIComponent(light)}`;
  return inBrowser(`viewer/sheet.html?${query}`, files, "claygenSheet", { screenshot: { selector: "#sheet", file: outFile } });
}

// --- Commands -----------------------------------------------------------------------------------

async function cmdMake(opts) {
  const modelFile = opts._[1];
  if (!modelFile) throw new ClaygenError("Name a model file: claygen make <model.js>");
  if (!fs.existsSync(modelFile)) throw new ClaygenError(`File not found: ${modelFile}`);
  const abs = path.resolve(modelFile);
  const mod = await import(`${pathToFileURL(abs).href}?t=${Date.now()}`);
  if (typeof mod.build !== "function") throw new ClaygenError("A model file exports build(toolkit) (and optionally meta). See references/modelling.md.");
  const name = safeName(opts.name || (mod.meta && mod.meta.name) || path.basename(abs).replace(/\.model\.js$|\.js$/, ""));
  const { name: folder, dir } = folderFor(opts, name, abs);
  const height = opts.height != null ? Number(opts.height) : null;
  if (height != null && !(height > 0)) throw new ClaygenError("--height must be a positive number of meters.");
  const detailScale = opts.draft ? 0.5 : opts.detail != null ? Number(opts.detail) : 1;
  if (!(detailScale > 0)) throw new ClaygenError("--detail must be a positive number.");
  const refRaw = opts.reference || (mod.meta && mod.meta.reference) || null;
  const reference = refRaw ? path.resolve(opts.reference ? "." : path.dirname(abs), refRaw) : null;
  const plan = { name: folder, dir, glb: path.join(dir, `${folder}.glb`), json: path.join(dir, "claygen.json"), sheet: opts["no-preview"] ? null : path.join(dir, "preview", "sheet.png") };
  if (opts["dry-run"]) return { success: true, dryRun: true, ...plan, height, detail: detailScale, reference };

  const { bake } = await import(libUrl("bake.js"));
  say(`claygen: sculpting ${folder}...`);
  const { glb, info } = await bake(mod, { name: folder, height, detailScale, draft: !!opts.draft, log: (m) => say(`  ${m}`) });
  fs.mkdirSync(path.join(dir, "source"), { recursive: true });
  fs.writeFileSync(plan.glb, glb);
  fs.copyFileSync(abs, path.join(dir, "source", path.basename(abs)));
  // Shared helpers the model imports (beside it or in a folder below it) go into source/ too, so a remake from
  // source/ works, and the record says which ones it used.
  const helpers = localImports(abs), warnings = [];
  for (const h of helpers) {
    const r = path.relative(path.dirname(abs), h);
    if (r.startsWith("..") || path.isAbsolute(r)) { warnings.push(`${r} is outside the model's folder, so it isn't kept in source/: keep shared files beside the model, or in a folder below it`); continue; }
    fs.mkdirSync(path.dirname(path.join(dir, "source", r)), { recursive: true });
    fs.copyFileSync(h, path.join(dir, "source", r));
  }
  const sha1 = sha1Of(abs);
  const imports = helpers.map((h) => ({ file: rel(dir, h), sha1: sha1Of(h) }));
  const record = { name: folder, claygenVersion: VERSION, createdAt: new Date().toISOString(), model: { file: rel(dir, abs), sha1, ...(imports.length ? { imports } : {}) }, detail: detailScale, ...info, reference: reference ? rel(dir, reference) : null, creditsUsed: 0 };
  if (reference && !fs.existsSync(reference)) record.warnings.push(`the reference picture wasn't found: ${reference}`);
  record.warnings.push(...warnings);
  fs.writeFileSync(plan.json, `${JSON.stringify(record, null, 2)}\n`);   // written first, so a stopped preview leaves a whole model
  if (!opts["no-preview"]) {
    say("claygen: rendering the preview sheet...");
    try { await makeSheet(plan.glb, plan.sheet, { reference, light: info.look.light }); }
    catch (e) { record.warnings.push(`no preview sheet: ${e.message}`); plan.sheet = null; }
  }
  fs.writeFileSync(plan.json, `${JSON.stringify(record, null, 2)}\n`);
  return { success: true, ...plan, height: info.height, triangles: info.triangles, parts: info.parts.length, clips: info.clips.map((c) => c.name), buildSeconds: info.buildSeconds, warnings: record.warnings, creditsUsed: 0 };
}

async function cmdPreview(opts) {
  const t = resolveTarget(opts, opts._[1]);
  const out = path.join(t.dir, "preview", "sheet.png");
  if (opts["dry-run"]) return { success: true, dryRun: true, glb: t.file, sheet: out };
  const clips = opts.clips ? opts.clips.split(",") : null;
  const reference = opts.reference ? path.resolve(opts.reference)
    : t.info && t.info.reference ? stored(t.dir, t.info.reference).find((f) => fs.existsSync(f)) || null : null;
  const state = await makeSheet(t.file, out, { reference, clips, light: opts.light || (t.info && t.info.look && t.info.look.light) });
  return { success: true, glb: t.file, sheet: out, clips: state.clips };
}

async function cmdRender(opts) {
  const t = resolveTarget(opts, opts._[1]);
  const [w, h] = SIZES[opts.size || "small"] || String(opts.size).split("x").map(Number);
  if (!(w > 0 && h > 0)) throw new ClaygenError(`Unknown --size ${opts.size}: use ${Object.keys(SIZES).join(", ")} or WxH.`);
  const clip = opts.clip || null, light = opts.light || (t.info && t.info.look && t.info.look.light) || "studio";
  const turn = opts.turn != null ? Number(opts.turn) : -0.45;
  const loop = !!opts.loop;
  if (loop && !clip) throw new ClaygenError("--loop needs --clip <name>.");
  const out = path.resolve(opts.out || path.join(t.dir, "renders", `${t.name}${clip ? `-${clip}` : ""}${loop ? ".webp" : `-${opts.still || 0}.png`}`));
  if (opts["dry-run"]) return { success: true, dryRun: true, glb: t.file, out, size: [w, h], clip, loop, light };
  const files = { "/model.glb": t.file };
  const q = `glb=/model.glb&w=${w}&h=${h}&turn=${turn}&light=${encodeURIComponent(light)}${clip ? `&clip=${encodeURIComponent(clip)}` : ""}`;
  if (!loop) {
    const state = await inBrowser(`viewer/shot.html?${q}&frame=${Number(opts.still || 0)}`, files, "claygenShot", { screenshot: { selector: "#out", file: out } });
    return { success: true, out, size: [w, h], clip, frame: Number(opts.still || 0), shootMs: state.shootMs };
  }
  try { execFileSync("ffmpeg", ["-hide_banner", "-encoders"], { stdio: "pipe" }); } catch { throw new ClaygenError("Loops need ffmpeg on the PATH."); }
  const state = await inBrowser(`viewer/shot.html?${q}&frames=all`, files, "claygenShot", { evalToFile: "JSON.stringify(window.claygenFrames)" });
  const frames = JSON.parse(JSON.parse(state.data.replace(/^[^"[]*/, "")) || "[]");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "claygen-frames-"));
  try {
    frames.forEach((d, i) => fs.writeFileSync(path.join(tmp, `f${String(i).padStart(4, "0")}.png`), Buffer.from(d.split(",")[1], "base64")));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-framerate", String(state.fps || 12), "-i", path.join(tmp, "f%04d.png"), "-loop", "0", "-quality", "85", out], { stdio: "pipe" });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { success: true, out, size: [w, h], clip, frames: frames.length, fps: state.fps || 12 };
}

async function cmdInspect(opts) {
  const t = resolveTarget(opts, opts._[1]);
  const { readGlb } = await import(libUrl("glb.js"));
  const { json, accessor } = readGlb(fs.readFileSync(t.file));
  let triangles = 0;
  for (const m of json.meshes || []) for (const p of m.primitives) triangles += (p.indices != null ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION].count) / 3;
  const ext = (json.scenes && json.scenes[0] && json.scenes[0].extras && json.scenes[0].extras.claygen) || {};
  const clips = (json.animations || []).map((a) => {
    const times = a.samplers.length ? accessor(a.samplers[0].input) : [];
    return { name: a.name, frames: times.length, loop: !!(a.extras && a.extras.loop), stepped: a.samplers.every((s) => s.interpolation === "STEP") };
  });
  return { success: true, glb: t.file, bytes: fs.statSync(t.file).size, height: ext.height ?? (t.info && t.info.height) ?? null, triangles, nodes: (json.nodes || []).length, parts: (json.nodes || []).filter((n) => !/\.clay$/.test(n.name) && n.name !== t.name).map((n) => n.name), materials: (json.materials || []).length, clips, warnings: (t.info && t.info.warnings) || [] };
}

async function cmdKit(opts) {
  const dest = opts._[1];
  if (!dest) throw new ClaygenError("Name a folder: claygen kit <folder> (for example game/vendor/claygen)");
  const out = path.resolve(dest);
  const copies = [["kit", "kit"], ["vendor", "three"]];
  if (opts["dry-run"]) return { success: true, dryRun: true, into: out, folders: copies.map((c) => c[1]) };
  for (const [from, to] of copies) fs.cpSync(path.join(SKILL_DIR, from), path.join(out, to), { recursive: true });
  return { success: true, into: out, kit: path.join(out, "kit"), three: path.join(out, "three"), note: "Point the page's import map at three/three.module.js and three/addons/, relative to the page (see references/runtime.md)." };
}

// --- Scenes ------------------------------------------------------------------------------------

const kitUrl = (f) => pathToFileURL(path.join(SKILL_DIR, "kit", f)).href;
const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

async function cmdScene(opts) {
  const file = opts._[1];
  if (!file) throw new ClaygenError("Name a scene file: claygen scene <scene.js>");
  if (!fs.existsSync(file)) throw new ClaygenError(`File not found: ${file}`);
  const abs = path.resolve(file);
  const mod = await import(`${pathToFileURL(abs).href}?t=${Date.now()}`);
  const { checkScene, loopFrames } = await import(kitUrl("scene-plan.js"));
  const meta = mod.meta || {};
  // The models: by name, made with make in --dir; or a .glb path, relative to the scene file.
  const have = {}, sources = {}, errors = [];
  for (const m of (mod.scene && Array.isArray(mod.scene.models) ? mod.scene.models : [])) {
    if (!m || typeof m.model !== "string" || m.model in sources) continue;
    if (/\.glb$/i.test(m.model)) {
      const f = path.resolve(path.dirname(abs), m.model);
      if (fs.existsSync(f)) { sources[m.model] = f; have[m.model] = null; } else errors.push(`${m.model}: file not found.`);
      continue;
    }
    const dir = path.join(baseDir(opts), m.model), glb = path.join(dir, `${m.model}.glb`);
    if (!fs.existsSync(glb)) continue;
    const j = readJson(path.join(dir, "claygen.json"));
    sources[m.model] = glb;
    have[m.model] = j ? { height: j.height, clips: j.clips || [], volumes: j.volumes || null, anchors: (j.parts || []).map((p) => p.name) } : null;
  }
  const check = checkScene(mod, have);
  errors.push(...check.errors);
  if (errors.length) throw new ClaygenError(errors.join(" "));
  const name = safeName(meta.name);
  const out = path.resolve(opts.out || path.join("scenes", name));
  const seconds = opts.seconds != null ? Number(opts.seconds) : null;
  if (seconds != null && !(seconds > 0)) throw new ClaygenError("--seconds must be a positive number.");
  const [w, h] = SIZES[opts.size || "wide"] || String(opts.size).split("x").map(Number);
  if (!(w > 0 && h > 0)) throw new ClaygenError(`Unknown --size ${opts.size}: use ${Object.keys(SIZES).join(", ")} or WxH.`);
  const frames = loopFrames(check.specs, have, { seconds: seconds ?? (mod.scene.seconds ?? null) });
  const embed = !!opts.embed;
  const fileOf = {};
  const taken = new Set();
  for (const [model, src] of Object.entries(sources)) {
    const base = safeName(path.basename(src, ".glb"));
    let n = base; for (let v = 2; taken.has(n); v++) n = `${base}-${v}`;
    taken.add(n); fileOf[model] = `models/${n}.glb${embed ? ".json" : ""}`;
  }
  const record = path.join(out, "claygen-scene.json");
  if (fs.existsSync(out) && fs.readdirSync(out).length && !fs.existsSync(record)) throw new ClaygenError(`${out} already has other things in it: choose another --out.`);
  const plan = { name, out, page: path.join(out, "index.html"), still: opts["no-render"] ? null : path.join(out, "renders", "still.png"), loop: opts["no-render"] ? null : path.join(out, "renders", "loop.webp"), loopSheet: opts["no-render"] ? null : path.join(out, "renders", "loop-sheet.png"), models: Object.keys(sources), frames, seconds: +(frames / 12).toFixed(3), size: [w, h], embed };
  if (opts["dry-run"]) return { success: true, dryRun: true, ...plan };

  // The folder: the page, the scene file, the models, and the kit with three.js. Nothing from outside it.
  say(`claygen: writing the scene folder ${out}...`);
  if (fs.existsSync(record)) fs.rmSync(path.join(out, "models"), { recursive: true, force: true });
  fs.mkdirSync(path.join(out, "models"), { recursive: true });
  fs.cpSync(path.join(SKILL_DIR, "kit"), path.join(out, "vendor", "claygen", "kit"), { recursive: true });
  fs.cpSync(path.join(SKILL_DIR, "vendor"), path.join(out, "vendor", "claygen", "three"), { recursive: true });
  for (const [model, src] of Object.entries(sources)) {
    const dest = path.join(out, fileOf[model]);
    if (embed) fs.writeFileSync(dest, JSON.stringify({ glb: fs.readFileSync(src).toString("base64") }));
    else fs.copyFileSync(src, dest);
  }
  fs.copyFileSync(abs, path.join(out, "scene.js"));
  const title = meta.title || name.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  const page = fs.readFileSync(path.join(SKILL_DIR, "viewer", "scene.html"), "utf8")
    .replaceAll("{{TITLE}}", () => escHtml(title))
    .replace("{{CONFIG}}", () => JSON.stringify({ files: fileOf, seconds }).replace(/</g, "\\u003c"));
  fs.writeFileSync(plan.page, page);
  const models = check.specs.map((s) => ({ id: s.id, model: s.model, file: fileOf[s.model], height: s.height ?? (have[s.model] && have[s.model].height) ?? null, scale: s.scale, clip: s.clip ?? null, still: !!s.still || s.clip == null, hero: !!s.hero }));
  const rec = { name, title, claygenVersion: VERSION, createdAt: new Date().toISOString(), scene: "scene.js", page: "index.html", models, loop: { frames, fps: 12, seconds: plan.seconds }, embed, private: !!meta.private, renders: {}, warnings: [], notes: [], motion: null };
  const save = () => fs.writeFileSync(record, `${JSON.stringify(rec, null, 2)}\n`);
  save();
  const open = `python3 -m http.server 8000 --bind 127.0.0.1 --directory ${JSON.stringify(out)}  (then open http://127.0.0.1:8000)`;
  if (opts["no-render"]) return { success: true, ...plan, warnings: [], open, private: rec.private };

  // The still, the motion check and the loop, all from the page itself in its shoot mode.
  let ffmpeg = true;
  try { execFileSync("ffmpeg", ["-hide_banner", "-version"], { stdio: "pipe" }); } catch { ffmpeg = false; }
  const [lw, lh] = [Math.round(w / 2 / 2) * 2, Math.round(h / 2 / 2) * 2];
  const png = (d) => Buffer.from(String(d).split(",")[1] || "", "base64");
  let msPerFrame = null;
  say("claygen: opening the scene in the browser...");
  // Time limits from what the scene costs: loading grows with its models; every later step with how long
  // the still took (the first frame also compiles the shaders, so it's the slowest).
  const wait = 60 + 30 * Object.keys(sources).length;
  const state = await inBrowser(`index.html?shoot&w=${w}&h=${h}`, {}, "claygenScene", { root: out, wait, work: async (value) => {
    fs.mkdirSync(path.join(out, "renders"), { recursive: true });
    say("claygen: the still...");
    let t0 = Date.now();
    fs.writeFileSync(plan.still, png(await value("__scene.shot(0)", 300000)));
    const stillMs = Date.now() - t0, frameLimit = Math.max(60000, stillMs * 4);
    say(`  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    say("claygen: the motion check (frames 5 and 6, one cause off at a time)...");
    rec.motion = await value("__scene.motion(5)", Math.max(120000, stillMs * 12 * 3));   // 12 renders
    if (!ffmpeg) { rec.warnings.push("no loop: it needs ffmpeg on the PATH"); plan.loop = plan.loopSheet = null; return; }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "claygen-scene-"));
    try {
      t0 = Date.now();
      for (let f = 0; f < frames; f++) {
        fs.writeFileSync(path.join(tmp, `f${String(f).padStart(4, "0")}.png`), png(await value(`__scene.shot(${f} / 12, ${lw}, ${lh})`, frameLimit)));
        say(`  loop frame ${f + 1} of ${frames}`);
      }
      msPerFrame = Math.round((Date.now() - t0) / frames);
      execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-framerate", "12", "-i", path.join(tmp, "f%04d.png"), "-loop", "0", "-quality", "82", plan.loop], { stdio: "pipe" });
      // Eight frames from across the loop on one sheet, to check by eye (a WebP shows only its first frame).
      const every = Math.max(1, Math.floor(frames / 8));
      execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", path.join(tmp, "f%04d.png"), "-vf", `select=not(mod(n\\,${every})),tile=4x2:padding=4:color=black`, "-frames:v", "1", plan.loopSheet], { stdio: "pipe" });
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  } });
  rec.warnings.unshift(...(state.warnings || []));
  rec.notes = state.notes || [];
  rec.triangles = state.triangles;
  rec.unit = state.unit;
  // The set should hold still between frames: under 0.1% of its pixels changing strongly (claygen#10).
  const setMotion = rec.motion ? Math.max(...Object.values(rec.motion.set).map((r) => r.strong)) : null;
  if (setMotion != null && setMotion > 0.001) {
    const worst = Object.entries(rec.motion.set).sort((a, b) => b[1].strong - a[1].strong)[0][0];
    rec.warnings.push(`the set moves between frames: ${(setMotion * 100).toFixed(2)}% of the ${worst} region's pixels change strongly (aim under 0.1%); see motion in claygen-scene.json`);
  }
  rec.renders = { still: "renders/still.png", loop: plan.loop ? "renders/loop.webp" : null, loopSheet: plan.loopSheet ? "renders/loop-sheet.png" : null, size: [w, h], loopSize: [lw, lh] };
  save();
  return { success: true, ...plan, triangles: rec.triangles, unit: rec.unit, setMotion, msPerLoopFrame: msPerFrame, warnings: rec.warnings, notes: rec.notes, open, private: rec.private, creditsUsed: 0 };
}

// --- Sprites -------------------------------------------------------------------------------------

async function cmdSprites(opts) {
  const t = resolveTarget(opts, opts._[1]);
  const angle = opts.angle || "side", dirs = opts.dirs != null ? Number(opts.dirs) : 1, size = opts.size != null ? Number(opts.size) : 256;
  if (!["side", "three-quarter", "top"].includes(angle)) throw new ClaygenError("--angle is side, three-quarter or top.");
  if (![1, 4, 8].includes(dirs)) throw new ClaygenError("--dirs is 1, 4 or 8.");
  if (!(Number.isInteger(size) && size >= 32 && size <= 1024)) throw new ClaygenError("--size for sprites is a frame height in pixels, 32 to 1024.");
  const tall = opts["height-px"] != null ? Number(opts["height-px"]) : null;
  if (tall != null && opts.size != null) throw new ClaygenError("Give --height-px (the model's height) or --size (the frame's), not both.");
  if (tall != null && !(Number.isInteger(tall) && tall >= 16 && tall <= 1024)) throw new ClaygenError("--height-px is the model's height in pixels, 16 to 1024.");
  const out = path.resolve(opts.out || path.join(t.dir, "sprites"));
  const light = opts.light || (t.info && t.info.look && t.info.look.light) || "studio";
  // Attach points come from the model's claygen.json; a lone .glb without one has its empty nodes found in the page.
  const attach = t.info && Array.isArray(t.info.parts) ? t.info.parts.filter((p) => p.attach).map((p) => p.name) : null;
  const q = `glb=/model.glb&angle=${angle}&dirs=${dirs}&size=${size}${tall ? `&heightPx=${tall}` : ""}&shadow=${opts["no-shadow"] ? 0 : 1}&light=${encodeURIComponent(light)}${opts.clips ? `&clips=${encodeURIComponent(opts.clips)}` : ""}${attach ? `&attach=${encodeURIComponent(attach.join(","))}` : ""}`;
  if (opts["dry-run"]) return { success: true, dryRun: true, glb: t.file, out, angle, dirs, ...(tall ? { heightPx: tall } : { size }), shadow: !opts["no-shadow"] };
  const { bothBoxes } = await import(pathToFileURL(path.join(SKILL_DIR, "viewer", "sprite-points.js")).href);
  const files = {}, sheets = {}, opaque = {};
  let bytes = 0;
  const state = await inBrowser(`viewer/sprites.html?${q}`, { "/model.glb": t.file }, "claygenSprites", { work: async (value, st) => {
    fs.mkdirSync(out, { recursive: true });
    for (const c of st.clips) for (const d of st.dirs) {
      const file = `${t.name}-${c.name}${dirs > 1 ? `-${d}` : ""}.png`;
      const strip = await value(`__sprites.strip(${JSON.stringify(c.name)}, ${JSON.stringify(d)})`, 300000);
      const buf = Buffer.from(String(strip.png).split(",")[1] || "", "base64");
      fs.writeFileSync(path.join(out, file), buf); bytes += buf.length;
      (files[c.name] ||= {})[d] = file; (opaque[c.name] ||= {})[d] = strip.opaque;
      say(`  ${file}`);
    }
  } });
  for (const c of state.clips) sheets[c.name] = { frames: c.frames, fps: c.fps, loop: c.loop, ...(c.stride ? { stride: c.stride } : {}), files: files[c.name],
    // What shows, in a frame's pixels: every frame of the clip, all its directions; and each direction's own when there are several.
    opaque: Object.values(opaque[c.name]).reduce(bothBoxes, null), ...(dirs > 1 ? { opaqueByDirection: opaque[c.name] } : {}),
    ...(state.attach && state.attach[c.name] ? { attach: state.attach[c.name] } : {}) };
  const record = { name: t.name, claygenVersion: VERSION, angle, frame: state.frame, anchor: state.anchor, height: state.height, heightPx: state.heightPx,
    directions: state.dirs,
    mirror: dirs === 1 ? "The strips face right; flip them for left (the light flips with them)." : null, shadow: !opts["no-shadow"], clips: sheets, bytes };
  fs.writeFileSync(path.join(out, `${t.name}.json`), `${JSON.stringify(record, null, 2)}\n`);
  return { success: true, out, json: path.join(out, `${t.name}.json`), frame: state.frame, anchor: state.anchor, height: state.height, heightPx: state.heightPx, directions: state.dirs, clips: Object.keys(sheets), bytes, kb: Math.round(bytes / 1024) };
}

// --- View ----------------------------------------------------------------------------------------

async function cmdView(opts) {
  const t = resolveTarget(opts, opts._[1]);
  const port = opts.port != null ? Number(opts.port) : 8738;
  if (!(Number.isInteger(port) && port > 0 && port < 65536)) throw new ClaygenError("--port must be a port number.");
  const light = opts.light || (t.info && t.info.look && t.info.look.light) || "studio";
  const url = `http://127.0.0.1:${port}/viewer/view.html?glb=/model.glb&light=${encodeURIComponent(light)}`;
  if (opts["dry-run"]) return { success: true, dryRun: true, glb: t.file, url };
  const server = await serve({ "/model.glb": t.file }, SKILL_DIR, port).catch((e) => {
    throw new ClaygenError(e.code === "EADDRINUSE" ? `Port ${port} is busy: choose another with --port.` : String(e.message || e));
  });
  emit({ success: true, glb: t.file, url, note: "Open the address in your browser. It's served to this computer only; press Ctrl-C to stop." });
  say(`claygen: viewing ${t.name} at ${url} (Ctrl-C to stop)`);
  await new Promise((done) => { const stop = () => { server.close(); done(); }; process.once("SIGINT", stop); process.once("SIGTERM", stop); });
  return null;
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { emit({ success: false, error: e.message }); process.exitCode = 1; return; }
  if (opts.version) { emit({ success: true, version: VERSION }); return; }
  const cmd = opts._[0];
  if (!cmd || opts.help || cmd === "help") { process.stdout.write(`${HELP}\n`); return; }
  const commands = { make: cmdMake, preview: cmdPreview, render: cmdRender, inspect: cmdInspect, kit: cmdKit, scene: cmdScene, view: cmdView, sprites: cmdSprites };
  try {
    if (!commands[cmd]) throw new ClaygenError(`Unknown command: ${cmd}. Run --help for the list.`);
    const out = await commands[cmd](opts);
    if (out) emit(out);
  } catch (e) {
    emit({ success: false, error: e instanceof ClaygenError ? e.message : String(e && e.stack || e) });
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { parseArgs, safeName, VERSION, HELP };
