// Retry once when a service hiccups, and carry on with a backup service when one fails or runs out of free allowance.
import { providerById } from "./providers";

export type Failure = "quota" | "transient" | "other";

/** Reads the error text a service gave back and decides what kind of problem it is. */
export function classify(e: unknown): Failure {
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  if (/quota|limit|exceed|insufficient|credit|payment|billing|\b(402|403|456)\b|too many requests|\b429\b|used up/.test(m)) return /\b429\b|too many requests|rate/.test(m) && !/quota|monthly|exceed/.test(m) ? "transient" : "quota";
  if (/timeout|timed out|network|fetch failed|econn|enotfound|socket|\b5\d\d\b|unavailable|overloaded/.test(m)) return "transient";
  return "other";
}

/** Services that ran out in this session; the backup is used straight away instead of failing again on every page. */
export const exhausted = new Set<string>();
const listeners = new Set<(m: string) => void>();
export const onFallback = (cb: (m: string) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const emit = (m: string) => listeners.forEach((l) => l(m));
/** Lets other parts of the app show the same short notice. */
export const notify = emit;

const LOCAL: Record<string, string> = { tesseract: "the offline reader", mymemory: "MyMemory", ollama: "the local AI", opusmt: "the offline translator" };
export const serviceName = (id: string) => providerById(id)?.label ?? LOCAL[id] ?? id;

export interface FallbackOpts { kind: "ocr" | "translate"; primary: string; backup: string; sleep?: (ms: number) => Promise<void> }

export async function withFallback<T>(o: FallbackOpts, run: (id: string) => Promise<T>): Promise<T> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const ids = o.backup && o.backup !== o.primary ? [o.primary, o.backup] : [o.primary];
  const key = (id: string) => `${o.kind}:${id}`;
  let i = ids.length > 1 && exhausted.has(key(o.primary)) ? 1 : 0;
  for (;; i++) {
    const id = ids[i]!;
    try { return await run(id); } catch (first) {
      let err = first, c = classify(first);
      if (c === "transient") { await sleep(1500); try { return await run(id); } catch (second) { err = second; c = classify(second); } }
      if (c === "quota") exhausted.add(key(id));
      if (i < ids.length - 1) {
        const why = c === "quota" ? "ran out of its free allowance (or refused the request)" : "did not answer";
        emit(`${serviceName(id)} ${why}. Continuing with ${serviceName(ids[i + 1]!)}.`);
        continue;
      }
      throw err;
    }
  }
}
