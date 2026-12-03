import { FONTS } from "../lib/fonts";
import type { TextItem } from "../lib/types";

interface Props {
  items: TextItem[];
  selId: string | null;
  err: string;
  onSelect(id: string): void;
  onPatch(id: string, patch: Partial<TextItem>): void;
  onSnap(): void;
  onDelete(id: string): void;
  onReclean(id: string): void;
}

export function TextPanel({ items, selId, err, onSelect, onPatch, onSnap, onDelete, onReclean }: Props) {
  return (
    <aside className="side">
      <div className="panel-title">Text ({items.length})</div>
      {err && <div className="err">{err}</div>}
      <div className="side-list">
        {items.map((it, i) => {
          const set = (patch: Partial<TextItem>) => { onSnap(); onPatch(it.id, patch); };
          return (
            <div key={it.id} className={`item ${selId === it.id ? "on" : ""}`} onClick={() => onSelect(it.id)}>
              <div className="top">
                <span>#{i + 1} Original</span>
                <span>
                  <button className="link" style={{ marginRight: 10 }} onClick={(e) => { e.stopPropagation(); onReclean(it.id); }}>Re-clean</button>
                  <button className="link" onClick={(e) => { e.stopPropagation(); onDelete(it.id); }}>Delete</button>
                </span>
              </div>
              <div className="orig">{it.original || <em className="muted">(manual box)</em>}</div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Translation</div>
              <textarea className="field" rows={3} value={it.text} onFocus={onSnap} onChange={(e) => onPatch(it.id, { text: e.target.value })} />

              <div className="grid2">
                <select className="field sm span" value={it.font} style={{ fontFamily: FONTS[it.font]?.family }} onChange={(e) => set({ font: e.target.value })}>
                  {Object.entries(FONTS).map(([k, f]) => <option key={k} value={k} style={{ fontFamily: f.family }}>{f.label}</option>)}
                </select>

                <label>Size
                  <input className="field sm" type="number" min={6} max={600} value={it.size} onFocus={onSnap} onChange={(e) => onPatch(it.id, { size: Math.max(6, Number(e.target.value) || 6), autoFit: false })} />
                </label>
                <label><input type="checkbox" checked={it.autoFit} onChange={(e) => set({ autoFit: e.target.checked })} /> Fit to box</label>

                <div className="span row" style={{ gap: 6 }}>
                  <button className={`btn sm toggle ${it.bold ? "on" : ""}`} style={{ fontWeight: 700 }} title="Bold" onClick={() => set({ bold: !it.bold })}>B</button>
                  <button className={`btn sm toggle ${it.italic ? "on" : ""}`} style={{ fontStyle: "italic" }} title="Italic" onClick={() => set({ italic: !it.italic })}>I</button>
                  <button className={`btn sm toggle ${it.underline ? "on" : ""}`} style={{ textDecoration: "underline" }} title="Underline" onClick={() => set({ underline: !it.underline })}>U</button>
                  <span className="sep" />
                  <select className="field sm" style={{ flex: 1 }} value={it.color} onChange={(e) => set({ color: e.target.value as TextItem["color"] })}>
                    <option value="black">Black text</option>
                    <option value="white">White text</option>
                  </select>
                </div>

                <label className="span">Outline
                  <select className="field sm" value={it.outline} onChange={(e) => set({ outline: e.target.value as TextItem["outline"] })}>
                    <option value="none">None</option>
                    <option value="white">White outline</option>
                    <option value="black">Black outline</option>
                  </select>
                </label>
                {it.outline !== "none" && (
                  <label className="span">Thickness
                    <input type="range" min={0.03} max={0.4} step={0.01} value={it.outlineWidth} style={{ flex: 1 }} onPointerDown={onSnap} onChange={(e) => onPatch(it.id, { outlineWidth: Number(e.target.value) })} />
                  </label>
                )}
                <label className="span">Rotation°
                  <input className="field sm" type="number" step={1} value={Math.round(it.rot * 10) / 10} onFocus={onSnap} onChange={(e) => onPatch(it.id, { rot: Number(e.target.value) || 0 })} />
                </label>
              </div>
            </div>
          );
        })}
        {!items.length && <p className="muted" style={{ padding: 8 }}>Open an image to see the extracted and translated text here.</p>}
      </div>
      {selId && <div className="footnote">Drag the box to move it, the square handles to resize (Shift keeps proportions), the round handle to rotate. Double-click the box to type on the image.</div>}
    </aside>
  );
}
