import type { Api } from "./ocrspace";
import type { Settings } from "./types";

const DEEPL_SRC: Record<string, string> = { jpn: "JA", kor: "KO", chs: "ZH", cht: "ZH", eng: "EN" };
const MM_SRC: Record<string, string> = { jpn: "ja", kor: "ko", chs: "zh-CN", cht: "zh-TW", eng: "en", auto: "ja" };

export interface Translated { text: string; emotion?: string }

export async function translateAll(
  texts: string[],
  s: Settings,
  api: Api,
  progress: (m: string) => void,
  offline?: (texts: string[], progress: (m: string) => void) => Promise<string[]>,
): Promise<Translated[]> {
  if (!texts.length) return [];
  const target = s.targetLang || "EN";
  if (s.translateProvider === "deepl") {
    if (!s.deeplKey) throw new Error("Add your DeepL API key in Settings (the free plan works).");
    progress("Translating with DeepL…");
    const out = await api.translateDeepL({ apiKey: s.deeplKey, texts, source: DEEPL_SRC[s.sourceLang] ?? "", target: target === "EN" ? "EN-US" : target });
    return out.map((text) => ({ text }));
  }
  if (s.translateProvider === "mymemory") {
    const out: Translated[] = [];
    for (let i = 0; i < texts.length; i++) {
      progress(`Translating ${i + 1}/${texts.length}…`);
      const text = await api.translateMyMemory({ text: texts[i]!, source: MM_SRC[s.sourceLang] ?? "ja", target: target.slice(0, 2).toLowerCase(), email: s.myMemoryEmail });
      out.push({ text });
    }
    return out;
  }
  if (s.translateProvider === "ollama") {
    const system = `You translate comic and manga dialogue into natural, idiomatic ${target === "EN" ? "English" : target}. Keep honorifics such as -san, -kun, -chan, -sama. Reply ONLY with JSON: {"translation":"...","emotion":"neutral|angry|excited|happy|calm|sad|scared|love|sarcastic|determined|robotic|serious|dreamy|shy|horror"}`;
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
  if (s.translateProvider === "opusmt") {
    if (!offline) throw new Error("Offline translator is not available.");
    return (await offline(texts, progress)).map((text) => ({ text }));
  }
  throw new Error("Unknown translation provider");
}
