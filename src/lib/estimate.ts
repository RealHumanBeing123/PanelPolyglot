// "Before you start": roughly how much of a service's free allowance a batch will use.
import { credsFor, isDemoCreds, LOCAL_OCR, LOCAL_TRANSLATE, meterOf, providerById, type Unit } from "./providers";
import type { Page, Settings } from "./types";

export interface UsageNow { used: Record<string, number>; live: { deepl?: { used: number; limit: number } } | null }
export interface Need {
  what: "reading" | "translating";
  service: string;
  unit: Unit;
  need: number;          // how much this batch is expected to use
  limit: number | null;  // the free allowance (null = no fixed number)
  left: number | null;   // what is left of it before the batch
  over: boolean;         // the batch is expected to go past what is left
  free: boolean;         // runs on this computer, nothing is used up
  unknown: number;       // pages that were never read, so their size cannot be guessed
}

function meterFor(id: string, unit: Unit, s: Settings, usage: UsageNow | null) {
  const p = providerById(id);
  if (!p) return { limit: null as number | null, left: null as number | null };
  const demo = isDemoCreds(credsFor(s, id));
  const live = !demo && id === "deepl" ? usage?.live?.deepl : undefined;
  const used = live ? live.used : usage?.used[demo ? `${id}#demo` : id] ?? 0;
  const m = meterOf(p, used, live ? live.limit : undefined);
  return { limit: m.limit, left: m.left };
}

/** `mode`: "translate" only re-translates what is already read; "read" scans each page again, then translates. */
export function estimateBatch(pages: Page[], mode: "translate" | "read", s: Settings, usage: UsageNow | null): Need[] {
  const out: Need[] = [];
  const unread = pages.filter((p) => !p.analyzed && !p.items.length).length;
  const texts = pages.flatMap((p) => p.items.map((i) => i.original)).filter((t) => t.trim());

  if (mode === "read" || unread) {
    const id = s.ocrProvider, p = providerById(id);
    const local = LOCAL_OCR.includes(id) || !p;
    const n = mode === "read" ? pages.length : unread;
    const mt = local ? { limit: null, left: null } : meterFor(id, p!.free.unit, s, usage);
    out.push({ what: "reading", service: p?.label ?? "Offline reader (Tesseract)", unit: p?.free.unit ?? "pages", need: n, free: local, unknown: 0, ...mt, over: mt.left !== null && n > mt.left });
  }

  const tid = s.translateProvider, tp = providerById(tid);
  const tlocal = LOCAL_TRANSLATE.includes(tid) || !tp;
  const unit: Unit = tp?.free.unit ?? "characters";
  const need = unit === "calls" ? texts.length : texts.reduce((a, t) => a + t.length, 0);
  const mt = tlocal ? { limit: null, left: null } : meterFor(tid, unit, s, usage);
  out.push({ what: "translating", service: tp?.label ?? (tid === "ollama" ? "Local AI (Ollama)" : tid === "opusmt" ? "Offline model" : "MyMemory"), unit, need, free: tlocal && tid !== "mymemory", unknown: unread, ...mt, over: mt.left !== null && need > mt.left });
  return out;
}

const nf = (n: number) => n.toLocaleString("en-US");
const word = (u: Unit, n: number) => (u === "pages" ? (n === 1 ? "page" : "pages") : u === "characters" ? (n === 1 ? "character" : "characters") : n === 1 ? "call" : "calls");

/** One plain sentence, e.g. "Translating with DeepL will use about 12,000 of your 488,000 characters left." */
export function describeNeed(n: Need): string {
  const verb = n.what === "reading" ? "Reading" : "Translating";
  if (n.free) return `${verb} runs on this computer, so it uses none of your free allowance.`;
  const amount = `about ${nf(n.need)} ${word(n.unit, n.need)}`;
  const extra = n.unknown > 0 && n.what === "translating" ? ` (more once ${n.unknown === 1 ? "a page that has not" : `${n.unknown} pages that have not`} been read are done)` : "";
  if (n.left === null) return `${verb} with ${n.service} will use ${amount}${extra}. This service has no fixed free number.`;
  const base = `${verb} with ${n.service} will use ${amount}${extra} of your ${nf(n.left)} ${word(n.unit, n.left)} left this month.`;
  return n.over ? `${base} That is more than is left, so some pages may fail.` : base;
}
