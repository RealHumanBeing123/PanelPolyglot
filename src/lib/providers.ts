// The list of online OCR and translation services: what to ask the user for, what each one's free tier is,
// and whether it can say WHERE the text is on the page. The Settings screen, the pipeline and the usage
// meters all read from this one table.
import type { Settings } from "./types";

export interface Field { id: string; label: string; secret?: boolean; optional?: boolean; multiline?: boolean; placeholder?: string }
export type Unit = "pages" | "characters" | "calls";
export interface FreeTier {
  /** Free allowance per month, or null when the service has no fixed number. */
  amount: number | null;
  unit: Unit;
  /** One plain sentence shown under the meter. */
  text: string;
  /** Note when the allowance is not monthly (e.g. "first 12 months"). */
  period?: "month";
}
export interface Provider {
  id: string;
  kind: "ocr" | "translate";
  label: string;
  fields: Field[];
  free: FreeTier;
  /** OCR only: the service returns where each line is. If not, the app cuts the page into bubbles itself. */
  geometry?: boolean;
  /** Not yet tried against a real account. */
  experimental?: boolean;
  note?: string;
  /** What the "Use demo key" link fills in. Default: every field gets a "demo-…" value (simulated, no internet). */
  demoValues?: Record<string, string>;
}

const key: Field = { id: "apiKey", label: "API key", secret: true };
const aws: Field[] = [
  { id: "accessKeyId", label: "Access key ID", secret: true },
  { id: "secretAccessKey", label: "Secret access key", secret: true },
  { id: "region", label: "Region", placeholder: "us-east-1" },
];

export const OCR_PROVIDERS: Provider[] = [
  { id: "google_vision", kind: "ocr", label: "Google Cloud Vision", fields: [key], geometry: true, free: { amount: 1000, unit: "pages", period: "month", text: "First 1,000 images each month are free." } },
  { id: "ocrspace", kind: "ocr", label: "OCR.space", fields: [{ ...key, optional: true, placeholder: "Leave empty to use the shared test key" }], geometry: true, demoValues: { apiKey: "helloworld" }, free: { amount: 25000, unit: "pages", period: "month", text: "Free key: 25,000 requests per month." }, note: "The demo key is OCR.space's shared test key. It is real, slow and rate-limited." },
  { id: "llamaparse", kind: "ocr", label: "LlamaParse", fields: [key], free: { amount: null, unit: "pages", text: "Free plan with monthly credits (check your LlamaCloud dashboard)." }, experimental: true, note: "Does not say where the text is, so each speech bubble is sent separately." },
  { id: "google_document_ai", kind: "ocr", label: "Google Document AI", geometry: true, fields: [
    { id: "serviceAccountJson", label: "Service account JSON", secret: true, multiline: true, placeholder: "Paste the whole .json file" },
    { id: "projectId", label: "Project ID", optional: true, placeholder: "Taken from the JSON if empty" },
    { id: "location", label: "Location", placeholder: "us or eu" },
    { id: "processorId", label: "OCR processor ID" },
  ], free: { amount: null, unit: "pages", text: "No monthly free tier; new Google Cloud accounts get trial credit." }, experimental: true },
  { id: "azure_document_ai", kind: "ocr", label: "Azure AI Document Intelligence", geometry: true, fields: [
    { id: "endpoint", label: "Endpoint", placeholder: "https://NAME.cognitiveservices.azure.com" }, key,
  ], free: { amount: 500, unit: "pages", period: "month", text: "Free (F0) tier: 500 pages per month." } },
  { id: "amazon_textract", kind: "ocr", label: "Amazon Textract", geometry: true, fields: aws, free: { amount: 1000, unit: "pages", period: "month", text: "1,000 pages per month free for the first 3 months." } },
  { id: "mistral_ocr", kind: "ocr", label: "Mistral OCR", fields: [key], free: { amount: null, unit: "pages", text: "Free \"Experiment\" plan with rate limits; no fixed number." }, experimental: true, note: "Does not say where the text is, so each speech bubble is sent separately." },
  { id: "abbyy_vantage", kind: "ocr", label: "ABBYY Vantage", fields: [
    { id: "baseUrl", label: "Vantage URL", placeholder: "https://vantage-us.abbyy.com" },
    { id: "clientId", label: "Client ID" }, { id: "clientSecret", label: "Client secret", secret: true },
    { id: "username", label: "User name" }, { id: "password", label: "Password", secret: true },
    { id: "skillId", label: "Skill ID" },
  ], free: { amount: null, unit: "pages", text: "Trial by request from ABBYY; no public free tier." }, experimental: true, note: "Needs a skill that outputs plain text. Does not say where the text is, so each bubble is sent separately." },
  { id: "nanonets", kind: "ocr", label: "Nanonets", fields: [key], geometry: true, free: { amount: null, unit: "pages", text: "Free credits on sign-up; no fixed monthly number." }, experimental: true },
];

