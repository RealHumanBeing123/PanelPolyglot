// PanelPolyglot desktop shell: opens the window, talks to the internet on the app's behalf
// (OCR.space, DeepL, MyMemory, Ollama) and handles file dialogs and saved settings.
const { app, BrowserWindow, protocol, ipcMain, dialog, safeStorage, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const updater = require("./updater.cjs");
const { runInpaint, runOcr, runTranslate, isDemo } = require("./providers.cjs");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const DEV = !app.isPackaged && process.env.PP_DEV === "1";
const DIST = path.join(__dirname, "..", "dist");
const RES = app.isPackaged ? path.join(process.resourcesPath, "resources") : path.join(__dirname, "..", "resources");
const SETTINGS = () => path.join(app.getPath("userData"), "settings.json");
const SECRET_KEYS = ["ocrSpaceKey", "deeplKey"];
const MIME = { ".wasm": "application/wasm", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".html": "text/html", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".onnx": "application/octet-stream" };

const decryptValue = (v) => {
  if (typeof v === "string" && v.startsWith("enc:") && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(v.slice(4), "base64")); } catch { return ""; }
  }
  return v;
};
const encryptValue = (v) => (v && typeof v === "string" && safeStorage.isEncryptionAvailable() ? "enc:" + safeStorage.encryptString(v).toString("base64") : v);
// Applies fn to every saved password / key: the two older fields and every value inside "creds".
function mapSecrets(obj, fn) {
  const out = { ...obj };
  for (const k of SECRET_KEYS) if (out[k]) out[k] = fn(out[k]);
  if (out.creds && typeof out.creds === "object") {
    out.creds = Object.fromEntries(Object.entries(out.creds).map(([id, c]) => [id, Object.fromEntries(Object.entries(c || {}).map(([f, v]) => [f, fn(v)]))]));
  }
  return out;
}
function readSettings() {
  try { return mapSecrets(JSON.parse(fs.readFileSync(SETTINGS(), "utf8")), decryptValue); } catch { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true });
  fs.writeFileSync(SETTINGS(), JSON.stringify(mapSecrets(s, encryptValue), null, 2));
}

// Small JSON files next to the settings: the glossary, the translation memory and the usage counters.
const STORES = ["glossary", "memory", "voices", "usage"];
const storePath = (name) => path.join(app.getPath("userData"), `${name}.json`);
function loadStore(name, fallback) {
  if (!STORES.includes(name)) throw new Error("Unknown store");
  try { return JSON.parse(fs.readFileSync(storePath(name), "utf8")); } catch { return fallback; }
}
function saveStore(name, data) {
  if (!STORES.includes(name)) throw new Error("Unknown store");
  fs.mkdirSync(path.dirname(storePath(name)), { recursive: true });
  fs.writeFileSync(storePath(name), JSON.stringify(data));
}
// Usage is counted per calendar month (UTC): pages for OCR, characters (or calls) for translation.
const monthKey = () => new Date().toISOString().slice(0, 7);
function addUsage(id, n, demo) {
  if (!n) return;
  const key = demo ? `${id}#demo` : id;
  const u = loadStore("usage", {});
  const cur = u[key] && u[key].period === monthKey() ? u[key].used : 0;
  u[key] = { period: monthKey(), used: cur + n };
  saveStore("usage", u);
}
const CALL_UNIT = new Set(["cohere_translate"]);

async function timedFetch(url, init, ms = 90000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); }
  catch (e) { throw new Error(e && e.name === "AbortError" ? "The request timed out." : `Network error: ${e && e.message ? e.message : e}`); }
  finally { clearTimeout(t); }
}

