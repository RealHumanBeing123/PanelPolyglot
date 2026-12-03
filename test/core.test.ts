import { describe, expect, it } from "vitest";
import { cleanRegion, fitRectInBubble, type RGBA } from "../src/lib/cleaner";
import { groupLines, dedupeLines } from "../src/lib/grouping";
import { guessEmotion } from "../src/lib/emotion";
import type { OcrLine } from "../src/lib/types";

function makeImage(W: number, H: number, fn: (x: number, y: number) => [number, number, number]): RGBA {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = fn(x, y);
    const i = (y * W + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}
const px = (img: RGBA, x: number, y: number) => { const i = (y * img.width + x) * 4; return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!]; };

// white speech bubble (ellipse with black outline) on a grey page, with fake "text" strokes inside
function bubble() {
  const cx = 150, cy = 100, rx = 120, ry = 80;
  return makeImage(300, 200, (x, y) => {
    const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    if (Math.abs(e - 1) < 0.05) return [0, 0, 0];
    if (e > 1) return [170, 170, 170];
    // text-like strokes
    const inBox = x >= 100 && x < 200 && y >= 80 && y < 120;
    if (inBox && (x % 10 < 3 || (y % 12 < 3 && x % 10 < 8))) return [10, 10, 10];
    return [255, 255, 255];
  });
}

describe("cleanRegion", () => {
  it("wipes text from a flat bubble and keeps the outline", () => {
    const img = bubble();
    const outlineBefore = px(img, 30, 100);
    const res = cleanRegion(img, { x: 100, y: 80, w: 100, h: 40 });
    expect(res.flat).toBe(true);
    for (let y = 80; y < 120; y++) for (let x = 100; x < 200; x++) expect(px(img, x, y)[0]).toBeGreaterThan(245);
    expect(px(img, 30, 100)).toEqual(outlineBefore);
  });

  it("rebuilds a gradient background behind the text", () => {
    const grad = (x: number, y: number): [number, number, number] => [60 + x * 0.5, 90 + y * 0.4, 150];
    const clean = makeImage(300, 200, grad);
    const img = makeImage(300, 200, (x, y) => (x >= 100 && x < 200 && y >= 80 && y < 120 && (x % 10 < 3) ? [250, 250, 250] : grad(x, y)));
    const res = cleanRegion(img, { x: 100, y: 80, w: 100, h: 40 });
    expect(res.flat).toBe(false);
    let worst = 0;
    for (let y = 80; y < 120; y++) for (let x = 100; x < 200; x++) {
      const a = px(img, x, y), b = px(clean, x, y);
      worst = Math.max(worst, Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!), Math.abs(a[2]! - b[2]!));
    }
    expect(worst).toBeLessThan(25);
  });

  it("handles white text on a dark bubble", () => {
    const img = makeImage(200, 120, (x, y) => (x >= 60 && x < 140 && y >= 40 && y < 80 && x % 8 < 3 ? [255, 255, 255] : [20, 20, 20]));
    cleanRegion(img, { x: 60, y: 40, w: 80, h: 40 });
    for (let y = 40; y < 80; y++) for (let x = 60; x < 140; x++) expect(px(img, x, y)[0]).toBeLessThan(40);
  });
});

describe("fitRectInBubble", () => {
  it("grows the text box to fill the bubble without crossing the outline", () => {
    const img = bubble();
    cleanRegion(img, { x: 100, y: 80, w: 100, h: 40 });
    const seed = { x: 100, y: 80, w: 100, h: 40 };
    const r = fitRectInBubble(img, seed);
    expect(r.w).toBeGreaterThan(seed.w * 1.3);
    expect(r.h).toBeGreaterThan(seed.h * 1.3);
    // none of the rectangle's border pixels may be outline black
    for (let x = Math.ceil(r.x); x < r.x + r.w; x++) for (const y of [Math.ceil(r.y), Math.floor(r.y + r.h - 1)]) expect(px(img, x, y)[0]).toBeGreaterThan(100);
    for (let y = Math.ceil(r.y); y < r.y + r.h; y++) for (const x of [Math.ceil(r.x), Math.floor(r.x + r.w - 1)]) expect(px(img, x, y)[0]).toBeGreaterThan(100);
  });
  it("does not run away on a busy background", () => {
    const img = makeImage(300, 200, (x, y) => ((x + y) % 7 < 3 ? [30, 60, 90] : [200, 180, 120]));
    const seed = { x: 100, y: 80, w: 100, h: 40 };
    const r = fitRectInBubble(img, seed);
    expect(r.w).toBeLessThan(seed.w * 1.3);
  });
});

