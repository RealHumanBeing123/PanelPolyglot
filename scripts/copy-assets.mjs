// Copies the OCR worker / WebAssembly files from node_modules into public/ so the app can load them offline.
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

const nm = "node_modules";
const out = "public";
const copy = (from, to) => { if (existsSync(from)) { mkdirSync(join(out, to), { recursive: true }); cpSync(from, join(out, to), { recursive: true }); } };

mkdirSync(join(out, "tess"), { recursive: true });
mkdirSync(join(out, "ort"), { recursive: true });
if (existsSync(join(nm, "tesseract.js/dist/worker.min.js"))) cpSync(join(nm, "tesseract.js/dist/worker.min.js"), join(out, "tess/worker.min.js"));
const core = join(nm, "tesseract.js-core");
if (existsSync(core)) for (const f of readdirSync(core)) if (/^tesseract-core.*\.(js|wasm)$/.test(f)) cpSync(join(core, f), join(out, "tess", f));
const ort = join(nm, "onnxruntime-web/dist");
if (existsSync(ort)) for (const f of readdirSync(ort)) if (/^ort-wasm-simd-threaded\.(wasm|mjs)$/.test(f)) cpSync(join(ort, f), join(out, "ort", f));
// in dev mode the app is served by Vite, so the models must be reachable from public/ too
if (process.argv.includes("--dev")) { copy("resources/tessdata", "tessdata"); copy("resources/models", "models"); }
console.log("offline runtime files copied to public/");