function registerIpc() {
  ipcMain.handle("settings:get", () => { const s = readSettings(); applySpellLang(s); return s; });
  ipcMain.handle("settings:save", (_e, s) => { applySpellLang(s); return writeSettings(s); });

  ipcMain.handle("ocr:space", async (_e, { apiKey, language, engine, image }) => {
    const form = new FormData();
    form.append("apikey", apiKey);
    form.append("language", language);
    form.append("isOverlayRequired", "true");
    form.append("OCREngine", engine);
    form.append("scale", "true");
    form.append("detectOrientation", "false");
    form.append("base64Image", image);
    // OCR.space's free server is often busy: try up to 4 times, waiting a little longer each time.
    let res = null, lastErr = null;
    for (let i = 0; i < 4; i++) {
      if (i) await new Promise((r) => setTimeout(r, [0, 1500, 4000, 8000][i]));
      try { res = await timedFetch("https://api.ocr.space/parse/image", { method: "POST", body: form }); lastErr = null; } catch (e) { lastErr = e; res = null; continue; }
      if (res.status < 500 && res.status !== 429) break;
    }
    if (!res) throw new Error(`OCR.space could not be reached (${(lastErr && lastErr.message) || "network error"}). Check your internet connection.`);
    if (res.status >= 500 || res.status === 429) throw new Error(`OCR.space is busy or down right now (HTTP ${res.status}). This is on their side, not yours. Wait a minute and press Re-scan, or choose a Backup reader in Settings → Backup services so the app switches automatically.`);
    if (!res.ok) throw new Error(`OCR.space returned HTTP ${res.status}`);
    addUsage("ocrspace", 1, false);
    return await res.json();
  });

  ipcMain.handle("tr:deepl", async (_e, { apiKey, texts, source, target }) => {
    const host = apiKey.trim().endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
    const body = { text: texts, target_lang: target };
    if (source) body.source_lang = source;
    const res = await timedFetch(`https://${host}/v2/translate`, {
      method: "POST",
      headers: { Authorization: `DeepL-Auth-Key ${apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 403) throw new Error("DeepL rejected the API key (403). Check the key in Settings.");
    if (res.status === 456) throw new Error("DeepL monthly character limit reached.");
    if (!res.ok) throw new Error(`DeepL returned HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const j = await res.json();
    addUsage("deepl", texts.reduce((a, t) => a + t.length, 0), false);
    return j.translations.map((t) => t.text);
  });

  // ---- the online OCR / translation services (see providers.cjs) ----
  const ctx = { fetch: (u, i) => timedFetch(u, i, 120000), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
  ipcMain.handle("svc:ocr", async (_e, { provider, creds, image, mime, lang }) => {
    const r = await runOcr(ctx, String(provider), creds || {}, { image, mime, lang });
    addUsage(provider, 1, isDemo(creds));
    return r;
  });
  ipcMain.handle("svc:translate", async (_e, { provider, creds, texts, source, target, notes, context }) => {
    const r = await runTranslate(ctx, String(provider), creds || {}, { texts, source, target, notes, context });
    addUsage(provider, CALL_UNIT.has(provider) ? texts.length : texts.reduce((a, t) => a + t.length, 0), isDemo(creds));
    return r.texts;
  });
  ipcMain.handle("svc:inpaint", async (_e, { provider, creds, image, mask }) => {
    const r = await runInpaint(ctx, String(provider), creds || {}, { image, mask });
    addUsage(provider, 1, isDemo(creds));
    return r;
  });
  // What the usage meters show: local counters for every service, plus DeepL's own live numbers when a key is saved.
  ipcMain.handle("svc:usage", async (_e, { deeplKey } = {}) => {
    const stored = loadStore("usage", {});
    const month = monthKey();
    const used = Object.fromEntries(Object.entries(stored).filter(([, v]) => v.period === month).map(([k, v]) => [k, v.used]));
    let live = null;
    if (deeplKey && !deeplKey.startsWith("demo-")) {
      try {
        const host = deeplKey.trim().endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
        const res = await timedFetch(`https://${host}/v2/usage`, { headers: { Authorization: `DeepL-Auth-Key ${deeplKey.trim()}` } }, 15000);
        if (res.ok) { const j = await res.json(); live = { deepl: { used: j.character_count, limit: j.character_limit } }; }
      } catch { /* offline: fall back to the local counter */ }
    }
    return { used, live, month };
  });
  ipcMain.handle("store:load", (_e, name) => loadStore(name, null));
  ipcMain.handle("store:save", (_e, { name, data }) => saveStore(name, data));

  ipcMain.handle("tr:mymemory", async (_e, { text, source, target, email }) => {
    const parts = text.match(/[\s\S]{1,400}/g) || [];
    let out = "";
    for (const p of parts) {
      const q = new URLSearchParams({ q: p, langpair: `${source}|${target}` });
      if (email) q.set("de", email);
      const res = await timedFetch(`https://api.mymemory.translated.net/get?${q}`, {}, 30000);
      if (!res.ok) throw new Error(`MyMemory returned HTTP ${res.status}`);
      const j = await res.json();
      if (String(j.responseStatus) !== "200") throw new Error(`MyMemory: ${j.responseDetails || "request failed"}`);
      out += j.responseData.translatedText;
    }
    return out;
  });

  ipcMain.handle("tr:ollama", async (_e, { url, model, system, prompt }) => {
    const res = await timedFetch(`${url.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, format: "json", messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
    }, 300000);
    if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}. Is it running and is the model "${model}" installed?`);
    const j = await res.json();
    return j.message?.content ?? "";
  });

  ipcMain.handle("file:openImages", async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: "Open images", properties: ["openFile", "multiSelections"],
      filters: [{ name: "Images, PDFs and comic archives", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif", "pdf", "cbz", "cbr", "zip", "rar"] }, { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }],
    });
    if (r.canceled) return [];
    const mimes = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".bmp": "image/bmp", ".gif": "image/gif" };
    return r.filePaths.map((p) => ({ name: path.basename(p), data: fs.readFileSync(p), mime: mimes[path.extname(p).toLowerCase()] || "application/octet-stream" }));
  });

  ipcMain.handle("file:save", async (e, { name, data, filters }) => {
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: path.join(app.getPath("pictures"), name), filters });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(data));
    return r.filePath;
  });

  ipcMain.handle("file:openProject", async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: "Open project", properties: ["openFile"], filters: [{ name: "PanelPolyglot project", extensions: ["ppproj", "zip"] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return { name: path.basename(r.filePaths[0]), data: fs.readFileSync(r.filePaths[0]) };
  });

  ipcMain.handle("file:saveFolder", async (e, { files }) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: "Choose a folder for the translated pages", properties: ["openDirectory", "createDirectory"] });
    if (r.canceled || !r.filePaths[0]) return null;
    for (const f of files) fs.writeFileSync(path.join(r.filePaths[0], path.basename(f.name)), Buffer.from(f.data));
    return r.filePaths[0];
  });

  // ---- watch a folder: new files are sent to the window, which translates them and sends the result back to be saved ----
  let watch = null;
  const stopWatch = () => { if (watch) { clearInterval(watch.timer); watch = null; } };
  const WATCH_EXT = /\.(png|jpe?g|webp|bmp|gif|pdf|cbz|cbr|zip|rar)$/i;
  ipcMain.handle("watch:pick", async (e, { title }) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title, properties: ["openDirectory", "createDirectory"] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  ipcMain.handle("watch:start", (e, { inDir, outDir, includeExisting }) => {
    stopWatch();
    if (!inDir || !outDir || !fs.existsSync(inDir)) throw new Error("Choose a folder to watch and a folder for the results.");
    fs.mkdirSync(outDir, { recursive: true });
    const wc = e.sender, seen = new Map(); // name -> { size, mtime, sent }
    const list = () => fs.readdirSync(inDir, { withFileTypes: true }).filter((d) => d.isFile() && WATCH_EXT.test(d.name) && !/-translated\.[^.]+$/i.test(d.name));
    if (!includeExisting) for (const d of list()) { const st = fs.statSync(path.join(inDir, d.name)); seen.set(d.name, { size: st.size, mtime: st.mtimeMs, sent: true }); }
    const tick = () => {
      try {
        for (const d of list()) {
          const full = path.join(inDir, d.name), st = fs.statSync(full), prev = seen.get(d.name);
          if (prev && prev.sent && prev.size === st.size && prev.mtime === st.mtimeMs) continue;
          // wait until the file has stopped growing (it may still be being copied)
          if (!prev || prev.size !== st.size || prev.mtime !== st.mtimeMs) { seen.set(d.name, { size: st.size, mtime: st.mtimeMs, sent: false }); continue; }
          prev.sent = true;
          wc.send("watch:file", { name: d.name, data: fs.readFileSync(full) });
        }
      } catch (err) { wc.send("watch:error", String(err && err.message || err)); }
    };
    watch = { timer: setInterval(tick, 2000), outDir };
    return true;
  });
  ipcMain.handle("watch:save", (_e, { name, data }) => {
    if (!watch) throw new Error("Folder watching is not running.");
    const base = path.basename(name), ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
    let target = path.join(watch.outDir, base), n = 2;
    while (fs.existsSync(target)) target = path.join(watch.outDir, `${stem} (${n++})${ext}`);
    fs.writeFileSync(target, Buffer.from(data));
    return path.basename(target);
  });
  ipcMain.handle("watch:stop", () => { stopWatch(); return true; });

  ipcMain.handle("res:info", () => ({
    tessdata: fs.existsSync(path.join(RES, "tessdata", "jpn.traineddata")),
    models: fs.existsSync(path.join(RES, "models")) && fs.readdirSync(path.join(RES, "models")).length > 0,
    base: RES,
  }));
}

