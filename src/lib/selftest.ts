// "Test my setup": one tiny request per service, so a wrong key shows up now and not in the middle of a batch.
import { runOcr } from "./ocr";
import type { Api } from "./ocrspace";
import { providerById, isDemoCreds, credsFor, LOCAL_OCR } from "./providers";
import { translateAll } from "./translate";
import type { Settings } from "./types";

export interface TestResult { id: string; kind: "reading" | "translating" | "cleaning"; label: string; ok: boolean; detail: string }

const nameOf = (id: string) => providerById(id)?.label ?? ({ tesseract: "Offline reader (Tesseract)", mymemory: "MyMemory", ollama: "Local AI (Ollama)", opusmt: "Offline translator" } as Record<string, string>)[id] ?? id;

function testPicture(): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = 320; c.height = 110;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#000"; g.font = "bold 56px Arial, sans-serif"; g.textBaseline = "middle"; g.fillText("HELLO", 28, 56);
  return c;
}

const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 220);

export async function testReading(id: string, s: Settings, api: Api): Promise<TestResult> {
  const base = { id, kind: "reading" as const, label: nameOf(id) };
  if (LOCAL_OCR.includes(id)) return { ...base, ok: true, detail: "Runs on this computer, nothing to check." };
  try {
    const lines = await runOcr(testPicture(), { ...s, ocrProvider: id, fallbackOcr: "", sourceLang: "eng" }, api, () => {});
    const demo = isDemoCreds(credsFor(s, id));
    const txt = lines.map((l) => l.text).join(" ").trim();
    return { ...base, ok: true, detail: demo ? "Demo key: simulated reply." : txt ? `Key works. It read “${txt.slice(0, 40)}” from a test picture.` : "Key accepted. It found no text in the tiny test picture, which is fine." };
  } catch (e) { return { ...base, ok: false, detail: short(e) }; }
}

export async function testTranslating(id: string, s: Settings, api: Api): Promise<TestResult> {
  const base = { id, kind: "translating" as const, label: nameOf(id) };
  if (id === "opusmt") return { ...base, ok: true, detail: "Runs on this computer, nothing to check." };
  try {
    const t = { ...s, translateProvider: id, fallbackTranslate: "" };
    const [r] = await translateAll(["こんにちは"], t, api, () => {}, undefined, { skipMemory: true });
    const text = (r?.text ?? "").trim();
    if (!text) return { ...base, ok: false, detail: "The service answered with an empty translation." };
    return { ...base, ok: true, detail: isDemoCreds(credsFor(s, id)) ? "Demo key: simulated reply." : `Key works. こんにちは became “${text.slice(0, 40)}”.` };
  } catch (e) { return { ...base, ok: false, detail: short(e) }; }
}

/** Tests the services currently picked in Settings (reader, translator, their backups). */
export async function testSetup(s: Settings, api: Api, onResult: (r: TestResult) => void): Promise<TestResult[]> {
  const out: TestResult[] = [];
  const push = (r: TestResult) => { out.push(r); onResult(r); };
  for (const id of new Set([s.ocrProvider, s.fallbackOcr].filter(Boolean))) push(await testReading(id, s, api));
  for (const id of new Set([s.translateProvider, s.fallbackTranslate].filter(Boolean))) push(await testTranslating(id, s, api));
  return out;
}
