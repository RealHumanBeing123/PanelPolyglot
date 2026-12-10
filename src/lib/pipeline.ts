// The whole "scan a page" job: read text -> group into bubbles -> translate -> clean the image -> place text boxes.
import { cleanRegion, estimateBackground, fitRectInBubble, suggestTextColor, type RGBA } from "./cleaner";
import { guessEmotion } from "./emotion";
import { FONTS } from "./fonts";
import { groupLines } from "./grouping";
import { aiInpaintRegions } from "./inpaint";
import { EMPTY_KB, addRevision, voiceNote, type Knowledge } from "./knowledge";
import type { Api } from "./ocrspace";
import { runOcr, runOcrOnBox } from "./ocr";
import { fitFontSize } from "./render";
import { bubbleShape } from "./shape";
import { looksLikeSfx, noteBox } from "./sfx";
import { translateAll, type Translated } from "./translate";
import type { Box, Page, Settings, TextItem } from "./types";

export const uid = () => Math.random().toString(36).slice(2, 9);

export function resetWork(page: Page) {
  const g = page.work.getContext("2d")!;
  g.clearRect(0, 0, page.w, page.h);
  g.drawImage(page.orig, 0, 0);
}

/** Erases the original text of one box on the page's working copy (starting from the untouched pixels). */
export function cleanBox(page: Page, box: Box) {
  const g = page.work.getContext("2d")!;
  const pad = Math.max(8, Math.round(Math.min(box.w, box.h) * 0.2));
  const x = Math.max(0, Math.floor(box.x - pad)), y = Math.max(0, Math.floor(box.y - pad));
  const w = Math.min(page.w - x, Math.ceil(box.w + 2 * pad)), h = Math.min(page.h - y, Math.ceil(box.h + 2 * pad));
  g.drawImage(page.orig, x, y, w, h, x, y, w, h);
  const d = g.getImageData(0, 0, page.w, page.h);
  cleanRegion(d as RGBA, box);
  g.putImageData(d, 0, 0);
}

/** Translates with the chosen service, using the glossary and (unless skipped) the translation memory. */
export function translateTexts(texts: string[], s: Settings, api: Api, progress: (m: string) => void, kb: Knowledge = EMPTY_KB, skipMemory = false, meta: { speakers?: (string | undefined)[]; context?: string[] } = {}): Promise<Translated[]> {
  const notes = texts.map((_, i) => voiceNote(meta.speakers?.[i], kb.voices));
  return translateAll(texts, s, api, progress, async (t, p) => (await import("./offline")).translateOffline(t, s, p), { kb, skipMemory, context: meta.context, notes });
}

/** The area of a box on the original page (hand-added boxes have no recorded source, so use the box itself). */
export const boxArea = (it: TextItem): Box => (it.source.w > 0 ? it.source : { x: it.cx - it.w / 2, y: it.cy - it.h / 2, w: it.w, h: it.h });

/** "Read again": reads only this box's area and translates what it finds. */
export async function redetectItem(page: Page, it: TextItem, s: Settings, api: Api, progress: (m: string) => void, kb: Knowledge): Promise<{ original: string; source: Box; text: string; via: Translated["via"] }> {
  const lines = await runOcrOnBox(page.orig, boxArea(it), s, api, progress);
  const regions = groupLines(lines, s.sourceLang !== "eng");
  if (!regions.length) throw new Error("No text was found in this box. Move the box over the text, or try another reader in Settings.");
  const cjk = s.sourceLang !== "eng";
  const original = regions.map((r) => r.original).join(cjk ? "" : " ");
  const x0 = Math.min(...regions.map((r) => r.box.x)), y0 = Math.min(...regions.map((r) => r.box.y));
  const x1 = Math.max(...regions.map((r) => r.box.x + r.box.w)), y1 = Math.max(...regions.map((r) => r.box.y + r.box.h));
  const [tr] = await translateTexts([original], s, api, progress, kb, false);
  return { original, source: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, text: (tr?.text ?? "").trim(), via: tr?.via };
}

/** "Translate again": a fresh translation of the box's original text (never taken from memory). */
export async function retranslateItem(it: TextItem, s: Settings, api: Api, progress: (m: string) => void, kb: Knowledge, pageOriginals: string[] = []): Promise<string> {
  if (!it.original.trim()) throw new Error("This box has no original text to translate. Use the Read again button first.");
  const [tr] = await translateTexts([it.original], s, api, progress, kb, true, { speakers: [it.speaker], context: pageOriginals });
  return (tr?.text ?? "").trim();
}