/** The update checker (main process only) may reach GitHub's release files; nothing else is added. */
function isUpdateHost(u) {
  try { const h = new URL(u).hostname; return u.startsWith("https://") && (h === "github.com" || h === "api.github.com" || h.endsWith(".githubusercontent.com")); } catch { return false; }
}

function serve(root, rel) {
  const file = path.resolve(root, "." + rel);
  if (!file.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response("Not found", { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { "content-type": MIME[path.extname(file)] || "application/octet-stream" } });
}

app.whenReady().then(() => {
  registerIpc();
  protocol.handle("app", (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    if (/^\/(tessdata|models)\//.test(p)) return serve(RES, p);
    return serve(DIST, p === "/" ? "/index.html" : p);
  });
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1500, height: 950, minWidth: 1000, minHeight: 650,
    title: "PanelPolyglot", backgroundColor: "#1c1d22", autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, spellcheck: true, preload: path.join(__dirname, "preload.cjs") },
  });
  // Only the app itself may be loaded; all internet calls go through the main process above.
  win.webContents.session.webRequest.onBeforeRequest((d, cb) => {
    const u = d.url;
    cb({ cancel: !(u.startsWith("app://") || isUpdateHost(u) || u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("devtools:") || (DEV && (u.startsWith("http://localhost:5173") || u.startsWith("ws://localhost:5173")))) });
  });
  updater.register(win);
  try { if (readSettings().autoUpdate !== false) updater.checkOnStart(); } catch { updater.checkOnStart(); }
  if (DEV) win.loadURL("http://localhost:5173/");
  else win.loadURL("app://bundle/index.html");
});

app.on("window-all-closed", () => app.quit());
