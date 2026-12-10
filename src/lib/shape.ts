// Fitting text to the real outline of a speech bubble (round, oval, spiky) instead of a plain rectangle.
// We measure how wide the bubble is at every height, then give each line of text the width that is free there:
// short lines near the top and bottom of an oval, long lines in the middle, every line centred in the bubble.
import type { RGBA } from "./cleaner";
import { estimateBackground } from "./cleaner";
import type { Box } from "./types";

/** For rows y0, y0+step, y0+2*step, …: where the free space starts and ends. right <= left means "no space". */
export interface Shape { y0: number; step: number; left: number[]; right: number[] }

const STEP = 2;

export function spanAt(sh: Shape, y: number): [number, number] | null {
  const i = Math.round((y - sh.y0) / sh.step);
  if (i < 0 || i >= sh.left.length) return null;
  return sh.right[i]! > sh.left[i]! ? [sh.left[i]!, sh.right[i]!] : null;
}

/** First and last height (page pixels) where the bubble has free space. */
export function extentOf(sh: Shape): [number, number] {
  let a = -1, b = -1;
  for (let i = 0; i < sh.left.length; i++) if (sh.right[i]! > sh.left[i]!) { if (a < 0) a = i; b = i; }
  return a < 0 ? [sh.y0, sh.y0] : [sh.y0 + a * sh.step, sh.y0 + (b + 1) * sh.step];
}

/**
 * Measures the bubble around a text box on a CLEANED page. Returns null when the background is busy
 * (artwork behind the text), because then there is no clear outline to follow.
 */
export function bubbleShape(img: RGBA, box: Box): Shape | null {
  const { data, width: W, height: H } = img;
  const bg = estimateBackground(img, box);
  if (!bg.flat || box.w < 8 || box.h < 8) return null;
  const padX = box.w * 0.5, padY = box.h * 1.2;
  const wx0 = Math.max(0, Math.floor(box.x - padX)), wy0 = Math.max(0, Math.floor(box.y - padY));
  const wx1 = Math.min(W, Math.ceil(box.x + box.w + padX)), wy1 = Math.min(H, Math.ceil(box.y + box.h + padY));
  const gw = Math.ceil((wx1 - wx0) / STEP), gh = Math.ceil((wy1 - wy0) / STEP);
  if (gw < 3 || gh < 3) return null;
  const inBubble = new Uint8Array(gw * gh);
  const ok = (gx: number, gy: number) => {
    const x = wx0 + gx * STEP, y = wy0 + gy * STEP;
    const j = (y * W + x) * 4;
    return Math.max(Math.abs(data[j]! - bg.color[0]), Math.abs(data[j + 1]! - bg.color[1]), Math.abs(data[j + 2]! - bg.color[2])) <= 60;
  };
  // flood fill outwards from the middle of the text box through background-coloured pixels
  const cgx = Math.min(gw - 1, Math.max(0, Math.round((box.x + box.w / 2 - wx0) / STEP)));
  const cgy = Math.min(gh - 1, Math.max(0, Math.round((box.y + box.h / 2 - wy0) / STEP)));
  const seen = new Uint8Array(gw * gh);
  const stack: number[] = [];
  const push = (gx: number, gy: number) => { if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) return; const k = gy * gw + gx; if (seen[k]) return; seen[k] = 1; if (ok(gx, gy)) { inBubble[k] = 1; stack.push(k); } };
  // start from every background pixel of the text box (the cleaned text area), so one stray mark cannot block the start
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const x = wx0 + gx * STEP, y = wy0 + gy * STEP;
    if (x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h && (gx + gy) % 3 === 0) push(gx, gy);
  }
  if (!stack.length) push(cgx, cgy);
  while (stack.length) {
    const k = stack.pop()!;
    const gx = k % gw, gy = (k / gw) | 0;
    push(gx + 1, gy); push(gx - 1, gy); push(gx, gy + 1); push(gx, gy - 1);
  }
  const minX = box.x - box.w * 0.5, maxX = box.x + box.w * 1.5;
  const left: number[] = [], right: number[] = [];
  for (let gy = 0; gy < gh; gy++) {
    // the free run that contains (or is nearest to) the middle of the box; tiny gaps (specks) are bridged
    let best: [number, number] | null = null, run: [number, number] | null = null, gap = 0;
    const mid = cgx;
    for (let gx = 0; gx < gw; gx++) {
      if (inBubble[gy * gw + gx]) { if (run) { run[1] = gx; } else run = [gx, gx]; gap = 0; }
      else if (run && ++gap > 2) { if (!best || Math.abs((run[0] + run[1]) / 2 - mid) < Math.abs((best[0] + best[1]) / 2 - mid)) best = run; run = null; gap = 0; }
    }
    if (run && (!best || Math.abs((run[0] + run[1]) / 2 - mid) < Math.abs((best[0] + best[1]) / 2 - mid))) best = run;
    if (best) {
      left.push(Math.max(minX, wx0 + best[0] * STEP));
      right.push(Math.min(maxX, wx0 + (best[1] + 1) * STEP));
    } else { left.push(0); right.push(0); }
  }
  const sh: Shape = { y0: wy0, step: STEP, left, right };
  const [a, b] = extentOf(sh);
  return b - a >= box.h * 0.5 ? sh : null;
}

