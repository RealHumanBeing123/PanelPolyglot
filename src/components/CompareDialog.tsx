// Side-by-side: translate one text box with two services and keep the better wording.
import { useEffect, useMemo, useState } from "react";
import { credsFor, isConfigured, LOCAL_TRANSLATE, TRANSLATE_PROVIDERS } from "../lib/providers";
import { translateTexts } from "../lib/pipeline";
import type { Knowledge } from "../lib/knowledge";
import type { Settings, TextItem } from "../lib/types";

interface Props {
  item: TextItem;
  settings: Settings;
  kb: Knowledge;
  pageOriginals: string[];
  onPick(text: string): void;
  onClose(): void;
}
interface Result { id: string; label: string; text?: string; error?: string; busy?: boolean }

const LOCAL_LABEL: Record<string, string> = { mymemory: "MyMemory (free, no key)", ollama: "Local AI (Ollama)", opusmt: "Offline model (Opus-MT)" };

export function CompareDialog({ item, settings, kb, pageOriginals, onPick, onClose }: Props) {
  // Services that can run right now: the built-in ones, plus any with keys (or demo keys) filled in.
  const options = useMemo(() => {
    const list = LOCAL_TRANSLATE.map((id) => ({ id, label: LOCAL_LABEL[id] ?? id }));
    for (const p of TRANSLATE_PROVIDERS) if (isConfigured(p, credsFor(settings, p.id))) list.push({ id: p.id, label: p.label });
    if (!list.some((o) => o.id === settings.translateProvider)) {
      const cur = TRANSLATE_PROVIDERS.find((p) => p.id === settings.translateProvider);
      if (cur) list.unshift({ id: cur.id, label: cur.label });
    }
    return list;
  }, [settings]);
  const [a, setA] = useState(settings.translateProvider);
  const [b, setB] = useState(() => options.find((o) => o.id !== settings.translateProvider)?.id ?? "");
  const [res, setRes] = useState<Result[]>([]);
  const labelOf = (id: string) => options.find((o) => o.id === id)?.label ?? id;

  async function run() {
    const ids = [a, b].filter((x, i, arr) => x && arr.indexOf(x) === i);
    setRes(ids.map((id) => ({ id, label: labelOf(id), busy: true })));
    await Promise.all(ids.map(async (id) => {
      let r: Result;
      try {
        const [tr] = await translateTexts([item.original], { ...settings, translateProvider: id }, window.api, () => {}, kb, true, { speakers: [item.speaker], context: pageOriginals });
        const text = (tr?.text ?? "").trim();
        r = text ? { id, label: labelOf(id), text } : { id, label: labelOf(id), error: "The service returned an empty translation." };
      } catch (e) { r = { id, label: labelOf(id), error: e instanceof Error ? e.message : String(e) }; }
      setRes((old) => old.map((x) => (x.id === id ? r : x)));
    }));
  }
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  return (
    <div className="modal-bg" onPointerDown={onClose}>
      <div className="modal" style={{ width: 640 }} role="dialog" aria-label="Compare translations" onPointerDown={(e) => e.stopPropagation()}>
        <h2>Compare translations</h2>
        <p style={{ fontSize: 13, margin: "0 0 10px" }}>Translate this box with two services and keep the one you like. Original: <b className="cmp-src">{item.original}</b></p>
        <div className="cmp-pick">
          <label>First service <select className="field" value={a} onChange={(e) => setA(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
          <label>Second service <select className="field" value={b} onChange={(e) => setB(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
        </div>
        {options.length < 2 && <p className="muted" style={{ fontSize: 12 }}>Add a second service (with its key) in Settings to compare.</p>}
        <div className="row" style={{ margin: "10px 0" }}><button className="btn primary" disabled={!a || !b || a === b || res.some((r) => r.busy)} onClick={run}>{res.some((r) => r.busy) ? "Comparing…" : "Compare"}</button></div>
        <div className="cmp-grid">
          <div className="cmp-card">
            <div className="cmp-h">Current text</div>
            <p>{item.text || <i className="muted">(empty)</i>}</p>
            <button className="btn" onClick={onClose}>Keep this</button>
          </div>
          {res.map((r) => (
            <div className="cmp-card" key={r.id}>
              <div className="cmp-h">{r.label}</div>
              {r.busy ? <p className="muted">Translating…</p> : r.error ? <p className="cmp-err" role="alert">{r.error}</p> : <p>{r.text}</p>}
              <button className="btn primary" disabled={!r.text} onClick={() => r.text && onPick(r.text)}>Use this</button>
            </div>
          ))}
        </div>
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
