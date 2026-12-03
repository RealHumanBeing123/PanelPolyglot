const { contextBridge, ipcRenderer } = require("electron");
const call = (ch) => (args) => ipcRenderer.invoke(ch, args);
contextBridge.exposeInMainWorld("api", {
  ocrSpace: call("ocr:space"),
  translateDeepL: call("tr:deepl"),
  translateMyMemory: call("tr:mymemory"),
  ollama: call("tr:ollama"),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (s) => ipcRenderer.invoke("settings:save", s),
  openImages: () => ipcRenderer.invoke("file:openImages"),
  saveFile: call("file:save"),
  saveFolder: call("file:saveFolder"),
  resourcesInfo: () => ipcRenderer.invoke("res:info"),
});
