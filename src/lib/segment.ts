// Finds blocks of text (speech bubbles / captions) on a page without any OCR.
// Used by the offline reader: it crops each block and reads it in the right direction.
import type { RGBA } from "./cleaner";
import type { Box } from "./types";

/** Fast square dilation (linear time, any radius). */
function dilateFast(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const INF = 1 << 28;
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -INF;
    const row = y * w;
    const dl = new Int32Array(w);
    for (let x = 0; x < w; x++) { if (mask[row + x]) last = x; dl[x] = x - last; }
    last = INF;
    for (let x = w - 1; x >= 0; x--) { if (mask[row + x]) last = x; if (dl[x]! <= r || last - x <= r) tmp[row + x] = 1; }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -INF;
    const du = new Int32Array(h);
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; du[y] = y - last; }
    last = INF;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (du[y]! <= r || last - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

interface Comp { x0: number; y0: number; x1: number; y1: number; area: number }

function components(mask: Uint8Array, w: number, h: number): Comp[] {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const comps: Comp[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w, y = (p / w) | 0;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    comps.push({ x0, y0, x1, y1, area });
  }
  return comps;
}

export function findTextBlocks(img: RGBA): Box[] {
  const { data, width: W, height: H } = img;
  const s = Math.min(1, 1400 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * s)), h = Math.max(1, Math.round(H * s));
  // area-averaged greyscale at working size
  const acc = new Float32Array(w * h), cnt = new Uint16Array(w * h);
  for (let y = 0; y < H; y++) {
    const ty = Math.min(h - 1, (y * s) | 0);
    for (let x = 0; x < W; x++) {
      const tx = Math.min(w - 1, (x * s) | 0);
      const i = (y * W + x) * 4;
      acc[ty * w + tx]! += 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
      cnt[ty * w + tx]!++;
    }
  }
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = cnt[i] ? acc[i]! / cnt[i]! : 255;

  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = gray[i]! < 110 ? 1 : 0;

  const maxG = Math.max(40, 0.08 * Math.max(w, h));
  const glyphs = components(ink, w, h).filter((c) => {
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    if (bw > maxG || bh > maxG) return false;
    if (Math.max(bw, bh) < 4) return false;
    const aspect = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh));
    return aspect <= 15;
  });
  if (glyphs.length < 2) return [];
  const sizes = glyphs.map((g) => Math.max(g.x1 - g.x0, g.y1 - g.y0) + 1).sort((a, b) => a - b);
  const m = sizes[sizes.length >> 1]!;
  const r = Math.max(4, Math.min(30, Math.round(m * 0.9)));

  const gm = new Uint8Array(w * h);
  for (const g of glyphs) for (let y = g.y0; y <= g.y1; y++) gm.fill(1, y * w + g.x0, y * w + g.x1 + 1);
  const merged = dilateFast(gm, w, h, r);

  const blocks: Box[] = [];
  for (const b of components(merged, w, h)) {
    // glyphs inside this block
    const inside = glyphs.filter((g) => g.x0 >= b.x0 && g.x1 <= b.x1 && g.y0 >= b.y0 && g.y1 <= b.y1);
    if (inside.length < 2) continue;
    const x0 = Math.min(...inside.map((g) => g.x0)), y0 = Math.min(...inside.map((g) => g.y0));
    const x1 = Math.max(...inside.map((g) => g.x1)), y1 = Math.max(...inside.map((g) => g.y1));
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < m * 1.2 && bh < m * 1.2) continue;
    // ink density: real text is neither blank nor a solid blob
    let inkPx = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) inkPx += ink[y * w + x]!;
    const density = inkPx / (bw * bh);
    if (density < 0.04 || density > 0.65) continue;
    // surrounded by light, fairly flat paper (a bubble), not by dark artwork
    const ring: number[] = [];
    const pad = Math.max(3, Math.round(m * 0.4));
    for (let x = Math.max(0, x0 - pad); x <= Math.min(w - 1, x1 + pad); x++) {
      if (y0 - pad >= 0) ring.push(gray[(y0 - pad) * w + x]!);
      if (y1 + pad < h) ring.push(gray[(y1 + pad) * w + x]!);
    }
    for (let y = Math.max(0, y0 - pad); y <= Math.min(h - 1, y1 + pad); y++) {
      if (x0 - pad >= 0) ring.push(gray[y * w + x0 - pad]!);
      if (x1 + pad < w) ring.push(gray[y * w + x1 + pad]!);
    }
    ring.sort((a, b) => a - b);
    const med = ring.length ? ring[ring.length >> 1]! : 255;
    if (med < 140) continue;
    blocks.push({ x: x0 / s, y: y0 / s, w: bw / s, h: bh / s });
  }
  return blocks;
}

/**
 * Splits a block of vertical text into its columns, using the gaps between them.
 * Returns x-ranges ordered right to left (the manga reading order). `gray` is a w*h greyscale crop.
 */
export function columnRanges(gray: Uint8Array, w: number, h: number): [number, number][] {
  const ink = new Int32Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (gray[y * w + x]! < 128) ink[x]!++;
  const peak = Math.max(...ink);
  const noise = Math.max(1, Math.round(peak * 0.02));
  const runs: [number, number][] = [];
  let start = -1;
  for (let x = 0; x <= w; x++) {
    const on = x < w && ink[x]! > noise;
    if (on && start < 0) start = x;
    if (!on && start >= 0) { runs.push([start, x]); start = -1; }
  }
  if (runs.length <= 1) return runs.length ? runs : [[0, w]];
  const widest = Math.max(...runs.map(([a, b]) => b - a));
  const merged: [number, number][] = [runs[0]!];
  for (const r of runs.slice(1)) {
    const last = merged[merged.length - 1]!;
    if (r[0] - last[1] < widest * 0.2) last[1] = r[1]; else merged.push([r[0], r[1]]);
  }
  return merged.reverse();
}
