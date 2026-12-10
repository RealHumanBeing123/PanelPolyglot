// "Watch a folder": drop a file into one folder, the translated copy appears in another.
import { useState } from "react";

export interface WatchLog { at: number; kind: "info" | "done" | "error"; text: string }
export interface WatchState { running: boolean; inDir: string; outDir: string; log: WatchLog[]; current: string }

interface Props {
  state: WatchState;
  onStart(inDir: string, outDir: string, includeExisting: boolean): void;
  onStop(): void;
  onClose(): void;
}

export function WatchDialog({ state, onStart, onStop, onClose }: Props) {
  const [inDir, setIn] = useState(state.inDir);
  const [outDir, setOut] = useState(state.outDir);
  const [existing, setExisting] = useState(false);
  const pick = async (which: "in" | "out") => {
    const d = await window.api.watchPick(which === "in" ? "Folder to watch" : "Folder for the translated files");
    if (d) (which === "in" ? setIn : setOut)(d);
  };
  const same = inDir && inDir === outDir;
  return (
    <div className="modal-bg" onPointerDown={onClose}>
      <div className="modal" style={{ width: 600 }} role="dialog" aria-label="Watch a folder" onPointerDown={(e) => e.stopPropagation()}>
        <h2>Watch a folder</h2>
        <p style={{ fontSize: 13, margin: "0 0 12px" }}>New images, PDFs and comic files (CBZ, CBR) that appear in the watched folder are read, translated and saved to the results folder automatically. Images stay images, PDFs stay PDFs and comic files become CBZ. Uses the services and settings you have chosen. Keep this app open while it runs.</p>
        <div className="watch-dirs">
          <div><span className="lbl">Watch this folder</span><div className="row"><input className="field grow" readOnly value={inDir} placeholder="No folder chosen" aria-label="Watched folder" /><button className="btn" disabled={state.running} onClick={() => pick("in")}>Choose…</button></div></div>
          <div><span className="lbl">Save results here</span><div className="row"><input className="field grow" readOnly value={outDir} placeholder="No folder chosen" aria-label="Results folder" /><button className="btn" disabled={state.running} onClick={() => pick("out")}>Choose…</button></div></div>
        </div>
        {same && <p className="warn-note" role="alert">Choose a different folder for the results.</p>}
        <label style={{ display: "flex", gap: 8, margin: "10px 0", fontSize: 13 }}><input type="checkbox" disabled={state.running} checked={existing} onChange={(e) => setExisting(e.target.checked)} /> Also translate files that are already in the folder</label>
        <div className="row">
          {state.running
            ? <button className="btn danger" onClick={onStop}>Stop watching</button>
            : <button className="btn primary" disabled={!inDir || !outDir || !!same} onClick={() => onStart(inDir, outDir, existing)}>Start watching</button>}
          <span className="muted" style={{ fontSize: 12 }}>{state.running ? (state.current ? `Working on ${state.current}` : "Waiting for new files…") : "Not running"}</span>
        </div>
        <ul className="watch-log" aria-live="polite">
          {state.log.length === 0 && <li className="muted">Nothing yet.</li>}
          {state.log.slice().reverse().map((l, i) => <li key={i} className={l.kind}>{new Date(l.at).toLocaleTimeString()} · {l.text}</li>)}
        </ul>
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}><button className="btn" onClick={onClose}>Close{state.running ? " (keeps watching)" : ""}</button></div>
      </div>
    </div>
  );
}
