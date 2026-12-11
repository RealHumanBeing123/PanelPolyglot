import { boxWarnings } from "../lib/checks";
import { useRef, useState } from "react";
import { FONTS } from "../lib/fonts";
import type { Revision, TextItem } from "../lib/types";
import { Icon } from "./Icon";

interface Props {
  items: TextItem[];
  selId: string | null;
  err: string;
  onSelect(id: string): void;
  onPatch(id: string, patch: Partial<TextItem>): void;
  onSnap(): void;
  onDelete(id: string): void;
  onReclean(id: string): void;
  onDismiss(): void;
  /** the box that is currently being translated or read again */
  boxBusy: { id: string; what: "translate" | "read" } | null;
  onRetranslate(id: string): void;
  onRedetect(id: string): void;
  /** called when the person leaves the translation field, to save a history entry */
  onCommit(id: string): void;
  onRestore(id: string, rev: Revision): void;
  onStyleAll(id: string): void;
  onToggleShape(id: string): void;
  onToggleSfx(id: string): void;
  onCompare(id: string): void;
  pageH: number;
  voiceNames: string[];
  onReorder(fromId: string, toId: string): void;
  onNudge(id: string, dir: -1 | 1): void;
  onExportScript(kind: "csv" | "txt"): void;
}

const VIA: Record<Revision["via"], string> = { scan: "First translation", edit: "You edited", retranslate: "Translated again", redetect: "Read again", memory: "From memory", restore: "Restored", bulk: "Batch re-run" };
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

type EyeDropperCtor = new () => { open(o?: { signal?: AbortSignal }): Promise<{ sRGBHex: string }> };
/** Click, then click any colour anywhere on screen (for example on the page itself). Only shown where the browser supports it. */
function Eyedropper({ label, onPick }: { label: string; onPick(hex: string): void }) {
  const ED = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
  if (!ED) return null;
  return (
    <button type="button" className="btn icon eyedrop" title={label} aria-label={label} onClick={async () => { try { const r = await new ED().open(); onPick(r.sRGBHex); } catch { /* cancelled with Esc */ } }}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>
    </button>
  );
}

