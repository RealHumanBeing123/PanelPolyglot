// Draws text boxes. The same code is used for the on-screen preview and for the saved image,
// so what you see is exactly what you get.
import { FONTS } from "./fonts";
import { extentOf, wrapShaped } from "./shape";
import type { TextItem } from "./types";

export const LINE_HEIGHT = 1.15;
const PAD = 0.94; // use 94% of the box width for text

export function fontCss(it: Pick<TextItem, "font" | "bold" | "italic" | "customFont">, size: number): string {
  const f = FONTS[it.font] ?? FONTS["neutral"]!;
  const weight = it.bold ? 700 : f.weight;
  const custom = it.customFont?.trim().replace(/["\\]/g, "");
  const family = custom ? `"${custom}", "${f.family}"` : `"${f.family}"`;
  return `${it.italic ? "italic " : ""}${weight} ${size}px ${family}`;
}
export const lineHeightOf = (it: Pick<TextItem, "lineHeight">) => it.lineHeight ?? LINE_HEIGHT;

let measure: CanvasRenderingContext2D | null = null;
function mctx(): CanvasRenderingContext2D {
  if (!measure) measure = document.createElement("canvas").getContext("2d")!;
  return measure;
}

export function wrapLines(c: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let line = "";
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (c.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

export interface Laid { lines: string[]; lh: number; /** page positions of each line, only when following a bubble outline */ ys?: number[]; xs?: number[]; widths?: number[] }

export function layout(it: TextItem, size = it.size, c = mctx()): Laid {
  c.font = fontCss(it, size);
  const lh = size * lineHeightOf(it);
  if (it.shape && !it.rot && !it.vertical && !it.curve) {
    const w = wrapShaped(it.text, (t) => c.measureText(t).width, it.shape, it.cy, lh, PAD * 0.9);
    return { lines: w.lines, lh, ys: w.ys, xs: w.xs, widths: w.widths };
  }
  return { lines: wrapLines(c, it.text, it.w * PAD), lh };
}

/** Vertical text: one letter per row, new columns to the left when a column is full. */
export function verticalColumns(text: string, size: number, h: number, lh: number): string[][] {
  const cap = Math.max(1, Math.floor((h * 0.96) / (size * (lh > 1 ? 1 : lh) )));
  const cols: string[][] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const chars = Array.from(word);
    // a word starts a new column unless it still fits in the current one
    const cur = cols[cols.length - 1];
    if (!cur || cur.length + 1 + chars.length > cap) cols.push([]);
    const col = cols[cols.length - 1]!;
    if (col.length) col.push(" ");
    for (const ch of chars) { if (col.length >= cap) { cols.push([]); } cols[cols.length - 1]!.push(ch); }
  }
  return cols;
}

function fitVertical(it: TextItem, c: CanvasRenderingContext2D): number {
  let lo = 6, hi = Math.max(8, Math.min(it.w, it.h));
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    c.font = fontCss(it, mid);
    const cols = verticalColumns(it.text, mid, it.h, 1);
    const colW = mid * 1.15;
    const wide = Math.max(0, ...cols.flat().map((ch) => c.measureText(ch).width));
    if (cols.length * colW <= it.w * 0.96 && wide <= colW * 1.05) lo = mid; else hi = mid;
  }
  return Math.max(6, Math.floor(lo));
}

/** Largest font size (in image pixels) at which the text fits inside the box. */
export function fitFontSize(it: TextItem): number {
  const c = mctx();
  if (it.vertical) return fitVertical(it, c);
  if (it.shape && !it.rot && !it.curve) {
    const [a0, b0] = extentOf(it.shape);
    const a = a0 + (b0 - a0) * 0.07, b = b0 - (b0 - a0) * 0.07; // keep a margin from the outline
    let lo = 6, hi = Math.max(8, b - a);
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const L = layout(it, mid, c);
      const outlinePad = it.outline === "none" ? 0 : mid * it.outlineWidth;
      const tooWide = L.lines.some((l, k) => c.measureText(l).width > (L.widths?.[k] ?? 0) * 1.02);
      const top = L.ys![0]! - L.lh / 2, bottom = L.ys![L.ys!.length - 1]! + L.lh / 2;
      if (!tooWide && top >= a - 1 && bottom + outlinePad <= b + 1) lo = mid; else hi = mid;
    }
    return Math.max(6, Math.floor(lo));
  }
  let lo = 6, hi = Math.max(8, it.h);
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    c.font = fontCss(it, mid);
    const lines = wrapLines(c, it.text, it.w * PAD);
    const tooWide = lines.some((l) => c.measureText(l).width > it.w * 0.98);
    const outlinePad = it.outline === "none" ? 0 : mid * it.outlineWidth;
    if (lines.length * mid * lineHeightOf(it) + outlinePad <= it.h * 0.96 && !tooWide) lo = mid; else hi = mid;
  }
  return Math.max(6, Math.floor(lo));
}

