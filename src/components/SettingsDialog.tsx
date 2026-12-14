import { useCallback, useEffect, useState } from "react";
import { UpdateControls } from "./UpdateControls";
import { testSetup, type TestResult } from "../lib/selftest";
import { credsFor, isDemoCreds, providerById, usableServices, withCreds } from "../lib/providers";
import { applyTheme } from "../lib/theme";
import type { Settings } from "../lib/types";
import { ServiceCreds, ServicePicker, UsageOverview, type UsageInfo } from "./ServiceFields";

interface Props { settings: Settings; onSave(s: Settings): void; onClose(): void; onOpenKnowledge(): void }

export function SettingsDialog({ settings, onSave, onClose, onOpenKnowledge }: Props) {
  const [s, setS] = useState<Settings>(settings);
  const [info, setInfo] = useState<{ tessdata: boolean; models: boolean; base: string } | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  useEffect(() => { window.api.resourcesInfo().then(setInfo).catch(() => setInfo(null)); }, []);
  const loadUsage = useCallback(() => { window.api.svcUsage({ deeplKey: s.deeplKey }).then(setUsage).catch(() => setUsage({ used: {}, live: null, month: "" })); }, [s.deeplKey]);
  useEffect(() => { loadUsage(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tests, setTests] = useState<TestResult[] | null>(null);
  const [testing, setTesting] = useState(false);
  const runTests = async () => { setTesting(true); setTests([]); try { await testSetup(s, window.api, (r) => setTests((o) => [...(o ?? []), r])); } finally { setTesting(false); window.api.svcUsage({ deeplKey: s.deeplKey }).then(setUsage).catch(() => {}); } };
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((o) => ({ ...o, [k]: v }));
  const close = () => { applyTheme(settings.theme); onClose(); }; // undo the live preview if cancelled
  const offlineOcr = s.ocrProvider === "tesseract", offlineTr = s.translateProvider === "opusmt";

  return (
    <div className="modal-bg" onPointerDown={close}>
      <div className="modal wide" onPointerDown={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <h3>Reading the text (OCR)</h3>
        <div className="form">
          <label>Reader</label>
          <ServicePicker kind="ocr" s={s} setS={setS} usage={usage} />
          <ServiceCreds kind="ocr" s={s} setS={setS} />
          <label>Language in the image</label>
          <select className="field" value={s.sourceLang} onChange={(e) => set("sourceLang", e.target.value as Settings["sourceLang"])}>
            <option value="jpn">Japanese</option><option value="kor">Korean</option>
            <option value="chs">Chinese (Simplified)</option><option value="cht">Chinese (Traditional)</option>
            <option value="eng">English</option><option value="auto">Auto-detect (OCR.space engine 2 only)</option>
          </select>
          {s.ocrProvider === "ocrspace" && (<>
            <label>OCR engine</label>
            <select className="field" value={s.ocrEngine} onChange={(e) => set("ocrEngine", e.target.value as Settings["ocrEngine"])}>
              <option value="2">Engine 2 (best for Japanese / Asian text)</option>
              <option value="1">Engine 1</option>
              <option value="3">Engine 3</option>
            </select>
          </>)}
          {!offlineOcr && providerById(s.ocrProvider)?.geometry !== false && (<>
            <label>Long pages: tile height</label>
            <input className="field" type="number" min={800} max={6000} step={100} value={s.tileHeight} onChange={(e) => set("tileHeight", Number(e.target.value) || 2400)} />
            <div className="hint">Tall webtoon strips are cut into overlapping pieces this high so each stays under the services' size limits.</div>
          </>)}
        </div>

        <h3>Translating</h3>
        <div className="form">
          <label>Translator</label>
          <ServicePicker kind="translate" s={s} setS={setS} usage={usage} />
          <ServiceCreds kind="translate" s={s} setS={setS} />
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

        <h3>Backup services</h3>
        <div className="form">
          <label htmlFor="pp-fb-ocr">If reading fails</label>
          <select id="pp-fb-ocr" className="field" value={s.fallbackOcr} onChange={(e) => set("fallbackOcr", e.target.value)}>
            <option value="">Stop and show the error</option>
            {usableServices("ocr", s).filter((o) => o.id !== s.ocrProvider).map((o) => <option key={o.id} value={o.id}>Continue with {o.label}</option>)}
          </select>
          <label htmlFor="pp-fb-tr">If translating fails</label>
          <select id="pp-fb-tr" className="field" value={s.fallbackTranslate} onChange={(e) => set("fallbackTranslate", e.target.value)}>
            <option value="">Stop and show the error</option>
            {usableServices("translate", s).filter((o) => o.id !== s.translateProvider).map((o) => <option key={o.id} value={o.id}>Continue with {o.label}</option>)}
          </select>
          <div className="hint">A short network hiccup is retried once. If the service has run out of its free allowance, the rest of the batch continues with the backup, so a long job is not left half done. Only services with keys filled in are listed.</div>
        </div>

        <h3>Consistency</h3>
        <div className="form">
          <label>Translation memory</label>
          <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={s.useMemory} onChange={(e) => set("useMemory", e.target.checked)} /> Reuse earlier translations when the same text appears again</label>
          <label>Glossary and memory</label>
          <div><button type="button" className="btn" onClick={onOpenKnowledge}>Open glossary and memory…</button></div>
          <div className="hint">The glossary (for example ルフィ → Luffy) is used with every translation service, whether or not memory is on.</div>
        </div>

        <h3>Test my setup</h3>
        <div className="form">
          <label>Check the keys</label>
          <div>
            <button type="button" className="btn" disabled={testing} onClick={runTests}>{testing ? "Testing…" : "Test my setup"}</button>
            <div className="hint">Sends one tiny request to each chosen service (and its backup): a small test picture for readers, one short word for translators. This uses about one page or a few characters of the free allowance.</div>
            {tests && (
              <ul className="test-list" aria-live="polite">
                {tests.map((t) => <li key={t.kind + t.id} className={t.ok ? "ok" : "bad"}><b>{t.ok ? "✓" : "✗"} {t.label}</b> <span className="muted">· {t.kind}</span><br />{t.detail}</li>)}
              </ul>
            )}
          </div>
        </div>

        <h3>Usage</h3>
        <UsageOverview s={s} usage={usage} onRefresh={loadUsage} />

        <h3>Cleaning</h3>
        <div className="form">
          <label>Sound effects</label>
          <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={s.sfxAuto} onChange={(e) => set("sfxAuto", e.target.checked)} /> Keep short katakana effects (ドーン！) and add a small translated note</label>
          <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={s.contextAware} onChange={(e) => set("contextAware", e.target.checked)} /> Send the other lines of the page to AI translators (Cohere, local AI) so names and tone stay consistent</label>
          <label htmlFor="pp-inpaint">Text over artwork</label>
          <select id="pp-inpaint" className="field" value={s.inpaint} onChange={(e) => set("inpaint", e.target.value as Settings["inpaint"])}>
            <option value="classic">Built-in cleaner (works offline)</option>
            <option value="clipdrop">AI inpainting with Clipdrop (online)</option>
          </select>
          {s.inpaint === "clipdrop" && (<>
            <label htmlFor="pp-clipdrop">Clipdrop API key</label>
            <input id="pp-clipdrop" className="field" type="password" autoComplete="off" spellCheck={false} value={credsFor(s, "clipdrop").apiKey ?? ""} onChange={(e) => setS((o) => withCreds(o, "clipdrop", { apiKey: e.target.value }))} />
            <div className="hint svc-actions"><button type="button" className="linkbtn" onClick={() => setS((o) => withCreds(o, "clipdrop", { apiKey: "demo-apiKey" }))}>Use demo key</button><span>Only the busy areas behind text are sent, one small picture each; flat speech bubbles are still cleaned on this computer. If the service fails, the built-in result is kept. Not yet tried against a live account.</span></div>
            {isDemoCreds(credsFor(s, "clipdrop")) && <div className="hint note demo" role="status">Demo mode: simulated, nothing is sent to the internet and the built-in result is used.</div>}
          </>)}
          <label>Remove original text</label>
          <label style={{ display: "flex", gap: 8 }}><input type="checkbox" checked={s.autoClean} onChange={(e) => set("autoClean", e.target.checked)} /> Replace the original text with a clean fill after scanning (turn off to leave the original text in place, and clean by hand with the Eraser / Inpaint brush)</label>
        </div>

        <h3>Updates</h3>
        <div className="form">
          <label>This app</label>
          <div>
            <UpdateControls />
            <label style={{ display: "flex", gap: 8, marginTop: 8 }}><input type="checkbox" checked={s.autoUpdate} onChange={(e) => set("autoUpdate", e.target.checked)} /> Look for a new version when the app starts</label>
            <div className="hint">New versions come from the GitHub releases page of PanelPolyglot. Nothing is downloaded until you click Download. The portable version cannot update itself.</div>
          </div>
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