export interface Wrapped { lines: string[]; ys: number[]; xs: number[]; widths: number[] }

/** Free width and centre of a line whose vertical middle is y and height is lh (the narrowest part of that strip). */
function slot(sh: Shape, y: number, lh: number): { w: number; cx: number } {
  let l = -Infinity, r = Infinity;
  for (const yy of [y - lh * 0.45, y, y + lh * 0.45]) {
    const s = spanAt(sh, yy);
    if (!s) return { w: 0, cx: 0 };
    l = Math.max(l, s[0]); r = Math.min(r, s[1]);
  }
  return r > l ? { w: r - l, cx: (l + r) / 2 } : { w: 0, cx: 0 };
}

/** Centre of the widest row: the bubble's overall middle, which a stray mark on one row cannot move. */
function bubbleCentre(sh: Shape): number {
  let best = 0, c = 0;
  for (let i = 0; i < sh.left.length; i++) { const w = sh.right[i]! - sh.left[i]!; if (w > best) { best = w; c = (sh.left[i]! + sh.right[i]!) / 2; } }
  return c;
}

/** Breaks `text` into lines that follow the bubble: each line gets the width that is free at its height. */
export function wrapShaped(text: string, measure: (s: string) => number, sh: Shape, cy: number, lh: number, pad = 0.92): Wrapped {
  const paras = text.split("\n");
  const mid = bubbleCentre(sh);
  const attempt = (n: number): Wrapped => {
    const total = n * lh;
    const top = cy - total / 2 + lh / 2;
    const out: Wrapped = { lines: [], ys: [], xs: [], widths: [] };
    let k = 0;
    const place = () => { const y = top + k * lh; const s0 = slot(sh, y, lh); const s = { w: s0.w, cx: s0.cx * 0.2 + mid * 0.8 }; return { y, s }; };
    for (const para of paras) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { const { y, s } = place(); out.lines.push(""); out.ys.push(y); out.xs.push(s.cx); out.widths.push(s.w * pad); k++; continue; }
      let line = "";
      for (const w of words) {
        const { s } = place();
        const t = line ? `${line} ${w}` : w;
        if (line && measure(t) > s.w * pad) {
          const here = place(); out.lines.push(line); out.ys.push(here.y); out.xs.push(here.s.cx); out.widths.push(here.s.w * pad); k++;
          line = w;
        } else line = t;
      }
      const here = place(); out.lines.push(line); out.ys.push(here.y); out.xs.push(here.s.cx); out.widths.push(here.s.w * pad); k++;
    }
    return out;
  };
  // the number of lines decides where each line sits, which decides how wide it can be: settle on a stable answer
  let n = Math.max(1, paras.length), res = attempt(n);
  for (let i = 0; i < 6 && res.lines.length !== n; i++) { n = res.lines.length > n ? res.lines.length : Math.max(res.lines.length, n - 1); res = attempt(n); }
  if (res.lines.length !== n) res = attempt(Math.max(res.lines.length, n)); // use the taller guess so nothing overlaps
  // recompute positions for the final line count
  return res.lines.length === n ? res : { ...res, ys: res.ys.map((_, i) => cy - (res.lines.length * lh) / 2 + lh / 2 + i * lh) };
}
