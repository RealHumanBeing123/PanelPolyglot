// Re-run translation (or reading + translation) over many pages in one go, with a progress list, plus export.
import { useEffect, useRef, useState } from "react";
import { describeNeed, estimateBatch, type UsageNow } from "../lib/estimate";
import type { Page, Settings } from "../lib/types";

export type BatchMode = "translate" | "read";
export interface BatchOptions { mode: BatchMode; keepEdited: boolean; useMemory: boolean }
type Status = "queued" | "running" | "done" | "skipped" | "error";
interface Row { id: string; status: Status; detail: string }

interface Props {
  pages: Page[];
  settings: Settings;
  /** Does the work for one page and says what happened ("12 boxes updated"). Throws on failure. */
  runPage(p: Page, o: BatchOptions, progress: (m: string) => void): Promise<string>;
  onExportFolder(): void;
  onExportZip(): void;
  onExportCbz(): void;
  onExportPdf(): void;
  onClose(): void;
}

const LABEL: Record<Status, string> = { queued: "Waiting", running: "Working…", done: "Done", skipped: "Skipped", error: "Failed" };

export function BatchDialog({ pages, settings, runPage, onExportFolder, onExportZip, onExportCbz, onExportPdf, onClose }: Props) {
  const [mode, setMode] = useState<BatchMode>("translate");
  const [keepEdited, setKeepEdited] = useState(true);
  const [useMemory, setUseMemory] = useState(false);
  const [sure, setSure] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set(pages.map((p) => p.id)));
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const stop = useRef(false);

  const [usage, setUsage] = useState<UsageNow | null>(null);
  useEffect(() => { window.api.svcUsage({ deeplKey: settings.deeplKey }).then(setUsage).catch(() => setUsage(null)); }, [settings.deeplKey]);
  const chosen = pages.filter((p) => picked.has(p.id));
  const needs = estimateBatch(chosen, mode, settings, usage);
  const patch = (id: string, r: Partial<Row>) => setRows((o) => ({ ...o, [id]: { ...(o[id] ?? { id, status: "queued", detail: "" }), ...r } }));
  const canStart = !running && chosen.length > 0 && (mode === "translate" || sure);
  const counts = Object.values(rows).reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {} as Partial<Record<Status, number>>);
  const doneCount = (counts.done ?? 0) + (counts.skipped ?? 0) + (counts.error ?? 0);

  async function start() {
    stop.current = false; setRunning(true); setFinished(false);
    setRows(Object.fromEntries(chosen.map((p) => [p.id, { id: p.id, status: "queued" as Status, detail: "" }])));
    for (const p of chosen) {
      if (stop.current) { patch(p.id, { status: "skipped", detail: "Stopped" }); continue; }
      patch(p.id, { status: "running", detail: "Starting…" });
      try {
        const msg = await runPage(p, { mode, keepEdited, useMemory }, (m) => patch(p.id, { detail: m }));
        patch(p.id, { status: msg.startsWith("Skipped") ? "skipped" : "done", detail: msg.replace(/^Skipped: /, "") });
      } catch (e) { patch(p.id, { status: "error", detail: e instanceof Error ? e.message : String(e) }); }
    }
    setRunning(false); setFinished(true);
  }

  const toggle = (id: string) => setPicked((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="modal-bg" onPointerDown={() => !running && onClose()}>
      <div className="modal wide" role="dialog" aria-label="Batch re-run and export" onPointerDown={(e) => e.stopPropagation()}>
        <h2>Batch: re-run and export</h2>
        <p className="muted" style={{ margin: "0 0 12px", fontSize: 13 }}>Run the same step on many pages at once, then export them all.</p>

        <h3>What to re-run</h3>
        <div className="form">
          <label>Step</label>
          <div className="stack">
            <label className="radio"><input type="radio" name="bm" checked={mode === "translate"} disabled={running} onChange={() => setMode("translate")} /> <span><b>Translate again</b> — keeps every box where it is and only replaces the wording.</span></label>
            <label className="radio"><input type="radio" name="bm" checked={mode === "read"} disabled={running} onChange={() => setMode("read")} /> <span><b>Read and translate again</b> — scans each page from scratch.</span></label>
          </div>
          {mode === "translate" ? (<>
            <label>Options</label>
            <div className="stack">
              <label className="radio"><input type="checkbox" checked={keepEdited} disabled={running} onChange={(e) => setKeepEdited(e.target.checked)} /> Keep text I changed by hand</label>
              <label className="radio"><input type="checkbox" checked={useMemory} disabled={running} onChange={(e) => setUseMemory(e.target.checked)} /> Allow the translation memory to fill in repeats</label>
            </div>
          </>) : (<>
            <label>Careful</label>
            <label className="radio warnbox"><input type="checkbox" checked={sure} disabled={running} onChange={(e) => setSure(e.target.checked)} /> <span>This replaces every box on the chosen pages, including boxes I moved or styled, and clears their undo history.</span></label>
          </>)}
        </div>

        <h3>Pages <span className="muted" style={{ fontWeight: 400 }}>({chosen.length} of {pages.length} chosen)</span></h3>
        <div className="row" style={{ marginBottom: 6 }}>
          <button className="linkbtn" disabled={running} onClick={() => setPicked(new Set(pages.map((p) => p.id)))}>Choose all</button>
          <button className="linkbtn" disabled={running} onClick={() => setPicked(new Set())}>Choose none</button>
          {(running || finished) && <span className="muted" style={{ marginLeft: "auto", fontSize: 12.5 }}>{doneCount} of {chosen.length} finished{counts.error ? ` · ${counts.error} failed` : ""}</span>}
        </div>
        {(running || finished) && <div className="batch-bar" role="progressbar" aria-valuemin={0} aria-valuemax={chosen.length} aria-valuenow={doneCount} aria-label="Batch progress"><i style={{ width: `${chosen.length ? (doneCount / chosen.length) * 100 : 0}%` }} /></div>}
        <ul className="batch-list">
          {pages.map((p, i) => {
            const r = rows[p.id];
            return (
              <li key={p.id} className={r ? `st-${r.status}` : ""}>
                <label className="pick"><input type="checkbox" checked={picked.has(p.id)} disabled={running} onChange={() => toggle(p.id)} aria-label={`Include ${p.name}`} /><span className="no">{i + 1}</span><span className="nm" title={p.name}>{p.name}</span></label>
                <span className="detail" title={r?.detail}>{r ? r.detail : p.items.length ? `${p.items.length} boxes` : p.analyzed ? "No text found" : "Not scanned yet"}</span>
                <span className={`chip ${r?.status ?? ""}`}>{r ? LABEL[r.status] : ""}</span>
              </li>
            );
          })}
        </ul>

        {chosen.length > 0 && (
          <div className="estimate" aria-live="polite">
            {needs.map((n) => <p key={n.what} className={n.over ? "over" : ""}>{describeNeed(n)}</p>)}
          </div>
        )}

        <div className="row" style={{ marginTop: 14 }}>
          {running
            ? <button className="btn danger" onClick={() => { stop.current = true; }}>Stop after this page</button>
            : <button className="btn primary" disabled={!canStart} onClick={start}>{finished ? "Run again" : "Start"}</button>}
          <span className="grow" />
          <button className="btn" disabled={running || pages.length < 1} onClick={onExportFolder}>Export folder</button>
          <button className="btn" disabled={running || pages.length < 1} onClick={onExportZip}>Export ZIP</button>
          <button className="btn" disabled={running || pages.length < 1} onClick={onExportCbz} title="A comic book archive that comic readers open">Export CBZ</button>
          <button className="btn" disabled={running || pages.length < 1} onClick={onExportPdf}>Export PDF</button>
          <button className="btn" disabled={running} onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