export function TextPanel({ items, selId, err, onSelect, onPatch, onSnap, onDelete, onReclean, onDismiss, boxBusy, onRetranslate, onRedetect, onCommit, onRestore, onStyleAll, onToggleShape, onToggleSfx, onCompare, pageH, voiceNames, onReorder, onNudge, onExportScript }: Props) {
  const drag = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const sel = items.find((i) => i.id === selId) ?? null;
  const warnsOf = (it: TextItem) => boxWarnings(it, items, pageH);
  const set = (patch: Partial<TextItem>) => { if (sel) { onSnap(); onPatch(sel.id, patch); } };
  const busyHere = !!sel && boxBusy?.id === sel.id;
  const anyBusy = !!boxBusy;
  const hist: Revision[] = sel ? [...(sel.history ?? [])].reverse() : [];

  return (
    <aside className="inspector">
      {err && (
        <div className="notice" role="alert">
          <span>{err}</span>
          <button onClick={onDismiss} aria-label="Dismiss message">✕</button>
        </div>
      )}

      <section className="script" aria-label="Script">
        <div className="head"><span>Script</span>
          <span className="head-actions">
            <button className="linkbtn" title="Save every page's original text and translation as a spreadsheet" onClick={() => onExportScript("csv")}>CSV</button>
            <button className="linkbtn" title="Save every page's original text and translation as a text file" onClick={() => onExportScript("txt")}>TXT</button>
            {items.some((x) => x.hidden || x.locked) && <button className="linkbtn" title="Show every box and unlock them all" onClick={() => { onSnap(); items.forEach((x) => { if (x.hidden || x.locked) onPatch(x.id, { hidden: undefined, locked: undefined }); }); }}>Show and unlock all</button>}
            <span className="n">{items.length}</span>
          </span></div>
        <div className="script-list">
          {items.map((it, i) => (
            <button key={it.id} className={`line-row ${selId === it.id ? "on" : ""} ${over === it.id && drag.current !== it.id ? "drop" : ""}`} draggable onClick={() => onSelect(it.id)}
              onDragStart={() => { drag.current = it.id; }} onDragEnd={() => { drag.current = null; setOver(null); }}
              onDragOver={(e) => { e.preventDefault(); setOver(it.id); }} onDrop={(e) => { e.preventDefault(); if (drag.current) onReorder(drag.current, it.id); drag.current = null; setOver(null); }}>
              <span className="no">{i + 1}</span>
              <span className="layer-tools">
                <span role="button" tabIndex={0} className={`ltool ${it.hidden ? "off" : ""}`} aria-pressed={!!it.hidden} aria-label={it.hidden ? `Show box ${i + 1}` : `Hide box ${i + 1}`} title={it.hidden ? "Hidden: not shown or exported. Click to show." : "Hide this box (it is not exported while hidden)"}
                  onClick={(e) => { e.stopPropagation(); onSnap(); onPatch(it.id, { hidden: !it.hidden || undefined }); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onSnap(); onPatch(it.id, { hidden: !it.hidden || undefined }); } }}>{it.hidden ? "◌" : "●"}</span>
                <span role="button" tabIndex={0} className={`ltool ${it.locked ? "on" : ""}`} aria-pressed={!!it.locked} aria-label={it.locked ? `Unlock box ${i + 1}` : `Lock box ${i + 1}`} title={it.locked ? "Locked: cannot be moved or resized on the page. Click to unlock." : "Lock this box so it cannot be moved by accident"}
                  onClick={(e) => { e.stopPropagation(); onSnap(); onPatch(it.id, { locked: !it.locked || undefined }); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onSnap(); onPatch(it.id, { locked: !it.locked || undefined }); } }}>{it.locked ? "🔒" : "🔓"}</span>
              </span>
              <span className="txt">
                <span className={`tr ${it.hidden ? "dim" : ""}`}>{it.text || <em className="muted">Empty</em>}{warnsOf(it).length > 0 && <span className="warn-dot" title={warnsOf(it).map((w) => w.text).join(" ")} role="img" aria-label="Warning: hard to read">!</span>}</span>
                <span className="src">{it.original || "Added by hand"}</span>
              </span>
            </button>
          ))}
          {!items.length && <p className="placeholder">Text found on the page appears here, one row per speech bubble. Click a row to edit it.</p>}
        </div>
      </section>

      <section className="props" aria-label="Selected text box">
        <div className="head"><span>{sel ? `Text box ${items.indexOf(sel) + 1}` : "Text box"}</span></div>
        {!sel ? (
          <p className="placeholder">Select a row above, or click a box on the page, to change its text, font and style.</p>
        ) : (
          <div className="prop-body">
            {sel.original && <div className="orig-box">{sel.original}</div>}
            <textarea className="field" rows={3} spellCheck aria-label="Translation" value={sel.text} onFocus={onSnap} onBlur={() => onCommit(sel.id)} onChange={(e) => onPatch(sel.id, { text: e.target.value, edited: true })} />

            {warnsOf(sel).map((w) => <p className="warn-note" role="status" key={w.kind}>{w.text}</p>)}
            <div className="prop-actions tight">
              <button className="btn" disabled={anyBusy || !sel.original.trim()} title={sel.original.trim() ? "Get a fresh translation of the original text (ignores the memory)" : "This box has no original text yet. Use Read again first."} onClick={() => onRetranslate(sel.id)}><Icon name="language" />{busyHere && boxBusy?.what === "translate" ? "Translating…" : "Translate again"}</button>
              <button className="btn" disabled={anyBusy || !sel.original.trim()} title="Translate this box with two services and choose the better one" onClick={() => onCompare(sel.id)}>Compare</button>
              <button className="btn" disabled={anyBusy} title="Read only this box's area of the page again, then translate what is found" onClick={() => onRedetect(sel.id)}><Icon name="scan" />{busyHere && boxBusy?.what === "read" ? "Reading…" : "Read again"}</button>
            </div>
            {(sel.history?.length ?? 0) > 0 && sel.history![sel.history!.length - 1]!.via === "memory" && <p className="muted" style={{ margin: "0 0 8px", fontSize: 12 }}>Filled in from the translation memory.</p>}

            <details className="history">
              <summary><Icon name="history" size={15} />Earlier versions ({hist.length})</summary>
              {hist.length <= 1 ? <p className="muted" style={{ margin: "6px 0 0", fontSize: 12 }}>Change the translation and the older wording is kept here so you can bring it back.</p> : (
                <ul>
                  {hist.map((r, i) => (
                    <li key={`${r.at}-${i}`}>
                      <span className="when">{clock(r.at)} · {VIA[r.via]}</span>
                      <span className="t">{r.text || <em>(empty)</em>}</span>
                      {r.text === sel.text ? <span className="muted">Current</span> : <button className="linkbtn" onClick={() => onRestore(sel.id, r)}>Restore</button>}
                    </li>
                  ))}
                </ul>
              )}
            </details>

            <div className="prow">
              <label htmlFor="pp-font">Font</label>
              <select id="pp-font" className="field sm" value={sel.font} style={{ fontFamily: FONTS[sel.font]?.family }} onChange={(e) => set({ font: e.target.value })}>
                {Object.entries(FONTS).map(([k, f]) => <option key={k} value={k} style={{ fontFamily: f.family }}>{f.label}</option>)}
              </select>
            </div>

            <div className="prow">
              <label htmlFor="pp-sysfont">Other font</label>
              <div className="vals" style={{ flex: 1 }}>
                <input id="pp-sysfont" className="field sm" placeholder="Any font installed on this computer" spellCheck={false} value={sel.customFont ?? ""} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { customFont: e.target.value || undefined })} />
              </div>
            </div>

            <div className="prow">
              <label htmlFor="pp-size">Size</label>
              <div className="vals">
                <input id="pp-size" className="field sm" type="number" min={6} max={600} style={{ width: 72 }} value={sel.size} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { size: Math.max(6, Number(e.target.value) || 6), autoFit: false })} />
                <label style={{ display: "flex", alignItems: "center", gap: 6 }}><input type="checkbox" checked={sel.autoFit} onChange={(e) => set({ autoFit: e.target.checked })} /> Fit to box</label>
              </div>
            </div>

            <div className="prow">
              <span className="lbl">Style</span>
              <div className="seg" role="group" aria-label="Text style">
                <button className={sel.bold ? "on" : ""} aria-pressed={sel.bold} style={{ fontWeight: 700 }} title="Bold" onClick={() => set({ bold: !sel.bold })}>B</button>
                <button className={sel.italic ? "on" : ""} aria-pressed={sel.italic} style={{ fontStyle: "italic" }} title="Italic" onClick={() => set({ italic: !sel.italic })}>I</button>
                <button className={sel.underline ? "on" : ""} aria-pressed={sel.underline} style={{ textDecoration: "underline" }} title="Underline" onClick={() => set({ underline: !sel.underline })}>U</button>
              </div>
            </div>

            <div className="prow">
              <span className="lbl">Colour</span>
              <div className="vals">
                <div className="seg" role="group" aria-label="Text colour">
                  <button className={!sel.colorHex && sel.color === "black" ? "on" : ""} aria-pressed={!sel.colorHex && sel.color === "black"} onClick={() => set({ color: "black", colorHex: undefined })}><span className="dot" style={{ background: "#000" }} />Black</button>
                  <button className={!sel.colorHex && sel.color === "white" ? "on" : ""} aria-pressed={!sel.colorHex && sel.color === "white"} onClick={() => set({ color: "white", colorHex: undefined })}><span className="dot" style={{ background: "#fff" }} />White</button>
                </div>
                <label className={`pick-colour ${sel.colorHex ? "on" : ""}`} title="Choose any colour">
                  <input type="color" aria-label="Custom text colour" value={sel.colorHex || (sel.color === "black" ? "#000000" : "#ffffff")} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { colorHex: e.target.value })} />Custom
                </label>
                <Eyedropper label="Pick the text colour from the page" onPick={(hex) => { onSnap(); onPatch(sel.id, { colorHex: hex }); }} />
              </div>
            </div>

            <div className="prow">
              <span className="lbl">Outline</span>
              <div className="seg" role="group" aria-label="Outline">
                {(["none", "white", "black"] as const).map((o) => (
                  <button key={o} className={sel.outline === o && !sel.outlineHex ? "on" : ""} aria-pressed={sel.outline === o && !sel.outlineHex} onClick={() => set({ outline: o, outlineHex: undefined })}>{o === "none" ? "None" : o === "white" ? "White" : "Black"}</button>
                ))}
              </div>
            </div>
            {sel.outline !== "none" && (<>
              <div className="prow">
                <span className="lbl">Outline colour</span>
                <label className={`pick-colour ${sel.outlineHex ? "on" : ""}`} title="Choose any outline colour">
                  <input type="color" aria-label="Custom outline colour" value={sel.outlineHex || (sel.outline === "black" ? "#000000" : "#ffffff")} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { outlineHex: e.target.value })} />Custom
                </label>
                <Eyedropper label="Pick the outline colour from the page" onPick={(hex) => { onSnap(); onPatch(sel.id, { outlineHex: hex }); }} />
              </div>
              <div className="prow">
                <label htmlFor="pp-thick">Thickness</label>
                <input id="pp-thick" type="range" min={0.03} max={0.4} step={0.01} value={sel.outlineWidth} onPointerDown={onSnap} onChange={(e) => onPatch(sel.id, { outlineWidth: Number(e.target.value) })} />
              </div>
            </>)}

            <div className="prow">
              <label htmlFor="pp-lh">Line spacing</label>
              <input id="pp-lh" type="range" min={0.9} max={1.8} step={0.05} value={sel.lineHeight ?? 1.15} onPointerDown={onSnap} onChange={(e) => onPatch(sel.id, { lineHeight: Number(e.target.value) })} />
            </div>

            <div className="prow">
              <label htmlFor="pp-curve">Curve</label>
              <input id="pp-curve" type="range" min={-100} max={100} step={5} value={sel.curve ?? 0} onPointerDown={onSnap} onChange={(e) => onPatch(sel.id, { curve: Number(e.target.value) || undefined })} />
            </div>
            <div className="prow">
              <label htmlFor="pp-skew">Slant</label>
              <input id="pp-skew" type="range" min={-40} max={40} step={1} value={sel.skew ?? 0} onPointerDown={onSnap} onChange={(e) => onPatch(sel.id, { skew: Number(e.target.value) || undefined })} />
            </div>
            <div className="prow">
              <span className="lbl">Direction</span>
              <label style={{ display: "flex", alignItems: "center", gap: 6 }}><input type="checkbox" checked={!!sel.vertical} onChange={(e) => set({ vertical: e.target.checked || undefined })} /> Stack letters vertically</label>
            </div>

            <div className="prow">
              <label htmlFor="pp-rot">Rotation</label>
              <div className="vals">
                <input id="pp-rot" className="field sm" type="number" step={1} style={{ width: 72 }} value={Math.round(sel.rot * 10) / 10} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { rot: Number(e.target.value) || 0 })} />
                <span className="muted">degrees</span>
                {sel.rot !== 0 && <button className="linkbtn" onClick={() => set({ rot: 0 })}>Reset</button>}
              </div>
            </div>

            <div className="prow">
              <label htmlFor="pp-speaker">Speaker</label>
              <input id="pp-speaker" className="field sm" list="pp-speakers" placeholder="Who says this? (optional)" value={sel.speaker ?? ""} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { speaker: e.target.value })} />
              <datalist id="pp-speakers">{voiceNames.map((n) => <option key={n} value={n} />)}</datalist>
            </div>
            <div className="prop-actions tight">
              <button className="btn" aria-pressed={!!sel.sfx} title={sel.sfx ? "The original lettering is kept and this box is a small note beside it. Click to erase the original and use a normal box again." : "Keep the original sound-effect lettering and show the translation as a small note beside it"} onClick={() => onToggleSfx(sel.id)}>{sel.sfx ? "Sound effect: kept" : "Sound effect"}</button>
            </div>
            <div className="prop-actions tight">
              <button className="btn" aria-pressed={!!sel.shape} title={sel.shape ? "The text follows the curve of the bubble. Click to use the plain box instead." : "Make the text follow the curve of the bubble (shorter lines at the top and bottom of an oval)"} onClick={() => onToggleShape(sel.id)}>{sel.shape ? "Following bubble outline" : "Follow bubble outline"}</button>
            </div>
            <div className="prop-actions tight">
              <button className="btn" disabled={items.indexOf(sel) <= 0} title="Earlier in the script and reading order" onClick={() => onNudge(sel.id, -1)}>Move up</button>
              <button className="btn" disabled={items.indexOf(sel) >= items.length - 1} title="Later in the script and reading order" onClick={() => onNudge(sel.id, 1)}>Move down</button>
            </div>
            <div className="prop-actions">
              <button className="btn" disabled={items.length < 2} title="Copy this box's font, colour, outline and style to every box on the page" onClick={() => onStyleAll(sel.id)}>Apply style to all boxes</button>
            </div>

            <div className="prop-actions">
              <button className="btn" disabled={!sel.source.w} title="Wipe the original text under this box again" onClick={() => onReclean(sel.id)}><Icon name="broom" />Re-clean</button>
              <button className="btn danger" onClick={() => onDelete(sel.id)}><Icon name="trash" />Delete box</button>
            </div>
          </div>
        )}
      </section>
    </aside>
  );
}