/** Puts the original pixels of an area back (the opposite of cleaning it). */
export function restoreBox(page: Page, box: Box) {
  const pad = Math.max(8, Math.round(Math.min(box.w, box.h) * 0.2));
  const x = Math.max(0, Math.floor(box.x - pad)), y = Math.max(0, Math.floor(box.y - pad));
  const w = Math.min(page.w - x, Math.ceil(box.w + 2 * pad)), h = Math.min(page.h - y, Math.ceil(box.h + 2 * pad));
  page.work.getContext("2d")!.drawImage(page.orig, x, y, w, h, x, y, w, h);
}

/** Sound-effect mode on: keep the original lettering and turn the box into a small note beside it. */
export function enableSfx(page: Page, it: TextItem): TextItem {
  const area = boxArea(it);
  if (it.source.w > 0) restoreBox(page, it.source);
  const nb = noteBox(area, page.w, page.h);
  const n: TextItem = {
    ...it, sfx: true, sfxPrev: { cx: it.cx, cy: it.cy, w: it.w, h: it.h, rot: it.rot },
    cx: nb.cx, cy: nb.cy, w: nb.w, h: nb.h, rot: 0, italic: true, color: "black", colorHex: undefined,
    outline: "white", outlineHex: undefined, outlineWidth: 0.22, autoFit: true, shape: undefined,
  };
  n.size = fitFontSize(n);
  return n;
}

/** Sound-effect mode off: wipe the original again and put the box back where it was. */
export function disableSfx(page: Page, it: TextItem, autoClean: boolean): TextItem {
  if (autoClean && it.source.w > 0) cleanBox(page, it.source);
  const n: TextItem = { ...it, sfx: false, ...(it.sfxPrev ?? {}), sfxPrev: undefined };
  n.size = fitFontSize(n);
  return n;
}

export async function analyzePage(
  page: Page,
  s: Settings,
  api: Api,
  progress: (m: string) => void,
  kb: Knowledge = EMPTY_KB,
): Promise<TextItem[]> {
  const lines = await runOcr(page.orig, s, api, progress);
  const regions = groupLines(lines, s.sourceLang !== "eng");
  if (!regions.length) return [];

  const translated = await translateTexts(regions.map((r) => r.original), s, api, progress, kb, false, { context: regions.map((r) => r.original) });

  progress("Cleaning the image…");
  resetWork(page);
  const g = page.work.getContext("2d")!;
  const img = g.getImageData(0, 0, page.w, page.h);
  const cleaned = regions.map((r) => (s.autoClean ? cleanRegion(img as RGBA, r.box) : null));
  const bgs = regions.map((r, i) => cleaned[i]?.bg ?? estimateBackground(img as RGBA, r.box).color);
  if (s.autoClean) {
    g.putImageData(img, 0, 0);
    await aiInpaintRegions(page, cleaned, s, api, progress); // optional; keeps the result above if it fails
  }

  progress("Fitting text to the bubbles…");
  const medianLH = [...regions].map((r) => r.lineHeight).sort((a, b) => a - b)[regions.length >> 1] ?? 1;
  return regions.map((r, i) => {
    const others = regions.filter((_, j) => j !== i).map((o) => o.box);
    const box = fitRectInBubble(img as RGBA, r.box, others);
    const tr = translated[i] ?? { text: "" };
    const emotion = tr.emotion && FONTS[tr.emotion] ? tr.emotion : guessEmotion(r.original, tr.text, r.lineHeight / medianLH);
    const item: TextItem = {
      id: uid(), original: r.original, text: tr.text.trim(),
      cx: box.x + box.w / 2, cy: box.y + box.h / 2, w: box.w, h: box.h, rot: 0,
      font: emotion, size: 20, autoFit: true,
      color: suggestTextColor(bgs[i]!), outline: "none", outlineWidth: 0.16,
      bold: false, italic: false, underline: false, source: r.box,
      history: addRevision(undefined, tr.text.trim(), tr.via === "memory" ? "memory" : "scan"),
    };
    const shape = bubbleShape(img as RGBA, box);
    if (shape) item.shape = shape;
    item.size = fitFontSize(item);
    return s.sfxAuto && looksLikeSfx(r.original) ? enableSfx(page, item) : item;
  });
}
