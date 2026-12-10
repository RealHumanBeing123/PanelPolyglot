// Removes text from an image ("cleaning") and finds room for the new text.
// Everything here works on plain RGBA pixel arrays so it can run (and be tested) anywhere.
import type { Box } from "./types";

export interface RGBA { data: Uint8ClampedArray; width: number; height: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function clipBox(b: Box, W: number, H: number): Box {
  const x0 = clamp(Math.floor(b.x), 0, W), y0 = clamp(Math.floor(b.y), 0, H);
  const x1 = clamp(Math.ceil(b.x + b.w), 0, W), y1 = clamp(Math.ceil(b.y + b.h), 0, H);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}
const grow = (b: Box, px: number): Box => ({ x: b.x - px, y: b.y - px, w: b.w + 2 * px, h: b.h + 2 * px });

function median(a: number[]): number {
  if (!a.length) return 255;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1]!;
}

export interface Background { color: [number, number, number]; flat: boolean; spread: number }

/** Looks at a thin ring just outside the box to guess what the background looks like. */
export function estimateBackground(img: RGBA, box: Box): Background {
  const { data, width: W, height: H } = img;
  const inner = clipBox(box, W, H);
  const outer = clipBox(grow(inner, 4), W, H);
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  const take = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    rs.push(data[i]!); gs.push(data[i + 1]!); bs.push(data[i + 2]!);
  };
  for (let y = outer.y; y < outer.y + outer.h; y++) {
    for (let x = outer.x; x < outer.x + outer.w; x++) {
      const inside = x >= inner.x && x < inner.x + inner.w && y >= inner.y && y < inner.y + inner.h;
      if (!inside) take(x, y);
    }
  }
  if (!rs.length) { // box fills the whole image: use its own border
    for (let x = inner.x; x < inner.x + inner.w; x++) { take(x, inner.y); take(x, inner.y + inner.h - 1); }
  }
  const c: [number, number, number] = [median(rs), median(gs), median(bs)];
  let dev = 0;
  for (let i = 0; i < rs.length; i++) dev += Math.max(Math.abs(rs[i]! - c[0]), Math.abs(gs[i]! - c[1]), Math.abs(bs[i]! - c[2]));
  const spread = rs.length ? dev / rs.length : 0;
  return { color: c, flat: spread < 12, spread };
}

function otsu(hist: number[], total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let sumB = 0, wB = 0, best = 0, thr = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/** Square dilation using two running-max passes. */
function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) if (mask[y * w + k]) { v = 1; break; }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) if (tmp[k * w + x]) { v = 1; break; }
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Fills the masked pixels from their surroundings, ring by ring, then softens the result. */
function inpaint(img: RGBA, win: Box, mask: Uint8Array) {
  const { data, width: W, height: H } = img;
  const w = win.w, h = win.h;
  const unknown = Uint8Array.from(mask);
  let remaining = 0;
  for (let i = 0; i < unknown.length; i++) if (unknown[i]) remaining++;
  const isKnown = (x: number, y: number) => {
    // pixels outside the window (but inside the image) are always known
    if (x < 0 || y < 0 || x >= w || y >= h) {
      const gx = win.x + x, gy = win.y + y;
      return gx >= 0 && gy >= 0 && gx < W && gy < H;
    }
    return !unknown[y * w + x];
  };
  let guard = Math.max(w, h) + 5;
  while (remaining > 0 && guard-- > 0) {
    const batch: { i: number; r: number; g: number; b: number }[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!unknown[y * w + x]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            if (!isKnown(x + dx, y + dy)) continue;
            const j = ((win.y + y + dy) * W + (win.x + x + dx)) * 4;
            r += data[j]!; g += data[j + 1]!; b += data[j + 2]!; n++;
          }
        }
        if (n) batch.push({ i: y * w + x, r: r / n, g: g / n, b: b / n });
      }
    }
    if (!batch.length) break;
    for (const p of batch) {
      const x = p.i % w, y = (p.i / w) | 0;
      const j = ((win.y + y) * W + (win.x + x)) * 4;
      data[j] = p.r; data[j + 1] = p.g; data[j + 2] = p.b; data[j + 3] = 255;
      unknown[p.i] = 0; remaining--;
    }
  }
  // two gentle blur passes, only on pixels we filled, to hide streaks
  for (let pass = 0; pass < 2; pass++) {
    const copy = new Uint8ClampedArray(data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!mask[y * w + x]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const gx = win.x + x + dx, gy = win.y + y + dy;
            if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
            const j = (gy * W + gx) * 4;
            r += copy[j]!; g += copy[j + 1]!; b += copy[j + 2]!; n++;
          }
        }
        const j = ((win.y + y) * W + (win.x + x)) * 4;
        data[j] = r / n; data[j + 1] = g / n; data[j + 2] = b / n;
      }
    }
  }
}

export interface CleanResult { flat: boolean; coverage: number; bg: [number, number, number]; /** the area that was looked at and which pixels in it were text (1 = text); only when text was found */ win?: Box; mask?: Uint8Array }

