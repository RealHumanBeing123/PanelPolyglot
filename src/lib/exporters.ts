// Packing finished pages into a comic archive (CBZ) or a PDF.
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";

export interface OutPage { name: string; data: Uint8Array; mime: string; w: number; h: number }

/** 001.png, 002.png… so readers keep the order. */
export const pageFileName = (i: number, total: number, ext: string) => `${String(i + 1).padStart(Math.max(3, String(total).length), "0")}.${ext}`;

export async function buildCbz(pages: OutPage[]): Promise<Uint8Array> {
  const zip = new JSZip();
  pages.forEach((p, i) => zip.file(pageFileName(i, pages.length, p.name.split(".").pop() || "png"), p.data, { compression: "STORE" }));
  return new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
}

/** One PDF page per image, each page exactly the size of its image. PNG and JPEG go in as they are. */
export async function buildPdf(pages: OutPage[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const p of pages) {
    const img = p.mime === "image/jpeg" ? await pdf.embedJpg(p.data) : await pdf.embedPng(p.data);
    pdf.addPage([p.w, p.h]).drawImage(img, { x: 0, y: 0, width: p.w, height: p.h });
  }
  return await pdf.save();
}
