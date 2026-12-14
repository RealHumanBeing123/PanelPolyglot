import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { drawItem, fontCss, layout, lineHeightOf } from "../lib/render";
import type { Page, TextItem } from "../lib/types";

export type Tool = "select" | "brush" | "eraser" | "inpaint";

interface Props {
  page: Page;
  zoom: number | "fit";
  tool: Tool;
  brushColor: "white" | "black";
  brushSize: number;
  selId: string | null;
  editingId: string | null;
  showOriginal: boolean;
  fontsReady: number;
  onSelect(id: string | null): void;
  onEdit(id: string | null): void;
  onPatch(id: string, patch: Partial<TextItem>): void;
  onBegin(kind: "items" | "paint"): void;
  /** the Inpaint tool: called when the person lifts the pen, with a page-sized canvas whose painted pixels are the area to redraw */
  onInpaint(mask: HTMLCanvasElement): void;
}

const HANDLES = [
  { n: "nw", sx: -1, sy: -1, cur: "nwse-resize" }, { n: "n", sx: 0, sy: -1, cur: "ns-resize" },
  { n: "ne", sx: 1, sy: -1, cur: "nesw-resize" }, { n: "e", sx: 1, sy: 0, cur: "ew-resize" },
  { n: "se", sx: 1, sy: 1, cur: "nwse-resize" }, { n: "s", sx: 0, sy: 1, cur: "ns-resize" },
  { n: "sw", sx: -1, sy: 1, cur: "nesw-resize" }, { n: "w", sx: -1, sy: 0, cur: "ew-resize" },
];
const MIN = 16;