/**
 * Erases the text inside `box` (the OCR box) in place.
 * Flat bubble -> painted with the bubble colour. Busy background -> filled from the surroundings.
 */
export function cleanRegion(img: RGBA, box: Box): CleanResult {
  const { data, width: W, height: H } = img;
  const pad = Math.max(2, Math.round(Math.min(box.w, box.h) * 0.08));
  const win = clipBox(grow(box, pad), W, H);
  if (win.w < 2 || win.h < 2) return { flat: true, coverage: 0, bg: [255, 255, 255] };
  const bg = estimateBackground(img, win);
  const [br, bgc, bb] = bg.color;

  const dist = new Uint8Array(win.w * win.h);
  const hist = new Array<number>(256).fill(0);
  for (let y = 0; y < win.h; y++) {
    for (let x = 0; x < win.w; x++) {
      const j = ((win.y + y) * W + (win.x + x)) * 4;
      const d = Math.max(Math.abs(data[j]! - br), Math.abs(data[j + 1]! - bgc), Math.abs(data[j + 2]! - bb));
      dist[y * win.w + x] = d;
      hist[d]!++;
    }
  }
  const t = otsu(hist, win.w * win.h);
  const thr = clamp(t * 0.7, 24, 90);
  let mask: Uint8Array = new Uint8Array(win.w * win.h);
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (dist[i]! > thr) { mask[i] = 1; count++; }
  if (!count) return { flat: bg.flat, coverage: 0, bg: bg.color };
  const r = clamp(Math.round(Math.min(box.w, box.h) / 40), 2, 5);
  mask = dilate(mask, win.w, win.h, r);
  let covered = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) covered++;

  if (bg.flat) {
    for (let y = 0; y < win.h; y++) {
      for (let x = 0; x < win.w; x++) {
        if (!mask[y * win.w + x]) continue;
        const j = ((win.y + y) * W + (win.x + x)) * 4;
        data[j] = br; data[j + 1] = bgc; data[j + 2] = bb; data[j + 3] = 255;
      }
    }
  } else {
    inpaint(img, win, mask);
  }
  return { flat: bg.flat, coverage: covered / mask.length, bg: bg.color, win, mask };
}

/**
 * Grows a rectangle outwards from the text until it meets the bubble outline,
 * so the new text can use the whole bubble. `others` are text boxes treated as "inside".
 */
export function fitRectInBubble(img: RGBA, seed: Box, others: Box[] = []): Box {
  const { data, width: W, height: H } = img;
  const s = clipBox(seed, W, H);
  const bg = estimateBackground(img, s);
  if (!bg.flat) return clipBox(grow(s, Math.round(Math.min(s.w, s.h) * 0.08)), W, H);

  const boxes = [s, ...others].map((b) => clipBox(grow(b, 2), W, H));
  const inText = (x: number, y: number) => boxes.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
  const ok = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    if (inText(x, y)) return true;
    const j = (y * W + x) * 4;
    const d = Math.max(Math.abs(data[j]! - bg.color[0]), Math.abs(data[j + 1]! - bg.color[1]), Math.abs(data[j + 2]! - bg.color[2]));
    return d <= 60;
  };
  let L = s.x, R = s.x + s.w, T = s.y, B = s.y + s.h;
  const maxW = s.w * 2.2 + 20, maxH = s.h * 2.2 + 20;
  const blocked = { L: false, R: false, T: false, B: false };
  const step = 2;
  const badRatio = (x0: number, y0: number, x1: number, y1: number) => {
    let bad = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (!ok(x, y)) bad++; }
    return n ? bad / n : 1;
  };
  for (let iter = 0; iter < 800 && (!blocked.L || !blocked.R || !blocked.T || !blocked.B); iter++) {
    if (!blocked.L) { if (R - (L - step) <= maxW && badRatio(L - step, T, L, B) <= 0.02) L -= step; else blocked.L = true; }
    if (!blocked.R) { if ((R + step) - L <= maxW && badRatio(R, T, R + step, B) <= 0.02) R += step; else blocked.R = true; }
    if (!blocked.T) { if (B - (T - step) <= maxH && badRatio(L, T - step, R, T) <= 0.02) T -= step; else blocked.T = true; }
    if (!blocked.B) { if ((B + step) - T <= maxH && badRatio(L, B, R, B + step) <= 0.02) B += step; else blocked.B = true; }
  }
  // keep a small margin from the outline, but never shrink below the original text
  const mx = (R - L) * 0.05, my = (B - T) * 0.05;
  const out = { x: Math.min(s.x, L + mx), y: Math.min(s.y, T + my), w: 0, h: 0 };
  const x1 = Math.max(s.x + s.w, R - mx), y1 = Math.max(s.y + s.h, B - my);
  out.w = x1 - out.x; out.h = y1 - out.y;
  return out;
}

/** Black text on light backgrounds, white text on dark ones. */
export function suggestTextColor(bg: [number, number, number]): "black" | "white" {
  return 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2] >= 128 ? "black" : "white";
}
