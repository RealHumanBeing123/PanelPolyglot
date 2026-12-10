// Reading the text on a page with whichever reader is chosen in Settings.
import { dedupeLines, guessOrientation } from "./grouping";
import { canvasToJpeg, ocrWithOcrSpace, tilesFor, type Api } from "./ocrspace";
import { credsFor, isDemoCreds, providerById } from "./providers";
import { withFallback } from "./fallback";
import { findTextBlocks } from "./segment";
import { SRC_CODE } from "./translate";
import type { RGBA } from "./cleaner";
import type { Box, OcrLine, Settings } from "./types";

const LIMIT = 4_000_000; // stays under every service's upload limit (Textract: 5 MB)
const MAX_BLOCKS = 80;

const mk = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

async function call(api: Api, s: Settings, id: string, canvas: HTMLCanvasElement) {
  const { dataUrl, scale } = await canvasToJpeg(canvas, LIMIT);
  const res = await api.svcOcr({ provider: id, creds: credsFor(s, id), image: base64Of(dataUrl), mime: "image/jpeg", lang: SRC_CODE[s.sourceLang] ?? "auto" });
  return { res, scale };
}

/** Services that say where each line is: send the page in strips and place the lines from their coordinates. */
async function readWithGeometry(page: HTMLCanvasElement, s: Settings, api: Api, progress: (m: string) => void, id: string): Promise<OcrLine[]> {
  const tiles = tilesFor(page.height, s.tileHeight);
  const all: OcrLine[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]!;
    progress(tiles.length > 1 ? `Reading text (part ${i + 1}/${tiles.length})…` : "Reading text…");
    const c = mk(page.width, t.h);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(page, 0, t.y, page.width, t.h, 0, 0, page.width, t.h);
    const { res, scale } = await call(api, s, id, c);
    for (const l of res.lines) {
      if (!l.box || !l.text.trim()) continue;
      const b = l.box;
      const box: Box = res.rel
        ? { x: b.x * page.width, y: b.y * t.h + t.y, w: b.w * page.width, h: b.h * t.h }
        : { x: b.x / scale, y: b.y / scale + t.y, w: b.w / scale, h: b.h / scale };
      all.push({ text: l.text, box, orient: guessOrientation(box, l.text) });
    }
  }
  return dedupeLines(all);
}

/** Services that only return text: find the speech bubbles here, then send each one as its own small picture. */
async function readByBlocks(page: HTMLCanvasElement, s: Settings, api: Api, progress: (m: string) => void, id: string): Promise<OcrLine[]> {
  const img = page.getContext("2d")!.getImageData(0, 0, page.width, page.height);
  const blocks = findTextBlocks(img as RGBA).slice(0, MAX_BLOCKS);
  const out: OcrLine[] = [];
  for (let i = 0; i < blocks.length; i++) {
    progress(`Reading bubble ${i + 1}/${blocks.length}…`);
    const line = await readOne(page, blocks[i]!, s, api, id);
    if (line) out.push(line);
  }
  return out;
}

/** Sends one rectangle of the page as a picture and returns what was read as a single line. */
async function readOne(page: HTMLCanvasElement, box: Box, s: Settings, api: Api, id: string): Promise<OcrLine | null> {
  const m = Math.max(10, Math.round(Math.min(box.w, box.h) * 0.15));
  const x = Math.max(0, Math.floor(box.x - m)), y = Math.max(0, Math.floor(box.y - m));
  const w = Math.min(page.width - x, Math.ceil(box.w + 2 * m)), h = Math.min(page.height - y, Math.ceil(box.h + 2 * m));
  const c = mk(w, h);
  c.getContext("2d")!.drawImage(page, x, y, w, h, 0, 0, w, h);
  const { res } = await call(api, s, id, c);
  const text = res.lines.map((l) => l.text).join(res.lines.some((l) => /[぀-ヿ㐀-鿿가-힯]/.test(l.text)) ? "" : " ").trim();
  return text ? { text, box, orient: guessOrientation(box, text) } : null;
}

/** Reads a whole page. */
export function runOcr(page: HTMLCanvasElement, s: Settings, api: Api, progress: (m: string) => void): Promise<OcrLine[]> {
  return withFallback({ kind: "ocr", primary: s.ocrProvider, backup: s.fallbackOcr }, (id) => runOcrWith(page, { ...s, ocrProvider: id }, api, progress));
}

async function runOcrWith(page: HTMLCanvasElement, s: Settings, api: Api, progress: (m: string) => void): Promise<OcrLine[]> {
  const id = s.ocrProvider;
  if (id === "tesseract") return (await import("./offline")).ocrOffline(page, s, progress);
  const reg = providerById(id);
  const demo = isDemoCreds(credsFor(s, id));
  if (id === "ocrspace" && !demo) return ocrWithOcrSpace(page, s, api, progress);
  if (!reg) throw new Error(`Unknown reading service: ${id}`);
  return reg.geometry || demo ? readWithGeometry(page, s, api, progress, id) : readByBlocks(page, s, api, progress, id);
}

/** Reads just one rectangle of a page again (the "Read again" button on a text box). */
export async function runOcrOnBox(page: HTMLCanvasElement, box: Box, s: Settings, api: Api, progress: (m: string) => void): Promise<OcrLine[]> {
  const m = Math.max(12, Math.round(Math.min(box.w, box.h) * 0.2));
  const x = Math.max(0, Math.floor(box.x - m)), y = Math.max(0, Math.floor(box.y - m));
  const w = Math.min(page.width - x, Math.ceil(box.w + 2 * m)), h = Math.min(page.height - y, Math.ceil(box.h + 2 * m));
  const pad = 16;
  const c = mk(w + 2 * pad, h + 2 * pad);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(page, x, y, w, h, pad, pad, w, h);
  const id = s.ocrProvider;
  const reg = providerById(id);
  let lines: OcrLine[];
  if (id !== "tesseract" && reg && !reg.geometry && !isDemoCreds(credsFor(s, id))) {
    progress("Reading…");
    const one = await readOne(c, { x: pad, y: pad, w, h }, s, api, id);
    lines = one ? [one] : [];
  } else lines = await runOcr(c, s, api, progress);
  return lines.map((l) => ({ ...l, box: { ...l.box, x: l.box.x - pad + x, y: l.box.y - pad + y } }));
}
