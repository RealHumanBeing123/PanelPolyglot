import { FONTS } from "../lib/fonts";
import type { TextItem } from "../lib/types";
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
}

export function TextPanel({ items, selId, err, onSelect, onPatch, onSnap, onDelete, onReclean, onDismiss }: Props) {
  const sel = items.find((i) => i.id === selId) ?? null;
  const set = (patch: Partial<TextItem>) => { if (sel) { onSnap(); onPatch(sel.id, patch); } };

  return (
    <aside className="inspector">
      {err && (
        <div className="notice" role="alert">
          <span>{err}</span>
          <button onClick={onDismiss} aria-label="Dismiss message">✕</button>
        </div>
      )}

      <section className="script" aria-label="Script">
        <div className="head"><span>Script</span><span className="n">{items.length}</span></div>
        <div className="script-list">
          {items.map((it, i) => (
            <button key={it.id} className={`line-row ${selId === it.id ? "on" : ""}`} onClick={() => onSelect(it.id)}>
              <span className="no">{i + 1}</span>
              <span className="txt">
                <span className="tr">{it.text || <em className="muted">Empty</em>}</span>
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
            <textarea className="field" rows={3} aria-label="Translation" value={sel.text} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { text: e.target.value })} />

            <div className="prow">
              <label htmlFor="pp-font">Font</label>
              <select id="pp-font" className="field sm" value={sel.font} style={{ fontFamily: FONTS[sel.font]?.family }} onChange={(e) => set({ font: e.target.value })}>
                {Object.entries(FONTS).map(([k, f]) => <option key={k} value={k} style={{ fontFamily: f.family }}>{f.label}</option>)}
              </select>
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
              <div className="seg" role="group" aria-label="Text colour">
                <button className={sel.color === "black" ? "on" : ""} aria-pressed={sel.color === "black"} onClick={() => set({ color: "black" })}><span className="dot" style={{ background: "#000" }} />Black</button>
                <button className={sel.color === "white" ? "on" : ""} aria-pressed={sel.color === "white"} onClick={() => set({ color: "white" })}><span className="dot" style={{ background: "#fff" }} />White</button>
              </div>
            </div>

            <div className="prow">
              <span className="lbl">Outline</span>
              <div className="seg" role="group" aria-label="Outline">
                {(["none", "white", "black"] as const).map((o) => (
                  <button key={o} className={sel.outline === o ? "on" : ""} aria-pressed={sel.outline === o} onClick={() => set({ outline: o })}>{o === "none" ? "None" : o === "white" ? "White" : "Black"}</button>
                ))}
              </div>
            </div>
            {sel.outline !== "none" && (
              <div className="prow">
                <label htmlFor="pp-thick">Thickness</label>
                <input id="pp-thick" type="range" min={0.03} max={0.4} step={0.01} value={sel.outlineWidth} onPointerDown={onSnap} onChange={(e) => onPatch(sel.id, { outlineWidth: Number(e.target.value) })} />
              </div>
            )}

            <div className="prow">
              <label htmlFor="pp-rot">Rotation</label>
              <div className="vals">
                <input id="pp-rot" className="field sm" type="number" step={1} style={{ width: 72 }} value={Math.round(sel.rot * 10) / 10} onFocus={onSnap} onChange={(e) => onPatch(sel.id, { rot: Number(e.target.value) || 0 })} />
                <span className="muted">degrees</span>
                {sel.rot !== 0 && <button className="linkbtn" onClick={() => set({ rot: 0 })}>Reset</button>}
              </div>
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
