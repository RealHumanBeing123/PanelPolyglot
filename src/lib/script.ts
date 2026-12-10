// Exporting the script: every page's original text and translation, in reading order, for proofreading.
import type { TextItem } from "./types";

export interface ScriptPage { name: string; items: Pick<TextItem, "original" | "text">[] }

const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Spreadsheet file (opens in Excel / Sheets). Starts with a byte-order mark so Japanese shows correctly. */
export function scriptToCsv(pages: ScriptPage[]): string {
  const rows = [["Page", "Line", "Original", "Translation"]];
  pages.forEach((p, pi) => p.items.forEach((it, i) => rows.push([p.name || String(pi + 1), String(i + 1), it.original, it.text])));
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Plain text, easy to read or send to an editor. */
export function scriptToText(pages: ScriptPage[]): string {
  const out: string[] = [];
  pages.forEach((p, pi) => {
    out.push(`=== ${p.name || `Page ${pi + 1}`} ===`);
    if (!p.items.length) out.push("(no text)");
    p.items.forEach((it, i) => {
      out.push(`${i + 1}. ${it.original || "(added by hand)"}`);
      out.push(`   → ${it.text || "(empty)"}`);
    });
    out.push("");
  });
  return out.join("\n");
}

/** Moves the item with id `from` to the place of the item with id `to` (drag and drop in the Script list). */
export function moveItem<T extends { id: string }>(items: T[], from: string, to: string): T[] {
  const a = items.findIndex((i) => i.id === from), b = items.findIndex((i) => i.id === to);
  if (a < 0 || b < 0 || a === b) return items;
  const out = [...items];
  const [m] = out.splice(a, 1);
  out.splice(b, 0, m!);
  return out;
}
/** Moves one step up (-1) or down (+1). */
export function nudgeItem<T extends { id: string }>(items: T[], id: string, dir: -1 | 1): T[] {
  const i = items.findIndex((x) => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= items.length) return items;
  return moveItem(items, id, items[j]!.id);
}
