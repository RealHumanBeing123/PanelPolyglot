// Turns what the person opened (an image, a PDF, a CBZ/ZIP or a CBR/RAR comic archive) into a list of page images.
import JSZip from "jszip";

export interface RawFile { name: string; data: Uint8Array; mime: string }

const IMG = /\.(png|jpe?g|webp|bmp|gif)$/i;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", bmp: "image/bmp", gif: "image/gif" };
const mimeOf = (n: string) => MIME[n.split(".").pop()!.toLowerCase()] ?? "image/png";
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const ext = (n: string) => (n.match(/\.([^.]+)$/)?.[1] ?? "").toLowerCase();
/** "page2" comes before "page10". */
export const naturalSort = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

export const isArchiveName = (n: string) => ["pdf", "cbz", "zip", "cbr", "rar"].includes(ext(n));

/** Picks the image files out of a list of {path, data}, in reading order, named after the archive. */
export function pagesFromEntries(archive: string, entries: { path: string; data: Uint8Array }[]): RawFile[] {
  const imgs = entries.filter((e) => IMG.test(e.path) && !/(^|\/)(__MACOSX|\.)/.test(e.path)).sort((a, b) => naturalSort(a.path, b.path));
  const pad = String(imgs.length).length;
  return imgs.map((e, i) => ({ name: `${baseName(archive)}-${String(i + 1).padStart(pad, "0")}.${ext(e.path)}`, data: e.data, mime: mimeOf(e.path) }));
}

async function fromZip(name: string, data: Uint8Array): Promise<RawFile[]> {
  const zip = await JSZip.loadAsync(data);
  const out: { path: string; data: Uint8Array }[] = [];
  for (const [path, f] of Object.entries(zip.files)) if (!f.dir && IMG.test(path)) out.push({ path, data: await f.async("uint8array") });
  return pagesFromEntries(name, out);
}

async function fromRar(name: string, data: Uint8Array): Promise<RawFile[]> {
  const [{ createExtractorFromData }, wasm] = await Promise.all([import("node-unrar-js"), import("node-unrar-js/esm/js/unrar.wasm?url")]);
  const wasmBinary = await (await fetch(wasm.default)).arrayBuffer();
  const ex = await createExtractorFromData({ data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, wasmBinary });
  const out: { path: string; data: Uint8Array }[] = [];
  for (const f of ex.extract().files) if (!f.fileHeader.flags.directory && IMG.test(f.fileHeader.name) && f.extraction) out.push({ path: f.fileHeader.name, data: f.extraction });
  return pagesFromEntries(name, out);
}

async function fromPdf(name: string, data: Uint8Array, progress?: (m: string) => void): Promise<RawFile[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  const doc = await pdfjs.getDocument({ data: data.slice() }).promise;
  const out: RawFile[] = [];
  const pad = String(doc.numPages).length;
  for (let n = 1; n <= doc.numPages; n++) {
    progress?.(`Reading ${name}: page ${n} of ${doc.numPages}…`);
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(4, Math.max(1, 2400 / Math.max(v1.width, v1.height)));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
    const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not turn a PDF page into an image."))), "image/png"));
    out.push({ name: `${baseName(name)}-${String(n).padStart(pad, "0")}.png`, data: new Uint8Array(await blob.arrayBuffer()), mime: "image/png" });
    page.cleanup();
  }
  await doc.destroy();
  return out;
}

/** Expands any opened file into page images. Plain images come back unchanged. */
export async function expandFile(f: RawFile, progress?: (m: string) => void): Promise<RawFile[]> {
  const e = ext(f.name);
  let pages: RawFile[];
  try {
    if (e === "pdf") pages = await fromPdf(f.name, f.data, progress);
    else if (e === "cbz" || e === "zip") pages = await fromZip(f.name, f.data);
    else if (e === "cbr" || e === "rar") {
      // Many ".cbr" files are really ZIP files with the wrong name, so try that first.
      const isZip = f.data[0] === 0x50 && f.data[1] === 0x4b;
      pages = isZip ? await fromZip(f.name, f.data) : await fromRar(f.name, f.data);
    } else return [f];
  } catch (err) {
    throw new Error(`Could not open ${f.name}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!pages.length) throw new Error(`${f.name} has no page images in it.`);
  return pages;
}
