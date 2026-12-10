import { applyGlossary, glossaryHint, memoryLookup, normKey, type Knowledge } from "./knowledge";
import { credsFor, isDemoCreds, providerById } from "./providers";
import type { Api } from "./ocrspace";
import type { Settings } from "./types";

const DEEPL_SRC: Record<string, string> = { jpn: "JA", kor: "KO", chs: "ZH", cht: "ZH", eng: "EN" };
const MM_SRC: Record<string, string> = { jpn: "ja", kor: "ko", chs: "zh-CN", cht: "zh-TW", eng: "en", auto: "ja" };
/** Language codes sent to the online services (they translate them for each service). */
export const SRC_CODE: Record<string, string> = { jpn: "ja", kor: "ko", chs: "zh-Hans", cht: "zh-Hant", eng: "en", auto: "auto" };
export const targetCode = (s: Settings) => {
  const t = (s.targetLang || "EN").toLowerCase();
  return t.startsWith("zh") ? (t.includes("tw") || t.includes("hant") ? "zh-Hant" : "zh-Hans") : t.split("-")[0]!;
};

export interface Translated { text: string; emotion?: string; via?: "memory" | "glossary" | "service" }
export interface TranslateOpts {
  /** glossary + translation memory; leave out to translate plainly */
  kb?: Knowledge;
  /** ignore the translation memory (used by the "Translate again" buttons) */
  skipMemory?: boolean;
}
type Offline = (texts: string[], progress: (m: string) => void) => Promise<string[]>;

/** Glossary and memory first; only what is left goes to the chosen translator. */
export async function translateAll(texts: string[], s: Settings, api: Api, progress: (m: string) => void, offline?: Offline, opts: TranslateOpts = {}): Promise<Translated[]> {
  if (!texts.length) return [];
  const kb = opts.kb;
  const out: (Translated | null)[] = texts.map(() => null);
  const todo: { index: number; text: string }[] = [];
  texts.forEach((t, index) => {
    if (!t.trim()) { out[index] = { text: "" }; return; }
    const g = kb ? applyGlossary(t, kb.glossary) : { text: t, hits: 0 };
    if (g.exact) { out[index] = { text: g.exact, via: "glossary" }; return; }
    const mem = kb && s.useMemory && !opts.skipMemory ? memoryLookup(kb.memory, t) : undefined;
    if (mem) { out[index] = { text: mem, via: "memory" }; return; }
    todo.push({ index, text: g.text });
  });

  // identical texts (a repeated sound effect) are sent once
  const unique: string[] = [], at = new Map<string, number>();
  for (const t of todo) { const k = normKey(t.text); if (!at.has(k)) { at.set(k, unique.length); unique.push(t.text); } }
  if (unique.length) {
    const hint = kb ? glossaryHint(texts, kb.glossary) : "";
    const done = await translateRaw(unique, s, api, progress, offline, hint);
    for (const t of todo) out[t.index] = { ...done[at.get(normKey(t.text))!]!, via: "service" };
  }
  return out.map((o) => o ?? { text: "" });
}

async function translateRaw(texts: string[], s: Settings, api: Api, progress: (m: string) => void, offline: Offline | undefined, glossaryNote: string): Promise<Translated[]> {
  const target = s.targetLang || "EN";
  const p = s.translateProvider;

  // A simulated "demo-…" key never touches the internet, so it takes the shared service route.
  const reg = providerById(p);
  if (reg?.kind === "translate" && (isDemoCreds(credsFor(s, p)) || (p !== "deepl"))) {
    const c = credsFor(s, p);
    progress(`Translating with ${reg.label}…`);
    const res = await api.svcTranslate({ provider: p, creds: c, texts, source: SRC_CODE[s.sourceLang] ?? "auto", target: targetCode(s) });
    return res.map((text) => ({ text }));
  }
  if (p === "deepl") {
    if (!s.deeplKey) throw new Error("Add your DeepL API key in Settings (the free plan works).");
    progress("Translating with DeepL…");
    const out = await api.translateDeepL({ apiKey: s.deeplKey, texts, source: DEEPL_SRC[s.sourceLang] ?? "", target: target === "EN" ? "EN-US" : target });
    return out.map((text) => ({ text }));
  }
  if (p === "mymemory") {
    const out: Translated[] = [];
    for (let i = 0; i < texts.length; i++) {
      progress(`Translating ${i + 1}/${texts.length}…`);
      out.push({ text: await api.translateMyMemory({ text: texts[i]!, source: MM_SRC[s.sourceLang] ?? "ja", target: target.slice(0, 2).toLowerCase(), email: s.myMemoryEmail }) });
    }
    return out;
  }
  if (p === "ollama") {
    const system = `You translate comic and manga dialogue into natural, idiomatic ${target === "EN" ? "English" : target}. Keep honorifics such as -san, -kun, -chan, -sama. ${glossaryNote} Reply ONLY with JSON: {"translation":"...","emotion":"neutral|angry|excited|happy|calm|sad|scared|love|sarcastic|determined|robotic|serious|dreamy|shy|horror"}`;
    const out: Translated[] = [];
    for (let i = 0; i < texts.length; i++) {
      progress(`Translating ${i + 1}/${texts.length} (local AI)…`);
      const raw = await api.ollama({ url: s.ollamaUrl, model: s.ollamaModel, system, prompt: texts[i]! });
      try {
        const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
        out.push({ text: String(j.translation ?? raw), emotion: typeof j.emotion === "string" ? j.emotion : undefined });
      } catch { out.push({ text: raw.trim() }); }
    }
    return out;
  }
  if (p === "opusmt") {
    if (!offline) throw new Error("Offline translator is not available.");
    return (await offline(texts, progress)).map((text) => ({ text }));
  }
  throw new Error(`Unknown translation service: ${p}`);
}
