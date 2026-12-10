const { contextBridge, ipcRenderer } = require("electron");
const call = (ch) => (args) => ipcRenderer.invoke(ch, args);
contextBridge.exposeInMainWorld("api", {
  ocrSpace: call("ocr:space"),
  translateDeepL: call("tr:deepl"),
  translateMyMemory: call("tr:mymemory"),
  ollama: call("tr:ollama"),
  svcOcr: call("svc:ocr"),
  svcTranslate: call("svc:translate"),
  svcUsage: call("svc:usage"),
  loadStore: (name) => ipcRenderer.invoke("store:load", name),
  saveStore: (name, data) => ipcRenderer.invoke("store:save", { name, data }),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (s) => ipcRenderer.invoke("settings:save", s),
  openProject: () => ipcRenderer.invoke("file:openProject"),
  openImages: () => ipcRenderer.invoke("file:openImages"),
  saveFile: call("file:save"),
  saveFolder: call("file:saveFolder"),
  resourcesInfo: () => ipcRenderer.invoke("res:info"),
});
