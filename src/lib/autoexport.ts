// Translating a whole file (image, PDF or comic archive) without opening it in the editor: used by "Watch a folder".
import { expandFile, type RawFile } from "./archive";
import { buildCbz, buildPdf, type OutPage } from "./exporters";
import { ensureFonts } from "./fonts";
import type { Api } from "./ocrspace";
import type { Knowledge } from "./knowledge";
import { analyzePage } from "./pipeline";
import { canvasBytes, loadPage, renderPageCanvas } from "./pageio";
import type { Settings } from "./types";

const baseOf = (n: string) => n.replace(/\.[^.]+$/, "");
const extOf = (n: string) => (n.match(/\.([^.]+)$/)?.[1] ?? "").toLowerCase();

export interface Processed { name: string; data: Uint8Array; boxes: number; pairs: { src: string; to: string }[] }

/** Reads, translates and re-letters every page of a file. Images give an image, PDFs a PDF, archives a CBZ. */
export async function processFile(f: RawFile, s: Settings, api: Api, kb: Knowledge, progress: (m: string) => void): Promise<Processed> {
  await ensureFonts();
  const raw = await expandFile(f, progress);
  const e = extOf(f.name);
  const asPdf = e === "pdf";
  const out: OutPage[] = [];
  const pairs: Processed["pairs"] = [];
  let boxes = 0;
  for (let i = 0; i < raw.length; i++) {
    const label = raw.length > 1 ? `${f.name} page ${i + 1}/${raw.length}` : f.name;
    const page = await loadPage(raw[i]!.name, raw[i]!.data, raw[i]!.mime);
    page.items = await analyzePage(page, s, api, (m) => progress(`${label}: ${m}`), kb);
    boxes += page.items.length;
    for (const it of page.items) if (it.original) pairs.push({ src: it.original, to: it.text });
    const c = renderPageCanvas(page);
    const type = asPdf ? "image/jpeg" : raw.length === 1 && raw[0]!.mime === "image/jpeg" ? "image/jpeg" : "image/png";
    out.push({ name: `p.${type === "image/jpeg" ? "jpg" : "png"}`, data: await canvasBytes(c, type, 0.93), mime: type, w: page.w, h: page.h });
  }
  const isArchive = raw.length > 1 || ["cbz", "cbr", "zip", "rar"].includes(e);
  if (asPdf) return { name: `${baseOf(f.name)}-translated.pdf`, data: await buildPdf(out), boxes, pairs };
  if (isArchive) return { name: `${baseOf(f.name)}-translated.cbz`, data: await buildCbz(out), boxes, pairs };
  return { name: `${baseOf(f.name)}-translated.${out[0]!.name.split(".").pop()}`, data: out[0]!.data, boxes, pairs };
}
