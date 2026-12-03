// Turns raw OCR lines into "regions" (one per speech bubble / caption) and reads them in the right order.
import type { Box, OcrLine, Region } from "./types";

const unionBox = (a: Box, b: Box): Box => {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

export function iou(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const uni = a.w * a.h + b.w * b.h - inter;
  return uni > 0 ? inter / uni : 0;
}

const thickness = (l: OcrLine) => (l.orient === "v" ? l.box.w : l.box.h);

/** Vertical if the box is clearly taller than wide (and has more than one character). */
export function guessOrientation(box: Box, text: string): "h" | "v" {
  const chars = [...text.replace(/\s/g, "")].length;
  return chars > 1 && box.h > box.w * 1.4 ? "v" : "h";
}

const NOISE = /^[\s\p{P}\p{S}\d]*$/u;

export function isNoise(text: string): boolean {
  return NOISE.test(text) && text.replace(/\s/g, "").length < 4 && !/[!?！？]{2,}/.test(text);
}

/** Removes lines that were found twice (e.g. in overlapping tiles). */
export function dedupeLines(lines: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = [];
  for (const l of lines) {
    const dup = out.findIndex((o) => iou(o.box, l.box) > 0.5);
    if (dup < 0) out.push(l);
    else if (l.text.length > out[dup]!.text.length) out[dup] = l;
  }
  return out;
}

export function groupLines(lines: OcrLine[], cjk: boolean): Region[] {
  const keep = lines.filter((l) => l.text.trim() && !isNoise(l.text));
  const n = keep.length;
  const parent = keep.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const near = (a: OcrLine, b: OcrLine) => {
    if (a.orient !== b.orient) return false;
    const t = Math.max(thickness(a), thickness(b));
    const pad = t * 0.9;
    const A = { x: a.box.x - pad, y: a.box.y - pad, w: a.box.w + 2 * pad, h: a.box.h + 2 * pad };
    const overlapX = A.x < b.box.x + b.box.w && A.x + A.w > b.box.x;
    const overlapY = A.y < b.box.y + b.box.h && A.y + A.h > b.box.y;
    if (!(overlapX && overlapY)) return false;
    const ratio = thickness(a) / Math.max(1, thickness(b));
    return ratio > 0.45 && ratio < 2.2;
  };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (near(keep[i]!, keep[j]!)) parent[find(i)] = find(j);

  const groups = new Map<number, OcrLine[]>();
  keep.forEach((l, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)!).push(l); });

  const regions: Region[] = [];
  for (const g of groups.values()) {
    const orient = g.filter((l) => l.orient === "v").length >= g.length / 2 ? "v" : "h";
    const sorted = [...g].sort((a, b) => (orient === "v" ? b.box.x - a.box.x || a.box.y - b.box.y : a.box.y - b.box.y || a.box.x - b.box.x));
    const joiner = cjk ? "" : " ";
    const text = sorted.map((l) => l.text.trim()).join(joiner).replace(/\s{2,}/g, " ").trim();
    const box = sorted.map((l) => l.box).reduce(unionBox);
    const lh = sorted.reduce((s, l) => s + thickness(l), 0) / sorted.length;
    regions.push({ original: text, box, orient, lineHeight: lh });
  }
  // manga reads right-to-left, top-to-bottom: order by rows of bubbles
  const rowH = regions.length ? regions.reduce((s, r) => s + r.box.h, 0) / regions.length : 1;
  regions.sort((a, b) => {
    const ra = Math.round(a.box.y / (rowH * 1.2)), rb = Math.round(b.box.y / (rowH * 1.2));
    return ra - rb || b.box.x - a.box.x;
  });
  return regions;
}