const L = (text: string, x: number, y: number, w: number, h: number, orient: "h" | "v"): OcrLine => ({ text, box: { x, y, w, h }, orient });

describe("groupLines", () => {
  it("groups vertical columns into one bubble and reads them right to left", () => {
    const lines = [
      L("おはよう", 260, 100, 40, 160, "v"),
      L("ございます", 215, 100, 40, 200, "v"),
      L("べつの", 20, 600, 40, 120, "v"),
    ];
    const regions = groupLines(lines, true);
    expect(regions.length).toBe(2);
    const big = regions.find((r) => r.original.includes("おはよう"))!;
    expect(big.original).toBe("おはようございます");
    expect(big.orient).toBe("v");
  });
  it("groups horizontal lines top to bottom with spaces", () => {
    const regions = groupLines([L("WORLD", 50, 140, 100, 30, "h"), L("HELLO", 50, 100, 100, 30, "h")], false);
    expect(regions.length).toBe(1);
    expect(regions[0]!.original).toBe("HELLO WORLD");
  });
  it("drops noise and duplicate lines", () => {
    expect(groupLines([L("...", 10, 10, 20, 10, "h")], false).length).toBe(0);
    expect(dedupeLines([L("abc", 10, 10, 50, 20, "h"), L("abcd", 11, 10, 50, 20, "h")]).length).toBe(1);
  });
});

describe("guessEmotion", () => {
  it("maps punctuation to moods", () => {
    expect(guessEmotion("", "STOP IT!!")).toBe("angry");
    expect(guessEmotion("", "What?!")).toBe("scared");
    expect(guessEmotion("", "Well...")).toBe("sad");
    expect(guessEmotion("", "Hello there")).toBe("neutral");
  });
});

import { findTextBlocks } from "../src/lib/segment";

describe("findTextBlocks", () => {
  it("finds a vertical and a horizontal block of fake text on white", () => {
    const W = 600, H = 800;
    // hollow 16x16 "characters" (like real glyphs: strokes, not solid blobs), 22px apart
    const glyph = (lx: number, ly: number) => lx >= 0 && lx < 16 && ly >= 0 && ly < 16 && (lx < 3 || lx > 12 || ly < 3 || ly > 12 || lx === ly);
    const img = makeImage(W, H, (x, y) => {
      for (let i = 0; i < 6; i++) if (glyph(x - 450, y - (100 + i * 22))) return [0, 0, 0];
      for (let i = 0; i < 5; i++) if (glyph(x - 420, y - (100 + i * 22))) return [0, 0, 0];
      for (let i = 0; i < 5; i++) if (glyph(x - (100 + i * 22), y - 500)) return [0, 0, 0];
      return [255, 255, 255];
    });
    const blocks = findTextBlocks(img);
    expect(blocks.length).toBe(2);
    const v = blocks.find((b) => b.x > 300)!;
    expect(v.h).toBeGreaterThan(v.w);
    const h = blocks.find((b) => b.x < 300)!;
    expect(h.w).toBeGreaterThan(h.h);
  });
});

import { columnRanges } from "../src/lib/segment";

describe("columnRanges", () => {
  it("splits two vertical columns and orders them right to left", () => {
    const w = 120, h = 200, g = new Uint8Array(w * h).fill(255);
    const glyph = (x0: number, y0: number) => { for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) if (x < 4 || x > 25 || y < 4 || y > 25) g[(y0 + y) * w + x0 + x] = 0; };
    for (let i = 0; i < 5; i++) glyph(70, 10 + i * 36);  // right column
    for (let i = 0; i < 4; i++) glyph(15, 10 + i * 36);  // left column
    const cols = columnRanges(g, w, h);
    expect(cols.length).toBe(2);
    expect(cols[0]![0]).toBeGreaterThan(cols[1]![0]); // right column first
  });
  it("keeps a single column as one, even when a character has a thin gap inside (like 明)", () => {
    const w = 80, h = 200, g = new Uint8Array(w * h).fill(255);
    // one column of 5 characters, each made of two radicals 2px apart
    for (let i = 0; i < 5; i++) for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) {
      const left = x >= 0 && x < 13, right = x >= 15 && x < 28;
      if ((left || right) && (x % 13 < 3 || x % 13 > 9 || y < 3 || y > 26)) g[(10 + i * 36 + y) * w + 25 + x] = 0;
    }
    expect(columnRanges(g, w, h).length).toBe(1);
  });
});
