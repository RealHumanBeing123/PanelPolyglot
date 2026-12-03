// PanelPolyglot desktop shell: opens the window, talks to the internet on the app's behalf
// (OCR.space, DeepL, MyMemory, Ollama) and handles file dialogs and saved settings.
const { app, BrowserWindow, protocol, ipcMain, dialog, safeStorage, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const DEV = !app.isPackaged && process.env.PP_DEV === "1";
const DIST = path.join(__dirname, "..", "dist");
const RES = app.isPackaged ? path.join(process.resourcesPath, "resources") : path.join(__dirname, "..", "resources");
const SETTINGS = () => path.join(app.getPath("userData"), "settings.json");
const SECRET_KEYS = ["ocrSpaceKey", "deeplKey"];
const MIME = { ".wasm": "application/wasm", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".html": "text/html", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".onnx": "application/octet-stream" };

function readSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS(), "utf8"));
    for (const k of SECRET_KEYS) {
      if (raw[k] && raw[k].startsWith("enc:") && safeStorage.isEncryptionAvailable()) {
        try { raw[k] = safeStorage.decryptString(Buffer.from(raw[k].slice(4), "base64")); } catch { raw[k] = ""; }
      }
    }
    return raw;
  } catch { return {}; }
}
function writeSettings(s) {
  const out = { ...s };
  for (const k of SECRET_KEYS) {
    if (out[k] && safeStorage.isEncryptionAvailable()) out[k] = "enc:" + safeStorage.encryptString(out[k]).toString("base64");
  }
  fs.mkdirSync(path.dirname(SETTINGS()), { recursive: true });
  fs.writeFileSync(SETTINGS(), JSON.stringify(out, null, 2));
}

async function timedFetch(url, init, ms = 90000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...init, signal: ctl.signal }); }
  catch (e) { throw new Error(e && e.name === "AbortError" ? "The request timed out." : `Network error: ${e && e.message ? e.message : e}`); }
  finally { clearTimeout(t); }
}

function registerIpc() {
  ipcMain.handle("settings:get", () => readSettings());
  ipcMain.handle("settings:save", (_e, s) => writeSettings(s));

  ipcMain.handle("ocr:space", async (_e, { apiKey, language, engine, image }) => {
    const form = new FormData();
    form.append("apikey", apiKey);
    form.append("language", language);
    form.append("isOverlayRequired", "true");
    form.append("OCREngine", engine);
    form.append("scale", "true");
    form.append("detectOrientation", "false");
    form.append("base64Image", image);
    let res = await timedFetch("https://api.ocr.space/parse/image", { method: "POST", body: form });
    if (res.status >= 500) res = await timedFetch("https://api.ocr.space/parse/image", { method: "POST", body: form });
    if (!res.ok) throw new Error(`OCR.space returned HTTP ${res.status}`);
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
    return j.translations.map((t) => t.text);
  });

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
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }],
    });
    if (r.canceled) return [];
    const mimes = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".bmp": "image/bmp", ".gif": "image/gif" };
    return r.filePaths.map((p) => ({ name: path.basename(p), data: fs.readFileSync(p), mime: mimes[path.extname(p).toLowerCase()] || "image/png" }));
  });

  ipcMain.handle("file:save", async (e, { name, data, filters }) => {
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { defaultPath: path.join(app.getPath("pictures"), name), filters });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(data));
    return r.filePath;
  });

  ipcMain.handle("file:saveFolder", async (e, { files }) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: "Choose a folder for the translated pages", properties: ["openDirectory", "createDirectory"] });
    if (r.canceled || !r.filePaths[0]) return null;
    for (const f of files) fs.writeFileSync(path.join(r.filePaths[0], path.basename(f.name)), Buffer.from(f.data));
    return r.filePaths[0];
  });

  ipcMain.handle("res:info", () => ({
    tessdata: fs.existsSync(path.join(RES, "tessdata", "jpn.traineddata")),
    models: fs.existsSync(path.join(RES, "models")) && fs.readdirSync(path.join(RES, "models")).length > 0,
    base: RES,
  }));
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
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, "preload.cjs") },
  });
  // Only the app itself may be loaded; all internet calls go through the main process above.
  win.webContents.session.webRequest.onBeforeRequest((d, cb) => {
    const u = d.url;
    cb({ cancel: !(u.startsWith("app://") || u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("devtools:") || (DEV && (u.startsWith("http://localhost:5173") || u.startsWith("ws://localhost:5173")))) });
  });
  if (DEV) win.loadURL("http://localhost:5173/");
  else win.loadURL("app://bundle/index.html");
});

app.on("window-all-closed", () => app.quit());
