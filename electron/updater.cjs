// Update checks for the installed Windows app (electron-updater reads the releases of the GitHub repo in package.json "build.publish").
// Nothing is downloaded until the person clicks Download. The portable build cannot replace itself.
const { app, ipcMain } = require("electron");

let autoUpdater = null;
let send = () => {};
let latest = { state: "idle" };

function setStatus(s) { latest = s; send(s); }

function load() {
  if (autoUpdater) return autoUpdater;
  ({ autoUpdater } = require("electron-updater"));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () => setStatus({ state: "checking" }));
  autoUpdater.on("update-available", (i) => setStatus({ state: "available", version: i.version }));
  autoUpdater.on("update-not-available", () => setStatus({ state: "none" }));
  autoUpdater.on("download-progress", (p) => setStatus({ state: "downloading", percent: Math.round(p.percent || 0) }));
  autoUpdater.on("update-downloaded", (i) => setStatus({ state: "ready", version: i.version }));
  autoUpdater.on("error", (e) => setStatus({ state: "error", message: friendly(e) }));
  return autoUpdater;
}

function friendly(e) {
  const m = String((e && e.message) || e).split("\n")[0].slice(0, 200);
  if (/404|not found|private|authenticat|401|403/i.test(m)) return "Could not read the release list. The GitHub releases may be private or none exist yet.";
  if (/net::|ENOTFOUND|ECONN|ETIMEDOUT|offline/i.test(m)) return "No internet connection to check for updates.";
  return m;
}

const unsupported = () => {
  if (!app.isPackaged) return "Updates only work in the installed app, not when running from source.";
  if (process.env.PORTABLE_EXECUTABLE_FILE) return "The portable version cannot update itself. Download the new version from GitHub instead.";
  if (process.platform !== "win32") return "Automatic updates are set up for the Windows installer only.";
  return "";
};

function register(win) {
  send = (s) => { try { if (!win.isDestroyed()) win.webContents.send("update:status", s); } catch { /* window closed */ } };
  ipcMain.handle("update:check", async () => {
    const why = unsupported();
    if (why) { setStatus({ state: "unsupported", message: why }); return latest; }
    try { await load().checkForUpdates(); } catch (e) { setStatus({ state: "error", message: friendly(e) }); }
    return latest;
  });
  ipcMain.handle("update:download", async () => {
    if (unsupported()) return latest;
    try { await load().downloadUpdate(); } catch (e) { setStatus({ state: "error", message: friendly(e) }); }
    return latest;
  });
  ipcMain.handle("update:install", () => { if (!unsupported() && latest.state === "ready") load().quitAndInstall(); return true; });
  ipcMain.handle("update:status", () => latest);
  ipcMain.handle("update:version", () => app.getVersion());
}

/** Quiet check a few seconds after start (only tells the window if something new exists). */
function checkOnStart() {
  setTimeout(async () => {
    if (unsupported()) return;
    try { await load().checkForUpdates(); } catch { /* shown only when the person checks by hand */ }
  }, 8000);
}

module.exports = { register, checkOnStart };
