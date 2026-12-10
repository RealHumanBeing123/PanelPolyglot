// Loading an image into a page, and drawing a finished page (cleaned pixels plus the translated text boxes).
import { drawItem } from "./render";
import { uid } from "./pipeline";
import type { Page } from "./types";

export async function loadPage(name: string, data: Uint8Array, mime: string): Promise<Page> {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`Could not open ${name}`)); i.src = url; });
  const mk = () => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; return c; };
  const orig = mk(), work = mk();
  orig.getContext("2d")!.drawImage(img, 0, 0);
  work.getContext("2d")!.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  return { id: uid(), name: name.replace(/\.[^.]+$/, ""), w: img.naturalWidth, h: img.naturalHeight, orig, work, items: [], undo: [], analyzed: false };
}

export function renderPageCanvas(p: Page): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = p.w; c.height = p.h;
  const g = c.getContext("2d")!; g.drawImage(p.work, 0, 0);
  for (const it of p.items) drawItem(g, it);
  return c;
}

export const canvasBytes = (c: HTMLCanvasElement, type: string, q = 0.95) =>
  new Promise<Uint8Array>((res, rej) => c.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error("Could not encode the image"))), type, q));
