import { withFallback } from "./fallback";
import { applyGlossary, glossaryHint, memoryLookup, normKey, pageContextNote, type Knowledge } from "./knowledge";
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
  /** every original line on the page, in order, for AI translators */
  context?: string[];
  /** extra instruction per text (who is speaking, how they talk); same length as `texts` */
  notes?: string[];
}
type Offline = (texts: string[], progress: (m: string) => void) => Promise<string[]>;

/** Glossary and memory first; only what is left goes to the chosen translator. */
export async function translateAll(texts: string[], s: Settings, api: Api, progress: (m: string) => void, offline?: Offline, opts: TranslateOpts = {}): Promise<Translated[]> {
  if (!texts.length) return [];
  const kb = opts.kb;
  const out: (Translated | null)[] = texts.map(() => null);
  const todo: { index: number; text: string; note: string }[] = [];
  texts.forEach((t, index) => {
    if (!t.trim()) { out[index] = { text: "" }; return; }
    const g = kb ? applyGlossary(t, kb.glossary) : { text: t, hits: 0 };
    if (g.exact) { out[index] = { text: g.exact, via: "glossary" }; return; }
    const mem = kb && s.useMemory && !opts.skipMemory ? memoryLookup(kb.memory, t) : undefined;
    if (mem) { out[index] = { text: mem, via: "memory" }; return; }
    todo.push({ index, text: g.text, note: opts.notes?.[index] ?? "" });
  });

  // identical texts (a repeated sound effect) are sent once
  const unique: string[] = [], uniqueNotes: string[] = [], at = new Map<string, number>();
  for (const t of todo) { const k = `${normKey(t.text)}|${t.note}`; if (!at.has(k)) { at.set(k, unique.length); unique.push(t.text); uniqueNotes.push(t.note); } }
  if (unique.length) {
    const hint = kb ? glossaryHint(texts, kb.glossary) : "";
    const context = s.contextAware && opts.context ? pageContextNote(opts.context) : "";
    const done = await translateRaw(unique, s, api, progress, offline, hint, context, uniqueNotes);
    for (const t of todo) out[t.index] = { ...done[at.get(`${normKey(t.text)}|${t.note}`)!]!, via: "service" };
  }
  return out.map((o) => o ?? { text: "" });
}

function translateRaw(texts: string[], s: Settings, api: Api, progress: (m: string) => void, offline: Offline | undefined, glossaryNote: string, contextNote = "", notes: string[] = []): Promise<Translated[]> {
  return withFallback({ kind: "translate", primary: s.translateProvider, backup: s.fallbackTranslate }, (id) => translateWith(texts, { ...s, translateProvider: id }, api, progress, offline, glossaryNote, contextNote, notes));
}

async function translateWith(texts: string[], s: Settings, api: Api, progress: (m: string) => void, offline: Offline | undefined, glossaryNote: string, contextNote = "", notes: string[] = []): Promise<Translated[]> {
  const target = s.targetLang || "EN";
  const p = s.translateProvider;

  // A simulated "demo-…" key never touches the internet, so it takes the shared service route.
  const reg = providerById(p);
  if (reg?.kind === "translate" && (isDemoCreds(credsFor(s, p)) || (p !== "deepl"))) {
    const c = credsFor(s, p);
    progress(`Translating with ${reg.label}…`);
    const llm = p === "cohere_translate";
    const res = await api.svcTranslate({ provider: p, creds: c, texts, source: SRC_CODE[s.sourceLang] ?? "auto", target: targetCode(s), ...(llm ? { notes: texts.map((_, i) => [glossaryNote, notes[i]].filter(Boolean).join(" ")), context: contextNote } : {}) });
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
    const base = `You translate comic and manga dialogue into natural, idiomatic ${target === "EN" ? "English" : target}. Keep honorifics such as -san, -kun, -chan, -sama. ${glossaryNote} ${contextNote}`;
    const out: Translated[] = [];
    for (let i = 0; i < texts.length; i++) {
      progress(`Translating ${i + 1}/${texts.length} (local AI)…`);
      const system = `${base} ${notes[i] ?? ""} Reply ONLY with JSON: {"translation":"...","emotion":"neutral|angry|excited|happy|calm|sad|scared|love|sarcastic|determined|robotic|serious|dreamy|shy|horror"}`;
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
