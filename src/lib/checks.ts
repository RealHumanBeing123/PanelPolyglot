// Warnings about a translated box: text that had to shrink a lot, or is far longer than the original.
import type { Page, TextItem } from "./types";

export interface Warning { kind: "small" | "shrunk" | "long"; text: string }

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2) : 0; };

/** Why this box may be hard to read (empty list = looks fine). `items` are all boxes on the same page. */
export function boxWarnings(it: TextItem, items: TextItem[], pageH: number): Warning[] {
  const out: Warning[] = [];
  if (!it.text.trim() || it.sfx) return out;
  if (it.size < Math.max(9, pageH * 0.008)) out.push({ kind: "small", text: "The text is very small. Shorten it, or make the box bigger." });
  const sizes = items.filter((i) => i.id !== it.id && i.autoFit && !i.sfx && i.text.trim()).map((i) => i.size);
  if (sizes.length >= 2 && it.size < median(sizes) * 0.6) out.push({ kind: "shrunk", text: "The text is much smaller than the other boxes on this page. Try a shorter wording." });
  const o = it.original.replace(/\s+/g, "").length, t = it.text.replace(/\s+/g, "").length;
  if (o >= 2 && t > o * 4 && t > 40) out.push({ kind: "long", text: "The translation is much longer than the original." });
  return out;
}

export const pageWarnings = (p: Page) => p.items.map((it) => ({ it, w: boxWarnings(it, p.items, p.h) })).filter((x) => x.w.length);
