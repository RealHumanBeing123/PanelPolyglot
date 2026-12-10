// The "choose a service" part of Settings: the dropdown, a small usage meter beside it, the key fields,
// and the "Use demo key" link. Used once for reading text and once for translating.
import { credsFor, demoCreds, isConfigured, isDemoCreds, meterOf, missingFields, OCR_PROVIDERS, providerById, TRANSLATE_PROVIDERS, unitWord, withCreds, type Provider } from "../lib/providers";
import type { Settings } from "../lib/types";

export interface UsageInfo { used: Record<string, number>; live: { deepl?: { used: number; limit: number } } | null; month: string }

const nf = (n: number) => n.toLocaleString("en-US");

/** A thin bar: how much of the free allowance has been used this month. */
export function UsageMeter({ p, usage, demo }: { p: Provider; usage: UsageInfo | null; demo: boolean }) {
  if (!usage) return <span className="meter muted" aria-label="Usage not loaded yet">…</span>;
  const live = !demo && p.id === "deepl" ? usage.live?.deepl : undefined;
  const used = live ? live.used : usage.used[demo ? `${p.id}#demo` : p.id] ?? 0;
  const m = meterOf(p, used, live ? live.limit : undefined);
  const source = live ? "Read live from DeepL." : demo ? "Simulated calls made with the demo key." : "Counted by this app on this computer. Your account may show more if you also use the service elsewhere.";
  const tip = `${p.free.text} ${source} Counts reset each month (${usage.month}).`;
  if (!m.limit) {
    return (
      <span className="meter" title={tip}>
        <span className="meter-text"><b>{nf(used)}</b> {unitWord(p.free.unit, used)} this month{demo ? " (demo)" : ""}</span>
        <span className="meter-sub">No fixed free number</span>
      </span>
    );
  }
  const level = m.frac >= 1 ? "full" : m.frac >= 0.8 ? "high" : "";
  return (
    <span className="meter" title={tip}>
      <span className="meter-text"><b>{nf(used)}</b> / {nf(m.limit)} {unitWord(p.free.unit)}{demo ? " (demo)" : ""}</span>
      <span className={`meter-bar ${level}`} role="progressbar" aria-valuemin={0} aria-valuemax={m.limit} aria-valuenow={Math.min(used, m.limit)} aria-label={`${p.label} free allowance used`}><i style={{ width: `${Math.max(m.frac * 100, used > 0 ? 2 : 0)}%` }} /></span>
      <span className="meter-sub">{m.frac >= 1 ? "Free allowance used up" : `${nf(m.left ?? 0)} left free`}{live ? " · live" : ""}</span>
    </span>
  );
}

interface Props {
  kind: "ocr" | "translate";
  s: Settings;
  setS(fn: (o: Settings) => Settings): void;
  usage: UsageInfo | null;
}

export function ServicePicker({ kind, s, setS, usage }: Props) {
  const key = kind === "ocr" ? "ocrProvider" : "translateProvider";
  const id = s[key];
  const p = providerById(id);
  const demo = !!p && isDemoCreds(credsFor(s, id));
  const online = kind === "ocr" ? OCR_PROVIDERS : TRANSLATE_PROVIDERS;
  return (
    <div className="svc-pick">
      <select className="field" aria-label={kind === "ocr" ? "Reading service" : "Translation service"} value={id} onChange={(e) => setS((o) => ({ ...o, [key]: e.target.value }))}>
        <optgroup label="Online — uses your own account">
          {online.map((x) => <option key={x.id} value={x.id}>{x.label}{isConfigured(x, credsFor(s, x.id)) ? "  ✓" : ""}</option>)}
        </optgroup>
        <optgroup label={kind === "ocr" ? "On this computer" : "Free and local"}>
          {kind === "ocr"
            ? <option value="tesseract">Offline — Tesseract (horizontal + vertical)</option>
            : (<>
              <option value="mymemory">MyMemory (free, no key)</option>
              <option value="ollama">Local AI — Ollama (best offline quality)</option>
              <option value="opusmt">Offline — small built-in model (Opus-MT)</option>
            </>)}
        </optgroup>
      </select>
      {p ? <UsageMeter p={p} usage={usage} demo={demo} /> : <span className="meter"><span className="meter-text muted">No limit — runs {id === "mymemory" ? "online, free" : "on this computer"}</span></span>}
    </div>
  );
}

