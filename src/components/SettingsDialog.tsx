import { useEffect, useState } from "react";
import { applyTheme } from "../lib/theme";
import type { Settings } from "../lib/types";

interface Props { settings: Settings; onSave(s: Settings): void; onClose(): void }

export function SettingsDialog({ settings, onSave, onClose }: Props) {
  const [s, setS] = useState<Settings>(settings);
  const [info, setInfo] = useState<{ tessdata: boolean; models: boolean; base: string } | null>(null);
  useEffect(() => { window.api.resourcesInfo().then(setInfo).catch(() => setInfo(null)); }, []);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((o) => ({ ...o, [k]: v }));
  const close = () => { applyTheme(settings.theme); onClose(); }; // undo the live preview if cancelled
  const offlineOcr = s.ocrProvider === "tesseract", offlineTr = s.translateProvider === "opusmt";

  return (
    <div className="modal-bg" onPointerDown={close}>
      <div className="modal" onPointerDown={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <h3>Reading the text (OCR)</h3>
        <div className="form">
          <label>Reader</label>
          <select className="field" value={s.ocrProvider} onChange={(e) => set("ocrProvider", e.target.value as Settings["ocrProvider"])}>
            <option value="ocrspace">Online — OCR.space</option>
            <option value="tesseract">Offline — Tesseract (horizontal + vertical)</option>
          </select>
          <label>Language in the image</label>
          <select className="field" value={s.sourceLang} onChange={(e) => set("sourceLang", e.target.value as Settings["sourceLang"])}>
            <option value="jpn">Japanese</option><option value="kor">Korean</option>
            <option value="chs">Chinese (Simplified)</option><option value="cht">Chinese (Traditional)</option>
            <option value="eng">English</option><option value="auto">Auto-detect (OCR.space engine 2 only)</option>
          </select>
          {!offlineOcr && (<>
            <label>OCR.space API key</label>
            <input className="field" type="password" placeholder="leave empty to use the shared demo key" value={s.ocrSpaceKey} onChange={(e) => set("ocrSpaceKey", e.target.value)} />
            <div className="hint">Free key at ocr.space/ocrapi/freekey. The shared demo key is heavily rate-limited.</div>
            <label>OCR engine</label>
            <select className="field" value={s.ocrEngine} onChange={(e) => set("ocrEngine", e.target.value as Settings["ocrEngine"])}>
              <option value="2">Engine 2 (best for Japanese / Asian text)</option>
              <option value="1">Engine 1</option>
              <option value="3">Engine 3</option>
            </select>
            <label>Long pages: tile height</label>
            <input className="field" type="number" min={800} max={6000} step={100} value={s.tileHeight} onChange={(e) => set("tileHeight", Number(e.target.value) || 2400)} />
            <div className="hint">Tall webtoon strips are cut into overlapping pieces this high so each stays under the 1 MB limit.</div>
          </>)}
        </div>

        <h3>Translating</h3>
        <div className="form">
          <label>Translator</label>
          <select className="field" value={s.translateProvider} onChange={(e) => set("translateProvider", e.target.value as Settings["translateProvider"])}>
            <option value="deepl">Online — DeepL API (free plan works)</option>
            <option value="mymemory">Online — MyMemory (free, no key)</option>
            <option value="ollama">Local AI — Ollama (best offline quality)</option>
            <option value="opusmt">Offline — small built-in model (Opus-MT)</option>
          </select>
          {s.translateProvider === "deepl" && (<>
            <label>DeepL API key</label>
            <input className="field" type="password" placeholder="xxxxxxxx-xxxx-…:fx" value={s.deeplKey} onChange={(e) => set("deeplKey", e.target.value)} />
            <div className="hint">Free keys end in “:fx” (500,000 characters / month).</div>
          </>)}
          {s.translateProvider === "mymemory" && (<>
            <label>Email (optional)</label>
            <input className="field" value={s.myMemoryEmail} onChange={(e) => set("myMemoryEmail", e.target.value)} />
            <div className="hint">Giving an email raises MyMemory's free daily limit.</div>
          </>)}
          {s.translateProvider === "ollama" && (<>
            <label>Ollama address</label>
            <input className="field" value={s.ollamaUrl} onChange={(e) => set("ollamaUrl", e.target.value)} />
            <label>Model</label>
            <input className="field" value={s.ollamaModel} onChange={(e) => set("ollamaModel", e.target.value)} />
            <div className="hint">Install Ollama, then run “ollama pull qwen2.5:7b” once. Also picks the font mood for each bubble.</div>
          </>)}
          <label>Translate into</label>
          <select className="field" value={s.targetLang} onChange={(e) => set("targetLang", e.target.value)}>
            <option value="EN">English</option>
          </select>
        </div>

        <h3>Cleaning</h3>
        <div className="form">
          <label>Remove original text</label>
          <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={s.autoClean} onChange={(e) => set("autoClean", e.target.checked)} /> Automatically wipe the old text after scanning</label>
        </div>

        <h3>Appearance</h3>
        <div className="form">
          <label htmlFor="pp-theme">Theme</label>
          <select id="pp-theme" className="field" value={s.theme} onChange={(e) => { const t = e.target.value as Settings["theme"]; set("theme", t); applyTheme(t); }}>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
            <option value="system">Match Windows</option>
          </select>
        </div>

        {(offlineOcr || offlineTr) && (
          <>
            <h3>Offline files</h3>
            <p style={{ fontSize: 13, margin: "0 0 6px" }}>
              Offline reader data: <b className={info?.tessdata ? "status-ok" : "status-bad"}>{info?.tessdata ? "installed" : "missing"}</b> · Offline translator model: <b className={info?.models ? "status-ok" : "status-bad"}>{info?.models ? "installed" : "missing"}</b>
            </p>
            {(!info?.tessdata || !info?.models) && <p className="muted" style={{ fontSize: 12, margin: 0 }}>Run <code>npm run fetch-models</code> in the project folder once (needs internet), then restart the app.</p>}
          </>
        )}

        <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
          <button className="btn secondary" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={() => onSave(s)}>Save settings</button>
        </div>
      </div>
    </div>
  );
}
