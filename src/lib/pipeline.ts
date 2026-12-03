// The whole "scan a page" job: read text -> group into bubbles -> translate -> clean the image -> place text boxes.
import { cleanRegion, estimateBackground, fitRectInBubble, suggestTextColor, type RGBA } from "./cleaner";
import { guessEmotion } from "./emotion";
import { FONTS } from "./fonts";
import { groupLines } from "./grouping";
import { ocrWithOcrSpace, type Api } from "./ocrspace";
import { fitFontSize } from "./render";
import { translateAll } from "./translate";
import type { Box, OcrLine, Page, Settings, TextItem } from "./types";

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

export async function analyzePage(
  page: Page,
  s: Settings,
  api: Api,
  progress: (m: string) => void,
): Promise<TextItem[]> {
  let lines: OcrLine[];
  if (s.ocrProvider === "tesseract") {
    const off = await import("./offline");
    lines = await off.ocrOffline(page.orig, s, progress);
  } else {
    lines = await ocrWithOcrSpace(page.orig, s, api, progress);
  }
  const regions = groupLines(lines, s.sourceLang !== "eng");
  if (!regions.length) return [];

  const translated = await translateAll(
    regions.map((r) => r.original), s, api, progress,
    async (texts, p) => (await import("./offline")).translateOffline(texts, s, p),
  );

  progress("Cleaning the image…");
  resetWork(page);
  const g = page.work.getContext("2d")!;
  const img = g.getImageData(0, 0, page.w, page.h);
  const bgs = regions.map((r) => (s.autoClean ? cleanRegion(img as RGBA, r.box).bg : estimateBackground(img as RGBA, r.box).color));
  if (s.autoClean) g.putImageData(img, 0, 0);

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
    };
    item.size = fitFontSize(item);
    return item;
  });
}