export function ServiceCreds({ kind, s, setS }: Omit<Props, "usage">) {
  const id = kind === "ocr" ? s.ocrProvider : s.translateProvider;
  const p = providerById(id);
  if (!p) return null;
  const c = credsFor(s, id);
  const demo = isDemoCreds(c);
  const setField = (f: string, v: string) => setS((o) => withCreds(o, id, { ...credsFor(o, id), [f]: v }));
  const miss = missingFields(p, c);
  const cjk = ["jpn", "kor", "chs", "cht"].includes(s.sourceLang);
  return (
    <>
      {p.fields.map((f) => (
        <div key={f.id} style={{ display: "contents" }}>
          <label htmlFor={`pp-${id}-${f.id}`}>{f.label}{f.optional ? " (optional)" : ""}</label>
          {f.multiline
            ? <textarea id={`pp-${id}-${f.id}`} className="field mono" rows={3} placeholder={f.placeholder} spellCheck={false} value={c[f.id] ?? ""} onChange={(e) => setField(f.id, e.target.value)} />
            : <input id={`pp-${id}-${f.id}`} className="field" type={f.secret ? "password" : "text"} autoComplete="off" spellCheck={false} placeholder={f.placeholder} value={c[f.id] ?? ""} onChange={(e) => setField(f.id, e.target.value)} />}
        </div>
      ))}
      <div className="hint svc-actions">
        <button type="button" className="linkbtn" onClick={() => setS((o) => withCreds(o, id, demoCreds(p)))}>Use demo key</button>
        {Object.values(c).some(Boolean) && <button type="button" className="linkbtn" onClick={() => setS((o) => withCreds(o, id, {}))}>Clear</button>}
        <span>{p.free.text}</span>
      </div>
      {demo && <div className="hint note demo" role="status">Demo mode: this service is <b>simulated</b>. Nothing is sent to the internet and the replies are made-up samples, so you can try the whole flow without an account.</div>}
      {!demo && p.id === "ocrspace" && c.apiKey === "helloworld" && <div className="hint note" role="status">This is OCR.space's shared test key. It is real but slow and rate-limited. Get your own free key at ocr.space/ocrapi/freekey.</div>}
      {!demo && miss.length > 0 && Object.values(c).some(Boolean) && <div className="hint note warn" role="status">Still needed: {miss.join(", ")}.</div>}
      {p.note && <div className="hint">{p.note}</div>}
      {p.id === "amazon_textract" && cjk && <div className="hint note warn" role="status">Textract cannot read Japanese, Korean or Chinese. For those pages pick another reader.</div>}
      {p.experimental && <div className="hint">Not yet tried against a live account: if it fails, the error message from the service is shown as-is.</div>}
    </>
  );
}

/** Every service that has credentials saved, with its meter. */
export function UsageOverview({ s, usage, onRefresh }: { s: Settings; usage: UsageInfo | null; onRefresh(): void }) {
  const list = [...OCR_PROVIDERS, ...TRANSLATE_PROVIDERS].filter((p) => isConfigured(p, credsFor(s, p.id)));
  return (
    <details className="usage-all">
      <summary>Usage this month for all services with a key ({list.length})</summary>
      {list.length === 0 && <p className="muted" style={{ margin: "8px 0 0", fontSize: 12.5 }}>Add a key to a service above and it will be listed here.</p>}
      <ul>
        {list.map((p) => (
          <li key={p.id}><span className="nm">{p.label}<span className="muted"> · {p.kind === "ocr" ? "reading" : "translating"}</span></span><UsageMeter p={p} usage={usage} demo={isDemoCreds(credsFor(s, p.id))} /></li>
        ))}
      </ul>
      <button type="button" className="linkbtn" onClick={onRefresh}>Refresh numbers</button>
    </details>
  );
}
