// Draws text boxes. The same code is used for the on-screen preview and for the saved image,
// so what you see is exactly what you get.
import { FONTS } from "./fonts";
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

export function layout(it: TextItem, size = it.size, c = mctx()): { lines: string[]; lh: number } {
  c.font = fontCss(it, size);
  return { lines: wrapLines(c, it.text, it.w * PAD), lh: size * lineHeightOf(it) };
}

/** Largest font size (in image pixels) at which the text fits inside the box. */
export function fitFontSize(it: TextItem): number {
  const c = mctx();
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
  if (!it.text.trim()) return;
  const { lines, lh } = layout(it, it.size, g);
  g.save();
  g.translate(it.cx, it.cy);
  g.rotate((it.rot * Math.PI) / 180);
  g.font = fontCss(it, it.size);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.miterLimit = 2;
  const top = -(lines.length * lh) / 2 + lh / 2;
  const fill = it.colorHex || (it.color === "black" ? "#000" : "#fff");
  const edge = it.outlineHex || (it.outline === "black" ? "#000" : "#fff");
  lines.forEach((line, i) => {
    const y = top + i * lh;
    if (it.outline !== "none") {
      g.lineWidth = Math.max(1, it.size * it.outlineWidth);
      g.strokeStyle = edge;
      g.strokeText(line, 0, y);
    }
    g.fillStyle = fill;
    g.fillText(line, 0, y);
    if (it.underline && line) {
      const w = g.measureText(line).width;
      const uy = y + it.size * 0.46;
      const th = Math.max(1, it.size * 0.065);
      if (it.outline !== "none") {
        g.fillStyle = edge;
        g.fillRect(-w / 2 - th, uy - th * 1.5, w + th * 2, th * 3);
      }
      g.fillStyle = fill;
      g.fillRect(-w / 2, uy - th / 2, w, th);
    }
  });
  g.restore();
}
