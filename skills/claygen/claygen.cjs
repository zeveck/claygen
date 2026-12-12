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
const SIZES = { small: [480, 360], sd: [640, 480], hd: [1280, 720], square: [720, 720] };

const HELP = `claygen ${VERSION}: stop-motion clay models sculpted in code

Usage: node claygen.cjs <command> [target] [options]

Commands
  make <model.js>         Sculpt a model file, bake <name>.glb, write claygen.json and the preview sheet
  preview <name|file.glb> Make the preview sheet again (--clips, --light)
  render <name|file.glb>  A still (--still <frame>) or a loop (--loop, needs ffmpeg) on the set
  inspect <name|file.glb> Size, parts, triangles, clips (instant)
  kit <folder>            Copy the runtime kit and three.js into a game or page

Options
  --dir <path>        Where model folders go (default assets/claygen)
  --name <name>       Folder and file name (default: the model's meta.name)
  --height <meters>   Real height of the model (default: its own units, about 1)
  --detail <x>        Scale every piece's detail (0.5 for quick looks and lighter files)
  --draft             Same as --detail 0.5
  --no-preview        Skip the preview sheet (no browser)
  --reference <file>  A concept picture to show beside the views (default: the model's meta.reference)
  --clips <a,b>       Clips for preview and render
  --clip <name>       The clip for render
  --still <frame>     render: one frame (default 0)
  --loop              render: every frame of --clip as an animated WebP (needs ffmpeg)
  --size <s>          render: small, sd, hd, square or WxH (default small)
  --light <preset>    studio, morning, golden, overcast or night
  --turn <radians>    render: turn the model (default -0.45, three-quarter)
  --out <file>        render: where to write (default <folder>/renders/...)
  --dry-run           Say what would happen, without sculpting or opening a browser
  --version, --help

Previews and renders use playwright-cli (npm install -g @playwright/cli, then npx playwright install chromium).
claygen calls no web service and needs no key.`;

class ClaygenError extends Error {}
const say = (m) => process.stderr.write(`${m}\n`);
const emit = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

function parseArgs(argv) {
  const opts = { _: [] };
  const flags = new Set(["draft", "no-preview", "loop", "dry-run", "version", "help"]);
  const valued = new Set(["dir", "name", "height", "detail", "reference", "clips", "clip", "still", "size", "light", "turn", "out"]);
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

function serve(files) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) { res.writeHead(403); res.end(); return; }
    let url; try { url = decodeURIComponent(req.url.split("?")[0]); } catch { url = null; }
    if (!url || url.includes("\0")) { res.writeHead(400); res.end(); return; }
    let file = files[url];
    if (!file) {
      file = path.join(SKILL_DIR, path.normalize(url));
      if (!file.startsWith(SKILL_DIR + path.sep)) { res.writeHead(403); res.end(); return; }
    }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": types[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", () => ok(server)); });
}

function playwright(args, cwd) {
  return new Promise((ok, fail) => {
    execFile("playwright-cli", args, { encoding: "utf8", timeout: 120000, maxBuffer: 256 * 1024 * 1024, cwd }, (err, stdout, stderr) => {
      if (err && err.code === "ENOENT") { fail(new ClaygenError("Previews and renders need playwright-cli: npm install -g @playwright/cli, then npx playwright install chromium. Use --no-preview to skip.")); return; }
      ok(`${stdout || ""}${stderr || ""}`);
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Open a page, wait for window[flag], optionally screenshot a canvas, and always close the browser.
async function inBrowser(page, files, flag, { screenshot = null, evalToFile = null, wait = 180 } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "claygen-"));
  const config = path.join(tmp, "cli.config.json");
  fs.writeFileSync(config, JSON.stringify({ browser: { browserName: "chromium", launchOptions: { headless: true, args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } }, outputDir: tmp }));
  const server = await serve(files);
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
    await playwright([session, "resize", "4000", "4000"], tmp);
    if (screenshot) {
      fs.mkdirSync(path.dirname(screenshot.file), { recursive: true });
      await playwright([session, "screenshot", screenshot.selector, "--filename", screenshot.file], tmp);
      if (!fs.existsSync(screenshot.file)) throw new ClaygenError("The screenshot wasn't saved.");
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
  const { glb, info } = await bake(mod, { name: folder, height, detailScale, log: (m) => say(`  ${m}`) });
  fs.mkdirSync(path.join(dir, "source"), { recursive: true });
  fs.writeFileSync(plan.glb, glb);
  fs.copyFileSync(abs, path.join(dir, "source", path.basename(abs)));
  const sha1 = sha1Of(abs);
  const record = { name: folder, claygenVersion: VERSION, createdAt: new Date().toISOString(), model: { file: rel(dir, abs), sha1 }, detail: detailScale, ...info, reference: reference ? rel(dir, reference) : null, creditsUsed: 0 };
  if (reference && !fs.existsSync(reference)) record.warnings.push(`the reference picture wasn't found: ${reference}`);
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

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { emit({ success: false, error: e.message }); process.exitCode = 1; return; }
  if (opts.version) { emit({ success: true, version: VERSION }); return; }
  const cmd = opts._[0];
  if (!cmd || opts.help || cmd === "help") { process.stdout.write(`${HELP}\n`); return; }
  const commands = { make: cmdMake, preview: cmdPreview, render: cmdRender, inspect: cmdInspect, kit: cmdKit };
  try {
    if (!commands[cmd]) throw new ClaygenError(`Unknown command: ${cmd}. Run --help for the list.`);
    emit(await commands[cmd](opts));
  } catch (e) {
    emit({ success: false, error: e instanceof ClaygenError ? e.message : String(e && e.stack || e) });
    process.exitCode = 1;
  }
}

if (require.main === module) main();
module.exports = { parseArgs, safeName, VERSION, HELP };