export function Stage(p: Props) {
  const { page } = p;
  const stageRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState(1);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const itemsRef = useRef(page.items);
  itemsRef.current = page.items;

  // size of the picture on screen
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / page.w);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [page.id, page.w, p.zoom]);

  // show either the working copy or the untouched original
  useLayoutEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    const c = p.showOriginal ? page.orig : page.work;
    c.style.cssText = "width:100%;height:100%;display:block";
    holder.replaceChildren(c);
  }, [page.id, page.orig, page.work, p.showOriginal]);

  // text layer: same drawing code as the saved image
  useEffect(() => {
    const c = textRef.current;
    if (!c) return;
    c.width = page.w; c.height = page.h;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    if (p.showOriginal) return;
    for (const it of page.items) if (it.id !== p.editingId) drawItem(g, it);
  }, [page.items, page.w, page.h, p.editingId, p.showOriginal, p.fontsReady, page.id]);

  const toImg = (e: { clientX: number; clientY: number }) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  // ---- move / resize / rotate (like a Word text box) ----
  function startDrag(e: React.PointerEvent, it: TextItem, mode: "move" | "rotate" | { sx: number; sy: number }) {
    e.preventDefault(); e.stopPropagation();
    p.onSelect(it.id);
    if (it.locked) return; // locked layers can be selected but not dragged
    p.onBegin("items");
    const s = toImg(e);
    const start = { ...it };
    const th = (start.rot * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
    const move = (ev: PointerEvent) => {
      const q = toImg(ev);
      const dx = q.x - s.x, dy = q.y - s.y;
      if (mode === "move") {
        p.onPatch(it.id, { cx: start.cx + dx, cy: start.cy + dy });
      } else if (mode === "rotate") {
        let a = (Math.atan2(q.y - start.cy, q.x - start.cx) * 180) / Math.PI + 90;
        if (ev.shiftKey) a = Math.round(a / 15) * 15;
        a = ((a + 540) % 360) - 180;
        p.onPatch(it.id, { rot: Math.round(a * 10) / 10 });
      } else {
        const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos; // pointer movement in the box's own axes
        let w = mode.sx !== 0 ? Math.max(MIN, start.w + mode.sx * lx) : start.w;
        let h = mode.sy !== 0 ? Math.max(MIN, start.h + mode.sy * ly) : start.h;
        if (ev.shiftKey && mode.sx !== 0 && mode.sy !== 0) { const k = w / start.w; h = Math.max(MIN, start.h * k); w = start.w * (h / start.h); }
        const ox = (mode.sx * (w - start.w)) / 2, oy = (mode.sy * (h - start.h)) / 2; // the opposite side stays put
        p.onPatch(it.id, { w, h, cx: start.cx + ox * cos - oy * sin, cy: start.cy + ox * sin + oy * cos });
      }
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // ---- brush / eraser (eraser puts the original picture back) ----
  const maskRef = useRef<HTMLCanvasElement>(null);
  function startMask(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault(); e.stopPropagation();
    const c = maskRef.current!; c.width = page.w; c.height = page.h;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    g.lineWidth = p.brushSize; g.lineCap = g.lineJoin = "round"; g.strokeStyle = g.fillStyle = "#e0359a";
    let last = toImg(e);
    g.beginPath(); g.arc(last.x, last.y, p.brushSize / 2, 0, Math.PI * 2); g.fill();
    const move = (ev: PointerEvent) => { const q = toImg(ev); g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(q.x, q.y); g.stroke(); last = q; setCursor(q); };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      const copy = document.createElement("canvas"); copy.width = c.width; copy.height = c.height; copy.getContext("2d")!.drawImage(c, 0, 0);
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      p.onInpaint(copy);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  function startPaint(e: React.PointerEvent<HTMLDivElement>) {
    if (p.tool === "select") return;
    if (p.tool === "inpaint") { startMask(e); return; }
    e.preventDefault(); e.stopPropagation();
    p.onBegin("paint");
    const g = page.work.getContext("2d")!;
    g.save();
    g.lineWidth = p.brushSize; g.lineCap = g.lineJoin = "round";
    const style: string | CanvasPattern = p.tool === "eraser" ? g.createPattern(page.orig, "no-repeat")! : p.brushColor === "white" ? "#fff" : "#000";
    g.strokeStyle = style; g.fillStyle = style;
    let last = toImg(e);
    g.beginPath(); g.arc(last.x, last.y, p.brushSize / 2, 0, Math.PI * 2); g.fill();
    const move = (ev: PointerEvent) => {
      const q = toImg(ev);
      g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(q.x, q.y); g.stroke();
      last = q; setCursor(q);
    };
    const up = () => { g.restore(); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const painting = p.tool !== "select";
  const width = p.zoom === "fit" ? "100%" : `${page.w * p.zoom}px`;

  return (
    <div ref={stageRef} className="stage" style={{ width, aspectRatio: `${page.w}/${page.h}` }}>
      <div ref={holderRef} className="layer" />
      <canvas ref={textRef} className="layer" style={{ pointerEvents: "none", zIndex: 2 }} />
      <canvas ref={maskRef} className="layer" aria-hidden="true" style={{ pointerEvents: "none", zIndex: 4, opacity: 0.5 }} />
      <div
        className="layer"
        onPointerDown={(e) => { if (painting) startPaint(e); else p.onSelect(null); }}
        onPointerMove={(e) => painting && setCursor(toImg(e))}
        onPointerLeave={() => setCursor(null)}
        style={{ zIndex: 5, cursor: painting ? "none" : "default", touchAction: "none" }}
      />
      {painting && cursor && (
        <div className="brushcursor" style={{ left: (cursor.x - p.brushSize / 2) * scale, top: (cursor.y - p.brushSize / 2) * scale, width: p.brushSize * scale, height: p.brushSize * scale }} />
      )}
      {!p.showOriginal && page.items.filter((it) => !it.hidden).map((it) => {
        const sel = p.selId === it.id;
        const editing = p.editingId === it.id;
        return (
          <div
            key={it.id}
            className={`tbox ${sel ? "sel" : ""} ${it.locked ? "locked" : ""}`}
            onPointerDown={(e) => startDrag(e, it, "move")}
            onDoubleClick={() => { if (!it.locked) p.onEdit(it.id); }}
            style={{
              left: it.cx * scale, top: it.cy * scale, width: it.w * scale, height: it.h * scale,
              transform: `translate(-50%, -50%) rotate(${it.rot}deg)`,
              pointerEvents: painting ? "none" : "auto",
            }}
          >
            {editing && <InlineEditor it={it} scale={scale} onChange={(text) => p.onPatch(it.id, { text })} onDone={() => p.onEdit(null)} onBegin={() => p.onBegin("items")} />}
            {sel && !editing && !it.locked && (
              <>
                <div className="rotline" />
                <div className="rot" onPointerDown={(e) => startDrag(e, it, "rotate")} title="Rotate (hold Shift to snap)" />
                {HANDLES.map((h) => (
                  <div key={h.n} className="h" onPointerDown={(e) => startDrag(e, it, { sx: h.sx, sy: h.sy })}
                    style={{ left: `${50 + h.sx * 50}%`, top: `${50 + h.sy * 50}%`, cursor: h.cur }} />
                ))}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function InlineEditor({ it, scale, onChange, onDone, onBegin }: { it: TextItem; scale: number; onChange(t: string): void; onDone(): void; onBegin(): void }) {
  const { lines, lh } = layout(it);
  const padTop = Math.max(0, (it.h - lines.length * lh) / 2) * scale;
  return (
    <textarea
      autoFocus
      value={it.text}
      onFocus={(e) => { onBegin(); e.currentTarget.select(); }}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.blur(); e.stopPropagation(); }}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ font: fontCss(it, it.size * scale), lineHeight: lineHeightOf(it), color: it.colorHex || (it.color === "black" ? "#000" : "#fff"), background: it.color === "black" ? "rgba(255,255,255,.85)" : "rgba(0,0,0,.75)", paddingTop: padTop, paddingLeft: it.w * scale * 0.03, paddingRight: it.w * scale * 0.03 }}
    />
  );
}
