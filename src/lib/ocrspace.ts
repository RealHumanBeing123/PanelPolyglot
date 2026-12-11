// OCR through the OCR.space web API. Long pages are cut into overlapping tiles so each piece stays
// under the free 1 MB limit and the engine sees the text at a good size.
import { dedupeLines, guessOrientation } from "./grouping";
import type { Box, OcrLine, Settings } from "./types";

export interface UpdateStatus { state: "idle" | "checking" | "available" | "none" | "downloading" | "ready" | "error" | "unsupported"; version?: string; percent?: number; message?: string }
export interface Api {
  ocrSpace(args: { apiKey: string; language: string; engine: string; image: string }): Promise<any>;
  translateDeepL(args: { apiKey: string; texts: string[]; source: string; target: string }): Promise<string[]>;
  translateMyMemory(args: { text: string; source: string; target: string; email: string }): Promise<string>;
  ollama(args: { url: string; model: string; system: string; prompt: string }): Promise<string>;
  svcOcr(args: { provider: string; creds: Record<string, string>; image: string; mime: string; lang: string }): Promise<{ lines: { text: string; box?: Box }[]; rel: boolean; demo?: boolean }>;
  svcTranslate(args: { provider: string; creds: Record<string, string>; texts: string[]; source: string; target: string; notes?: string[]; context?: string }): Promise<string[]>;
  svcInpaint(a: { provider: string; creds: Record<string, string>; image: string; mask: string }): Promise<{ demo?: boolean; image?: string; mime?: string }>;
  svcUsage(args: { deeplKey?: string }): Promise<{ used: Record<string, number>; live: { deepl?: { used: number; limit: number } } | null; month: string }>;
  loadStore(name: "glossary" | "memory" | "voices" | "usage"): Promise<any>;
  saveStore(name: "glossary" | "memory" | "voices", data: unknown): Promise<void>;
  getSettings(): Promise<Partial<Settings>>;
  updateCheck(): Promise<UpdateStatus>;
  updateDownload(): Promise<UpdateStatus>;
  updateInstall(): Promise<boolean>;
  updateStatus(): Promise<UpdateStatus>;
  appVersion(): Promise<string>;
  onUpdateStatus(cb: (s: UpdateStatus) => void): () => void;
  watchPick(title: string): Promise<string | null>;
  watchStart(a: { inDir: string; outDir: string; includeExisting: boolean }): Promise<boolean>;
  watchStop(): Promise<boolean>;
  watchSave(a: { name: string; data: Uint8Array }): Promise<string>;
  onWatchFile(cb: (f: { name: string; data: Uint8Array }) => void): () => void;
  onWatchError(cb: (m: string) => void): () => void;
  saveSettings(s: Settings): Promise<void>;
  openProject(): Promise<{ name: string; data: Uint8Array } | null>;
  openImages(): Promise<{ name: string; data: Uint8Array; mime: string }[]>;
  saveFile(args: { name: string; data: Uint8Array; filters: { name: string; extensions: string[] }[] }): Promise<string | null>;
  saveFolder(args: { files: { name: string; data: Uint8Array }[] }): Promise<string | null>;
  resourcesInfo(): Promise<{ tessdata: boolean; models: boolean; base: string }>;
}
declare global { interface Window { api: Api } }

const MAX_BYTES = 950_000;

export async function canvasToJpeg(c: HTMLCanvasElement, maxBytes = MAX_BYTES): Promise<{ dataUrl: string; scale: number }> {
  let scale = 1;
  let cur = c;
  for (let attempt = 0; attempt < 8; attempt++) {
    for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
      const url = cur.toDataURL("image/jpeg", q);
      if ((url.length * 3) / 4 <= maxBytes) return { dataUrl: url, scale };
    }
    scale *= 0.8;
    const n = document.createElement("canvas");
    n.width = Math.max(50, Math.round(c.width * scale));
    n.height = Math.max(50, Math.round(c.height * scale));
    n.getContext("2d")!.drawImage(c, 0, 0, n.width, n.height);
    cur = n;
  }
  return { dataUrl: cur.toDataURL("image/jpeg", 0.4), scale };
}

/** Parses OCR.space's "TextOverlay" into plain lines (exported for testing). */
export function parseOverlay(result: any, dx: number, dy: number, scale: number): OcrLine[] {
  const out: OcrLine[] = [];
  for (const pr of result?.ParsedResults ?? []) {
    for (const ln of pr?.TextOverlay?.Lines ?? []) {
      const words: any[] = ln.Words ?? [];
      if (!words.length) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const w of words) {
        x0 = Math.min(x0, w.Left); y0 = Math.min(y0, w.Top);
        x1 = Math.max(x1, w.Left + w.Width); y1 = Math.max(y1, w.Top + w.Height);
      }
      const box = { x: x0 / scale + dx, y: y0 / scale + dy, w: (x1 - x0) / scale, h: (y1 - y0) / scale };
      const text = String(ln.LineText ?? words.map((w) => w.WordText).join(" "));
      out.push({ text, box, orient: guessOrientation(box, text) });
    }
  }
  return out;
}

/** Cuts a tall page into slightly overlapping horizontal strips. */
export function tilesFor(pageH: number, tileHeight: number): { y: number; h: number }[] {
  const tileH = Math.max(600, tileHeight);
  const overlap = Math.round(tileH * 0.08);
  const tiles: { y: number; h: number }[] = [];
  if (pageH <= tileH * 1.3) tiles.push({ y: 0, h: pageH });
  else for (let y = 0; y < pageH; y += tileH - overlap) { tiles.push({ y, h: Math.min(tileH, pageH - y) }); if (y + tileH >= pageH) break; }
  return tiles;
}

export async function ocrWithOcrSpace(
  page: HTMLCanvasElement,
  s: Settings,
  api: Api,
  progress: (m: string) => void,
): Promise<OcrLine[]> {
  const tiles = tilesFor(page.height, s.tileHeight);

  const all: OcrLine[] = [];
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]!;
    progress(tiles.length > 1 ? `Reading text (part ${i + 1}/${tiles.length})…` : "Reading text…");
    const c = document.createElement("canvas");
    c.width = page.width; c.height = t.h;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(page, 0, t.y, page.width, t.h, 0, 0, page.width, t.h);
    const { dataUrl, scale } = await canvasToJpeg(c);
    const res = await api.ocrSpace({ apiKey: s.ocrSpaceKey || "helloworld", language: s.sourceLang, engine: s.ocrEngine, image: dataUrl });
    if (res?.IsErroredOnProcessing) {
      const msg = Array.isArray(res.ErrorMessage) ? res.ErrorMessage.join(" ") : String(res.ErrorMessage ?? "OCR failed");
      throw new Error(`OCR.space: ${msg}`);
    }
    all.push(...parseOverlay(res, 0, t.y, scale));
  }
  return dedupeLines(all);
}
