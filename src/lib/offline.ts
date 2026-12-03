// Offline reading + translating: Tesseract (with its vertical-text models) and a small local translation model.
import { createWorker, PSM, type Worker } from "tesseract.js";
import type { RGBA } from "./cleaner";
import { columnRanges, findTextBlocks } from "./segment";
import type { OcrLine, Settings } from "./types";

const LANGS: Record<string, { h: string; v: string | null }> = {
  jpn: { h: "jpn", v: "jpn_vert" },
  kor: { h: "kor", v: "kor_vert" },
  chs: { h: "chi_sim", v: "chi_sim_vert" },
  cht: { h: "chi_tra", v: "chi_tra_vert" },
  eng: { h: "eng", v: null },
  auto: { h: "jpn", v: "jpn_vert" },
};

const base = () => new URL("./", window.location.href).href; // folder of index.html
const workers = new Map<string, Worker>();

async function getWorker(lang: string, psm: PSM): Promise<Worker> {
  const key = `${lang}:${psm}`;
  let w = workers.get(key);
  if (!w) {
    w = await createWorker(lang, 1, {
      workerPath: `${base()}tess/worker.min.js`,
      corePath: `${base()}tess`,
      langPath: `${base()}tessdata`,
      gzip: false,
    });
    await w.setParameters({ tessedit_pageseg_mode: psm, preserve_interword_spaces: "1" });
    workers.set(key, w);
  }
  return w;
}

function cropForOcr(page: HTMLCanvasElement, b: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const pad = Math.round(Math.min(b.w, b.h) * 0.15) + 6;
  const x = Math.max(0, Math.floor(b.x - pad)), y = Math.max(0, Math.floor(b.y - pad));
  const w = Math.min(page.width - x, Math.ceil(b.w + 2 * pad)), h = Math.min(page.height - y, Math.ceil(b.h + 2 * pad));
  // upscale small crops: Tesseract likes characters around 30-40 px tall
  const k = Math.max(1, Math.min(3, 900 / Math.max(w, h)));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(page, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}

export async function ocrOffline(page: HTMLCanvasElement, s: Settings, progress: (m: string) => void): Promise<OcrLine[]> {
  const langs = LANGS[s.sourceLang] ?? LANGS["jpn"]!;
  const g = page.getContext("2d")!;
  const pix = g.getImageData(0, 0, page.width, page.height);
  const img: RGBA = { data: pix.data, width: page.width, height: page.height };
  progress("Finding text blocks…");
  const blocks = findTextBlocks(img);
  const out: OcrLine[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    progress(`Reading block ${i + 1}/${blocks.length}…`);
    const crop = cropForOcr(page, b);
    const tall = b.h > b.w * 1.25;
    const attempts: { lang: string; psm: PSM; orient: "h" | "v" }[] = [];
    if (langs.v && tall) attempts.push({ lang: langs.v, psm: PSM.SINGLE_BLOCK_VERT_TEXT, orient: "v" }, { lang: langs.h, psm: PSM.SINGLE_BLOCK, orient: "h" });
    else attempts.push({ lang: langs.h, psm: PSM.SINGLE_BLOCK, orient: "h" }, ...(langs.v ? [{ lang: langs.v, psm: PSM.SINGLE_BLOCK_VERT_TEXT, orient: "v" as const }] : []));
    let best: { text: string; conf: number; orient: "h" | "v" } | null = null;
    for (const a of attempts) {
      const w = await getWorker(a.lang, a.psm);
      const cjk = s.sourceLang !== "eng";
      const clean = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).join(cjk ? "" : " ").replace(cjk ? /\s+/g : /\s{2,}/g, cjk ? "" : " ");
      let text = "", conf = 0;
      if (a.orient === "v") {
        // read each column on its own: far more reliable than letting Tesseract find the columns
        const px = crop.getContext("2d")!.getImageData(0, 0, crop.width, crop.height);
        const gray = new Uint8Array(crop.width * crop.height);
        for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * px.data[i * 4]! + 0.587 * px.data[i * 4 + 1]! + 0.114 * px.data[i * 4 + 2]!;
        const cols = columnRanges(gray, crop.width, crop.height);
        const parts: string[] = [];
        let sum = 0;
        for (const [x0, x1] of cols) {
          const m = Math.round((x1 - x0) * 0.35) + 8;
          const cx = Math.max(0, x0 - m), cw = Math.min(crop.width - cx, x1 - x0 + 2 * m);
          const col = document.createElement("canvas");
          col.width = cw; col.height = crop.height;
          const g = col.getContext("2d")!;
          g.fillStyle = "#fff"; g.fillRect(0, 0, cw, crop.height);
          g.drawImage(crop, cx, 0, cw, crop.height, 0, 0, cw, crop.height);
          const { data } = await w.recognize(col);
          parts.push(clean(data.text)); sum += data.confidence;
        }
        text = parts.join(""); conf = cols.length ? sum / cols.length : 0;
      } else {
        const { data } = await w.recognize(crop);
        text = clean(data.text); conf = data.confidence;
      }
      if (!text) continue;
      if (!best || conf > best.conf) best = { text, conf, orient: a.orient };
      if (conf >= 75) break; // good enough, skip the second try
    }
    if (best && best.conf > 25) out.push({ text: best.text, box: b, orient: best.orient });
  }
  return out;
}

// ---- offline translation (Opus-MT through transformers.js) ----
let translator: any = null;
let translatorKey = "";

const MODEL: Record<string, string> = { jpn: "opus-mt-ja-en", kor: "opus-mt-ko-en", chs: "opus-mt-zh-en", cht: "opus-mt-zh-en", eng: "opus-mt-ja-en", auto: "opus-mt-ja-en" };

export async function translateOffline(texts: string[], s: Settings, progress: (m: string) => void): Promise<string[]> {
  const name = MODEL[s.sourceLang] ?? "opus-mt-ja-en";
  if (!translator || translatorKey !== name) {
    progress("Loading offline translator…");
    const { pipeline, env } = await import("@huggingface/transformers");
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = `${base()}models/`;
    (env.backends.onnx as any).wasm.wasmPaths = `${base()}ort/`;
    (env.backends.onnx as any).wasm.numThreads = 1;
    translator = await pipeline("translation", name, { dtype: "q8" } as any);
    translatorKey = name;
  }
  const out: string[] = [];
  for (let i = 0; i < texts.length; i++) {
    progress(`Translating ${i + 1}/${texts.length} (offline)…`);
    const r = await translator(texts[i]!, { max_new_tokens: 200 });
    out.push(String(Array.isArray(r) ? r[0]?.translation_text ?? "" : r?.translation_text ?? ""));
  }
  return out;
}