/** Draws one text box onto `g` (coordinates are image pixels). */
export function drawItem(g: CanvasRenderingContext2D, it: TextItem): void {
  if (!it.text.trim() || it.hidden) return;
  const { lines, lh, ys, xs } = it.vertical ? { lines: [] as string[], lh: it.size, ys: undefined, xs: undefined } : layout(it, it.size, g);
  g.save();
  g.translate(it.cx, it.cy);
  g.rotate((it.rot * Math.PI) / 180);
  if (it.skew) g.transform(1, 0, Math.tan((it.skew * Math.PI) / 180), 1, 0, 0);
  g.font = fontCss(it, it.size);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.miterLimit = 2;
  const top = -(lines.length * lh) / 2 + lh / 2;
  const posY = (i: number) => (ys ? ys[i]! - it.cy : top + i * lh);
  const posX = (i: number) => (xs ? xs[i]! - it.cx : 0);
  const fill = it.colorHex || (it.color === "black" ? "#000" : "#fff");
  const edge = it.outlineHex || (it.outline === "black" ? "#000" : "#fff");
  const paint = (ch: string, x: number, y: number, rot = 0) => {
    g.save(); g.translate(x, y); if (rot) g.rotate(rot);
    if (it.outline !== "none") { g.lineWidth = Math.max(1, it.size * it.outlineWidth); g.strokeStyle = edge; g.strokeText(ch, 0, 0); }
    g.fillStyle = fill; g.fillText(ch, 0, 0); g.restore();
  };
  if (it.vertical) {
    const cols = verticalColumns(it.text, it.size, it.h, 1);
    const colW = it.size * 1.15;
    cols.forEach((col, ci) => {
      const x = (cols.length - 1) / 2 * colW - ci * colW; // first column on the right
      const y0 = -((col.length - 1) * it.size) / 2;
      col.forEach((ch, k) => { if (ch !== " ") paint(ch, x, y0 + k * it.size); });
    });
    g.restore();
    return;
  }
  const bend = ((it.curve ?? 0) / 100) * (Math.PI / 2); // total arc, in radians, for a line as wide as the box
  if (bend) {
    lines.forEach((line, i) => {
      const y = posY(i), lw = g.measureText(line).width;
      const phi = bend * Math.min(1.2, lw / Math.max(1, it.w)); // narrower lines bend less
      if (Math.abs(phi) < 0.01) { paint(line, posX(i), y); return; }
      const R = lw / phi; // signed: positive = arch (the ends curve down)
      let pos = -lw / 2;
      for (const ch of Array.from(line)) {
        const cw = g.measureText(ch).width, mid = pos + cw / 2, a = mid / R;
        paint(ch, R * Math.sin(a), y + R * (1 - Math.cos(a)), a);
        pos += cw;
      }
    });
    g.restore();
    return;
  }
  lines.forEach((line, i) => {
    const y = posY(i), x = posX(i);
    if (it.outline !== "none") {
      g.lineWidth = Math.max(1, it.size * it.outlineWidth);
      g.strokeStyle = edge;
      g.strokeText(line, x, y);
    }
    g.fillStyle = fill;
    g.fillText(line, x, y);
    if (it.underline && line) {
      const w = g.measureText(line).width;
      const uy = y + it.size * 0.46;
      const th = Math.max(1, it.size * 0.065);
      if (it.outline !== "none") {
        g.fillStyle = edge;
        g.fillRect(x - w / 2 - th, uy - th * 1.5, w + th * 2, th * 3);
      }
      g.fillStyle = fill;
      g.fillRect(x - w / 2, uy - th / 2, w, th);
    }
  });
  g.restore();
}