export const TRANSLATE_PROVIDERS: Provider[] = [
  { id: "deepl", kind: "translate", label: "DeepL", fields: [{ ...key, placeholder: "Free keys end in :fx" }], free: { amount: 500000, unit: "characters", period: "month", text: "DeepL API Free: 500,000 characters per month." }, note: "This meter is read live from DeepL." },
  { id: "google_cloud_translation", kind: "translate", label: "Google Cloud Translation", fields: [key], free: { amount: 500000, unit: "characters", period: "month", text: "First 500,000 characters each month are free." } },
  { id: "azure_translator", kind: "translate", label: "Microsoft Azure Translator", fields: [
    key, { id: "region", label: "Region", optional: true, placeholder: "e.g. westeurope (not needed for global keys)" },
    { id: "endpoint", label: "Endpoint", optional: true, placeholder: "Leave empty for the standard address" },
  ], free: { amount: 2000000, unit: "characters", period: "month", text: "Free (F0) tier: 2 million characters per month." } },
  { id: "amazon_translate", kind: "translate", label: "Amazon Translate", fields: aws, free: { amount: 2000000, unit: "characters", period: "month", text: "2 million characters per month free for the first 12 months." } },
  { id: "modernmt", kind: "translate", label: "Lara / ModernMT", fields: [key], free: { amount: null, unit: "characters", text: "Free trial; check your ModernMT plan." }, experimental: true },
  { id: "lara", kind: "translate", label: "Lara (direct API)", fields: [
    { id: "accessKeyId", label: "Access key ID", secret: true }, { id: "accessKeySecret", label: "Access key secret", secret: true },
  ], free: { amount: null, unit: "characters", text: "Free plan with a monthly allowance; check your Lara plan." } },
  { id: "cohere_translate", kind: "translate", label: "Cohere Command A Translate", fields: [key], free: { amount: 1000, unit: "calls", period: "month", text: "Trial keys: about 1,000 calls per month." }, experimental: true, note: "One call is used per speech bubble." },
  { id: "libretranslate", kind: "translate", label: "LibreTranslate", fields: [
    { id: "url", label: "Server address", placeholder: "http://localhost:5000" }, { id: "apiKey", label: "API key", secret: true, optional: true },
  ], free: { amount: null, unit: "characters", text: "Free when you run your own server; hosted servers need a paid key." } },
];

export const ALL_PROVIDERS = [...OCR_PROVIDERS, ...TRANSLATE_PROVIDERS];
export const providerById = (id: string): Provider | undefined => ALL_PROVIDERS.find((p) => p.id === id);
/** Services that run on this computer or are handled by older code paths (no entry in the table above). */
export const LOCAL_OCR = ["tesseract"];
export const LOCAL_TRANSLATE = ["mymemory", "ollama", "opusmt"];

/** The saved credentials of one service. OCR.space and DeepL keep their old settings names. */
export function credsFor(s: Settings, id: string): Record<string, string> {
  if (id === "ocrspace") return { apiKey: s.ocrSpaceKey || "" };
  if (id === "deepl") return { apiKey: s.deeplKey || "" };
  return s.creds?.[id] ?? {};
}
export function withCreds(s: Settings, id: string, c: Record<string, string>): Settings {
  if (id === "ocrspace") return { ...s, ocrSpaceKey: c.apiKey ?? "" };
  if (id === "deepl") return { ...s, deeplKey: c.apiKey ?? "" };
  return { ...s, creds: { ...(s.creds ?? {}), [id]: c } };
}
export const isDemoCreds = (c: Record<string, string>) => Object.values(c).some((v) => typeof v === "string" && v.startsWith("demo-"));
export function missingFields(p: Provider, c: Record<string, string>): string[] {
  return p.fields.filter((f) => !f.optional && !(c[f.id] ?? "").trim()).map((f) => f.label);
}
export const isConfigured = (p: Provider, c: Record<string, string>) => missingFields(p, c).length === 0 && Object.values(c).some((v) => v.trim());
export function demoCreds(p: Provider): Record<string, string> {
  if (p.demoValues) return { ...p.demoValues };
  return Object.fromEntries(p.fields.filter((f) => !f.optional).map((f) => [f.id, `demo-${f.id}`]));
}

/** Free-tier meter numbers: how much of the allowance is used. */
export function meterOf(p: Provider, used: number, limitOverride?: number | null) {
  const limit = limitOverride ?? p.free.amount;
  return { used, limit, frac: limit ? Math.min(1, used / limit) : 0, left: limit ? Math.max(0, limit - used) : null };
}
export const unitWord = (u: Unit, n = 2) => (u === "pages" ? (n === 1 ? "page" : "pages") : u === "characters" ? (n === 1 ? "character" : "characters") : n === 1 ? "call" : "calls");

const LOCAL_LABEL: Record<string, string> = { tesseract: "Offline reader (Tesseract)", mymemory: "MyMemory (free, no key)", ollama: "Local AI (Ollama)", opusmt: "Offline model (Opus-MT)" };
/** Services that can run right now: the ones built into the app, plus any with keys (or demo keys) filled in. */
export function usableServices(kind: "ocr" | "translate", s: Settings): { id: string; label: string }[] {
  const local = (kind === "ocr" ? LOCAL_OCR : LOCAL_TRANSLATE).map((id) => ({ id, label: LOCAL_LABEL[id] ?? id }));
  const online = (kind === "ocr" ? OCR_PROVIDERS : TRANSLATE_PROVIDERS).filter((p) => isConfigured(p, credsFor(s, p.id)) || (p.id === "ocrspace") || (p.id === "deepl" && !!s.deeplKey)).map((p) => ({ id: p.id, label: p.label }));
  return [...local, ...online];
}
