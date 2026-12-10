// The glossary (a list of "this word always becomes that word"), the translation memory (earlier
// translations that are reused when the same text shows up again) and the per-box edit history.
import type { Revision, TextItem } from "./types";

export interface GlossaryEntry { from: string; to: string }
export type Memory = Record<string, { src: string; to: string; at: number; uses: number }>;
/** How a character talks ("Zoro" → "rough, short sentences"). Only AI translators (Ollama, Cohere) can use it. */
export interface VoiceEntry { name: string; note: string }
export interface Knowledge { glossary: GlossaryEntry[]; memory: Memory; voices: VoiceEntry[] }
export const EMPTY_KB: Knowledge = { glossary: [], memory: {}, voices: [] };

/** The instruction line for one speech bubble, or "" when there is nothing to say. */
export function voiceNote(speaker: string | undefined, voices: VoiceEntry[]): string {
  const name = (speaker ?? "").trim();
  if (!name) return "";
  const v = voices.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
  return v?.note.trim() ? `The speaker is ${name}. Their voice: ${v.note.trim()}.` : `The speaker is ${name}.`;
}

/** The other lines of the page, in reading order, as a short note for an AI translator. */
export function pageContextNote(lines: string[], limit = 1600): string {
  const clean = lines.map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (clean.length < 2) return "";
  let out = "", i = 0;
  for (const l of clean) { const add = `${++i}. ${l}\n`; if (out.length + add.length > limit) break; out += add; }
  return `For context, these are all the lines on this page in reading order (do not translate them, only use them to get tone, pronouns and names right):\n${out}`;
}

/** Same text, different spacing or width ("ドーン！" vs " ドーン!") must find the same memory entry. */
export const normKey = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

const sorted = (g: GlossaryEntry[]) => g.filter((e) => e.from.trim() && e.to.trim()).sort((a, b) => b.from.length - a.from.length);

/**
 * Puts the glossary into the text BEFORE it goes to a translation service: every listed source term is
 * swapped for its wanted translation, so the service sees "Luffy" instead of "ルフィ" and keeps it.
 * When the whole text is just a glossary term, `exact` is the answer and no service is needed.
 */
export function applyGlossary(text: string, glossary: GlossaryEntry[]): { text: string; exact?: string; hits: number } {
  const g = sorted(glossary);
  const key = normKey(text);
  for (const e of g) if (normKey(e.from) === key) return { text, exact: e.to.trim(), hits: 1 };
  let out = text, hits = 0;
  for (const e of g) {
    const parts = out.split(e.from.trim());
    if (parts.length > 1) { hits += parts.length - 1; out = parts.join(e.to.trim()); }
  }
  return { text: out, hits };
}

/** The glossary lines that matter for these texts, written for an AI translator's instructions. */
export function glossaryHint(texts: string[], glossary: GlossaryEntry[]): string {
  const joined = texts.join("\n");
  const used = sorted(glossary).filter((e) => joined.includes(e.from.trim()));
  return used.length ? `Always translate these terms exactly like this:\n${used.map((e) => `${e.from.trim()} = ${e.to.trim()}`).join("\n")}` : "";
}

export function memoryLookup(mem: Memory, src: string): string | undefined {
  const k = normKey(src);
  return k ? mem[k]?.to : undefined;
}

const MEMORY_LIMIT = 5000;
/** Returns a new memory with these pairs saved (the newest win; the oldest are dropped when it gets big). */
export function memoryRecord(mem: Memory, pairs: { src: string; to: string }[], now = Date.now()): Memory {
  const out = { ...mem };
  for (const { src, to } of pairs) {
    const k = normKey(src), t = to.trim();
    if (!k || !t || src.length > 400) continue;
    out[k] = { src: src.trim(), to: t, at: now, uses: (out[k]?.uses ?? 0) + 1 };
  }
  const keys = Object.keys(out);
  if (keys.length > MEMORY_LIMIT) for (const k of keys.sort((a, b) => out[a]!.at - out[b]!.at).slice(0, keys.length - MEMORY_LIMIT)) delete out[k];
  return out;
}

export function glossaryFromText(text: string): GlossaryEntry[] {
  const out: GlossaryEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.split(/\s*(?:→|->|=>|=|\t)\s*/);
    if (m.length >= 2 && m[0]!.trim() && m[1]!.trim()) out.push({ from: m[0]!.trim(), to: m.slice(1).join(" ").trim() });
  }
  return out;
}
export const glossaryToText = (g: GlossaryEntry[]) => g.map((e) => `${e.from} → ${e.to}`).join("\n");

// ---- history ----
const HISTORY_LIMIT = 30;
export function addRevision(history: Revision[] | undefined, text: string, via: Revision["via"], at = Date.now()): Revision[] {
  const h = history ?? [];
  if (h.length && h[h.length - 1]!.text === text) return h;
  return [...h, { text, at, via }].slice(-HISTORY_LIMIT);
}
export function withRevision(it: TextItem, text: string, via: Revision["via"]): TextItem {
  return { ...it, text, history: addRevision(it.history, text, via) };
}
