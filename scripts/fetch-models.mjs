// Downloads the offline OCR language data and offline translation models into ./resources
// Usage:  npm run fetch-models            (Japanese, Korean, Chinese, English)
//         npm run fetch-models -- jpn     (only some languages)
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const want = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const GROUPS = {
  jpn: { tess: ["jpn", "jpn_vert"], model: "opus-mt-ja-en" },
  kor: { tess: ["kor", "kor_vert"], model: "opus-mt-ko-en" },
  chs: { tess: ["chi_sim", "chi_sim_vert"], model: "opus-mt-zh-en" },
  cht: { tess: ["chi_tra", "chi_tra_vert"], model: null },
  eng: { tess: ["eng"], model: null },
};
const langs = want.length ? want : Object.keys(GROUPS);

async function download(url, dest) {
  if (existsSync(dest)) { console.log("  have", dest); return; }
  mkdirSync(dirname(dest), { recursive: true });
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
  console.log("  got ", dest);
}

for (const l of langs) {
  const g = GROUPS[l];
  if (!g) { console.log("unknown language", l); continue; }
  console.log(`== ${l}`);
  for (const t of g.tess) {
    try { await download(`https://github.com/tesseract-ocr/tessdata_fast/raw/main/${t}.traineddata`, join("resources/tessdata", `${t}.traineddata`)); }
    catch (e) { console.log("  FAILED OCR data:", e.message); }
  }
  if (g.model) {
    try {
      const info = await (await fetch(`https://huggingface.co/api/models/Xenova/${g.model}`)).json();
      const files = (info.siblings || []).map((s) => s.rfilename).filter((f) =>
        /^(config|generation_config|tokenizer|tokenizer_config|special_tokens_map)\.json$/.test(f) ||
        /^onnx\/(encoder_model_quantized|decoder_model_merged_quantized)\.onnx$/.test(f));
      for (const f of files) await download(`https://huggingface.co/Xenova/${g.model}/resolve/main/${f}`, join("resources/models", g.model, f));
    } catch (e) { console.log("  FAILED translation model:", e.message); }
  }
}
console.log("Done. Offline mode will now work (Settings -> OCR: Offline, Translator: Offline).");
