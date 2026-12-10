// Online OCR and translation services. Every function takes a "ctx" ({ fetch, sleep }) so the unit tests
// can pretend to be the internet. Credentials come from the Settings dialog (one object per service).
//
// An OCR adapter returns { lines: [{ text, box? }], rel }. `box` is {x,y,w,h} in pixels of the image that was
// sent (or 0..1 fractions when rel is true). Services that cannot tell us where the text is return no box;
// the app then cuts the page into speech-bubble pieces itself and sends one piece at a time.
const crypto = require("node:crypto");

const sha256Hex = (d) => crypto.createHash("sha256").update(d).digest("hex");
const hmac = (key, d) => crypto.createHmac("sha256", key).update(d).digest();

// ---------- helpers ----------
const isDemo = (creds) => Object.values(creds || {}).some((v) => typeof v === "string" && v.startsWith("demo-"));
const need = (creds, name, fields) => {
  for (const f of fields) if (!creds?.[f] || !String(creds[f]).trim()) throw new Error(`${name}: fill in "${f}" in Settings.`);
};
async function errText(res) {
  const raw = await res.text().catch(() => "");
  try {
    const j = JSON.parse(raw);
    const m = j?.error?.message ?? j?.message ?? j?.detail ?? j?.error_description ?? j?.Message ?? j?.error;
    if (m) return typeof m === "string" ? m : JSON.stringify(m).slice(0, 200);
  } catch { /* not JSON */ }
  return raw.slice(0, 160);
}
async function ok(res, name) {
  if (res.ok || res.status === 202) return res;
  const msg = await errText(res);
  const hint = res.status === 401 || res.status === 403 ? " Check the key or credentials in Settings." : res.status === 429 ? " You hit the service's rate or quota limit." : "";
  throw new Error(`${name} returned HTTP ${res.status}${msg ? `: ${msg}` : ""}.${hint}`);
}
const b64Bytes = (b64) => Buffer.from(b64, "base64");
const cleanLine = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const splitLines = (t) => String(t ?? "").split(/\r?\n/).map(cleanLine).filter(Boolean);
const polyBox = (pts) => {
  const xs = pts.map((p) => p.x ?? 0), ys = pts.map((p) => p.y ?? 0);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};

// ---------- AWS Signature V4 (used by Textract and Translate) ----------
function signV4({ method = "POST", host, path = "/", query = "", headers = {}, body = "", accessKey, secretKey, sessionToken, region, service, amzDate }) {
  const date = amzDate ?? new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const stamp = date.slice(0, 8);
  const h = { host, "x-amz-date": date };
  for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = String(v).trim();
  if (sessionToken) h["x-amz-security-token"] = sessionToken;
  const names = Object.keys(h).sort();
  const canonical = [method, path, query, names.map((n) => `${n}:${h[n]}\n`).join(""), names.join(";"), sha256Hex(body)].join("\n");
  const scope = `${stamp}/${region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha256Hex(canonical)].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, stamp), region), service), "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(toSign).digest("hex");
  const out = { ...headers, "X-Amz-Date": date, Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` };
  if (sessionToken) out["X-Amz-Security-Token"] = sessionToken;
  return out;
}

// ---------- demo (simulated) services ----------
const DEMO_LINES = [
  { text: "こんにちは！", box: { x: 0.12, y: 0.08, w: 0.30, h: 0.07 } },
  { text: "ありがとう", box: { x: 0.55, y: 0.30, w: 0.10, h: 0.20 } },
  { text: "ドーン！", box: { x: 0.20, y: 0.62, w: 0.28, h: 0.12 } },
];
const DEMO_WORDS = { "こんにちは！": "Hello there!", "ありがとう": "Thank you.", "ドーン！": "BOOM!" };
const demoOcr = () => ({ lines: DEMO_LINES.map((l) => ({ ...l })), rel: true, demo: true });
const demoTranslate = (texts) => texts.map((t) => DEMO_WORDS[t.trim()] ?? `[demo] ${t}`);

// ---------- OCR adapters ----------
async function googleVision(ctx, c, { image, lang }) {
  need(c, "Google Cloud Vision", ["apiKey"]);
  const res = await ok(await ctx.fetch(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(c.apiKey.trim())}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ image: { content: image }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }], imageContext: lang && lang !== "auto" ? { languageHints: [lang] } : undefined }] }),
  }), "Google Cloud Vision");
  const j = await res.json();
  const r0 = j.responses?.[0];
  if (r0?.error) throw new Error(`Google Cloud Vision: ${r0.error.message}`);
  const lines = [];
  for (const pg of r0?.fullTextAnnotation?.pages ?? []) for (const bl of pg.blocks ?? []) for (const para of bl.paragraphs ?? []) {
    let text = "";
    for (const w of para.words ?? []) for (const s of w.symbols ?? []) {
      text += s.text ?? "";
      const br = s.property?.detectedBreak?.type;
      if (br === "SPACE" || br === "EOL_SURE_SPACE" || br === "LINE_BREAK") text += " ";
    }
    text = cleanLine(text);
    if (text) lines.push({ text, box: polyBox(para.boundingBox?.vertices ?? [{ x: 0, y: 0 }]) });
  }
  return { lines, rel: false };
}

async function llamaParse(ctx, c, { image, mime }) {
  need(c, "LlamaParse", ["apiKey"]);
  const auth = { Authorization: `Bearer ${c.apiKey.trim()}` };
  const form = new FormData();
  form.append("file", new Blob([b64Bytes(image)], { type: mime }), mime === "image/png" ? "page.png" : "page.jpg");
  const up = await (await ok(await ctx.fetch("https://api.cloud.llamaindex.ai/api/v1/parsing/upload", { method: "POST", headers: auth, body: form }), "LlamaParse")).json();
  if (!up.id) throw new Error("LlamaParse: the upload did not return a job id.");
  for (let i = 0; i < 40; i++) {
    await ctx.sleep(1500);
    const st = await (await ok(await ctx.fetch(`https://api.cloud.llamaindex.ai/api/v1/parsing/job/${up.id}`, { headers: auth }), "LlamaParse")).json();
    if (st.status === "SUCCESS") {
      const r = await (await ok(await ctx.fetch(`https://api.cloud.llamaindex.ai/api/v1/parsing/job/${up.id}/result/text`, { headers: auth }), "LlamaParse")).json();
      return { lines: splitLines(r.text ?? r.markdown).map((text) => ({ text })), rel: false };
    }
    if (st.status === "ERROR" || st.status === "CANCELED") throw new Error(`LlamaParse: the job failed (${st.error_message ?? st.status}).`);
  }
  throw new Error("LlamaParse: the job did not finish in time.");
}

async function mistralOcr(ctx, c, { image, mime }) {
  need(c, "Mistral OCR", ["apiKey"]);
  const res = await ok(await ctx.fetch("https://api.mistral.ai/v1/ocr", {
    method: "POST", headers: { Authorization: `Bearer ${c.apiKey.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "mistral-ocr-latest", document: { type: "image_url", image_url: `data:${mime};base64,${image}` }, include_image_base64: false }),
  }), "Mistral OCR");
  const j = await res.json();
  const md = (j.pages ?? []).map((p) => p.markdown ?? "").join("\n").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/^#+\s*/gm, "");
  return { lines: splitLines(md).map((text) => ({ text })), rel: false };
}

async function azureRead(ctx, c, { image }) {
  need(c, "Azure AI Document Intelligence", ["endpoint", "apiKey"]);
  const key = { "Ocp-Apim-Subscription-Key": c.apiKey.trim() };
  const base = c.endpoint.trim().replace(/\/+$/, "");
  const sub = await ok(await ctx.fetch(`${base}/formrecognizer/documentModels/prebuilt-read:analyze?api-version=2023-07-31`, {
    method: "POST", headers: { ...key, "Content-Type": "application/json" }, body: JSON.stringify({ base64Source: image }),
  }), "Azure AI Document Intelligence");
  const op = sub.headers.get("operation-location");
  if (!op) throw new Error("Azure AI Document Intelligence: no result address came back.");
  for (let i = 0; i < 40; i++) {
    await ctx.sleep(1200);
    const j = await (await ok(await ctx.fetch(op, { headers: key }), "Azure AI Document Intelligence")).json();
    if (j.status === "succeeded") {
      const lines = [];
      for (const pg of j.analyzeResult?.pages ?? []) for (const ln of pg.lines ?? []) {
        const p = ln.polygon ?? [];
        const pts = []; for (let k = 0; k + 1 < p.length; k += 2) pts.push({ x: p[k], y: p[k + 1] });
        const text = cleanLine(ln.content);
        if (text && pts.length) lines.push({ text, box: polyBox(pts) });
      }
      return { lines, rel: false };
    }
    if (j.status === "failed") throw new Error(`Azure AI Document Intelligence: ${j.error?.message ?? "analysis failed"}.`);
  }
  throw new Error("Azure AI Document Intelligence: the analysis did not finish in time.");
}

async function textract(ctx, c, { image }) {
  need(c, "Amazon Textract", ["accessKeyId", "secretAccessKey", "region"]);
  const region = c.region.trim();
  const host = `textract.${region}.amazonaws.com`;
  const body = JSON.stringify({ Document: { Bytes: image } });
  const headers = signV4({ host, headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "Textract.DetectDocumentText" }, body, accessKey: c.accessKeyId.trim(), secretKey: c.secretAccessKey.trim(), region, service: "textract" });
  const res = await ok(await ctx.fetch(`https://${host}/`, { method: "POST", headers, body }), "Amazon Textract");
  const j = await res.json();
  const lines = (j.Blocks ?? []).filter((b) => b.BlockType === "LINE" && cleanLine(b.Text)).map((b) => {
    const g = b.Geometry?.BoundingBox ?? {};
    return { text: cleanLine(b.Text), box: { x: g.Left ?? 0, y: g.Top ?? 0, w: g.Width ?? 0, h: g.Height ?? 0 } };
  });
  return { lines, rel: true };
}

async function googleAccessToken(ctx, sa) {
  const now = Math.floor(Date.now() / 1000);
  const b64u = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
  const head = b64u({ alg: "RS256", typ: "JWT" });
  const claim = b64u({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/cloud-platform", aud: sa.token_uri || "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const sig = crypto.createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key).toString("base64url");
  const res = await ok(await ctx.fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }).toString(),
  }), "Google sign-in");
  return (await res.json()).access_token;
}

async function documentAi(ctx, c, { image, mime }) {
  need(c, "Google Document AI", ["serviceAccountJson", "location", "processorId"]);
  let sa; try { sa = JSON.parse(c.serviceAccountJson); } catch { throw new Error("Google Document AI: the service account JSON could not be read. Paste the whole file contents."); }
  if (!sa.client_email || !sa.private_key) throw new Error("Google Document AI: the JSON needs client_email and private_key.");
  const project = (c.projectId || sa.project_id || "").trim();
  if (!project) throw new Error('Google Document AI: fill in "projectId".');
  const token = await googleAccessToken(ctx, sa);
  const loc = c.location.trim();
  const res = await ok(await ctx.fetch(`https://${loc}-documentai.googleapis.com/v1/projects/${project}/locations/${loc}/processors/${c.processorId.trim()}:process`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ rawDocument: { content: image, mimeType: mime } }),
  }), "Google Document AI");
  const doc = (await res.json()).document ?? {};
  const full = doc.text ?? "";
  const lines = [];
  for (const pg of doc.pages ?? []) for (const ln of pg.lines ?? []) {
    const segs = ln.layout?.textAnchor?.textSegments ?? [];
    const text = cleanLine(segs.map((s) => full.slice(Number(s.startIndex ?? 0), Number(s.endIndex ?? 0))).join(""));
    const v = ln.layout?.boundingPoly?.normalizedVertices ?? [];
    if (text && v.length) lines.push({ text, box: polyBox(v) });
  }
  return { lines, rel: true };
}

async function abbyyVantage(ctx, c, { image, mime }) {
  need(c, "ABBYY Vantage", ["baseUrl", "clientId", "clientSecret", "username", "password", "skillId"]);
  const base = c.baseUrl.trim().replace(/\/+$/, "");
  const tok = await (await ok(await ctx.fetch(`${base}/auth2/connect/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "password", scope: "openid permissions global.wildcard", client_id: c.clientId.trim(), client_secret: c.clientSecret.trim(), username: c.username.trim(), password: c.password }).toString(),
  }), "ABBYY Vantage")).json();
  const auth = { Authorization: `Bearer ${tok.access_token}` };
  const form = new FormData();
  form.append("Files", new Blob([b64Bytes(image)], { type: mime }), mime === "image/png" ? "page.png" : "page.jpg");
  const launch = await (await ok(await ctx.fetch(`${base}/api/publicapi/v1/transactions/launch?skillId=${encodeURIComponent(c.skillId.trim())}`, { method: "POST", headers: auth, body: form }), "ABBYY Vantage")).json();
  const id = launch.transactionId;
  if (!id) throw new Error("ABBYY Vantage: no transaction id came back.");
  for (let i = 0; i < 40; i++) {
    await ctx.sleep(1500);
    const t = await (await ok(await ctx.fetch(`${base}/api/publicapi/v1/transactions/${id}`, { headers: auth }), "ABBYY Vantage")).json();
    if (t.status === "Processed") {
      const fid = t.documents?.[0]?.resultFiles?.[0]?.fileId;
      if (!fid) return { lines: [], rel: false };
      const txt = await (await ok(await ctx.fetch(`${base}/api/publicapi/v1/transactions/${id}/files/${fid}/download`, { headers: auth }), "ABBYY Vantage")).text();
      return { lines: splitLines(txt).map((text) => ({ text })), rel: false };
    }
    if (t.status === "Failed" || t.status === "Canceled") throw new Error(`ABBYY Vantage: the transaction ${String(t.status).toLowerCase()}.`);
  }
  throw new Error("ABBYY Vantage: the transaction did not finish in time.");
}

async function nanonets(ctx, c, { image, mime }) {
  need(c, "Nanonets", ["apiKey"]);
  const form = new FormData();
  form.append("file", new Blob([b64Bytes(image)], { type: mime }), mime === "image/png" ? "page.png" : "page.jpg");
  const res = await ok(await ctx.fetch("https://app.nanonets.com/api/v2/OCR/FullText", {
    method: "POST", headers: { Authorization: `Basic ${Buffer.from(`${c.apiKey.trim()}:`).toString("base64")}` }, body: form,
  }), "Nanonets");
  const j = await res.json();
  const lines = [];
  for (const r of j.results ?? []) for (const pg of r.page_data ?? []) {
    const words = (pg.words ?? []).filter((w) => cleanLine(w.text));
    if (words.length) for (const w of words) lines.push({ text: cleanLine(w.text), box: { x: w.xmin, y: w.ymin, w: w.xmax - w.xmin, h: w.ymax - w.ymin } });
    else for (const t of splitLines(pg.raw_text)) lines.push({ text: t });
  }
  return { lines, rel: false };
}

const OCR = { google_vision: googleVision, llamaparse: llamaParse, google_document_ai: documentAi, azure_document_ai: azureRead, amazon_textract: textract, mistral_ocr: mistralOcr, abbyy_vantage: abbyyVantage, nanonets };

// ---------- translation adapters (texts in, same number of texts out) ----------
const zhFor = (code, hans, hant) => (code === "zh-Hans" ? hans : code === "zh-Hant" ? hant : code);

async function googleTranslate(ctx, c, { texts, source, target }) {
  need(c, "Google Cloud Translation", ["apiKey"]);
  const body = { q: texts, target: zhFor(target, "zh-CN", "zh-TW"), format: "text" };
  if (source && source !== "auto") body.source = zhFor(source, "zh-CN", "zh-TW");
  const res = await ok(await ctx.fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(c.apiKey.trim())}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), "Google Cloud Translation");
  return (await res.json()).data.translations.map((t) => t.translatedText);
}

async function azureTranslate(ctx, c, { texts, source, target }) {
  need(c, "Microsoft Azure Translator", ["apiKey"]);
  const base = (c.endpoint?.trim() || "https://api.cognitive.microsofttranslator.com").replace(/\/+$/, "");
  const q = new URLSearchParams({ "api-version": "3.0", to: target });
  if (source && source !== "auto") q.set("from", source);
  const headers = { "Ocp-Apim-Subscription-Key": c.apiKey.trim(), "Content-Type": "application/json" };
  if (c.region?.trim()) headers["Ocp-Apim-Subscription-Region"] = c.region.trim();
  const out = [];
  for (let i = 0; i < texts.length; i += 50) {
    const res = await ok(await ctx.fetch(`${base}/translate?${q}`, { method: "POST", headers, body: JSON.stringify(texts.slice(i, i + 50).map((Text) => ({ Text }))) }), "Microsoft Azure Translator");
    for (const r of await res.json()) out.push(r.translations[0].text);
  }
  return out;
}

async function amazonTranslate(ctx, c, { texts, source, target }) {
  need(c, "Amazon Translate", ["accessKeyId", "secretAccessKey", "region"]);
  const region = c.region.trim();
  const host = `translate.${region}.amazonaws.com`;
  const out = [];
  for (const t of texts) {
    const body = JSON.stringify({ Text: t, SourceLanguageCode: source && source !== "auto" ? zhFor(source, "zh", "zh-TW") : "auto", TargetLanguageCode: zhFor(target, "zh", "zh-TW") });
    const headers = signV4({ host, headers: { "Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "AWSShineFrontendV20170701.TranslateText" }, body, accessKey: c.accessKeyId.trim(), secretKey: c.secretAccessKey.trim(), region, service: "translate" });
    const res = await ok(await ctx.fetch(`https://${host}/`, { method: "POST", headers, body }), "Amazon Translate");
    out.push((await res.json()).TranslatedText);
  }
  return out;
}

async function modernMt(ctx, c, { texts, source, target }) {
  need(c, "ModernMT", ["apiKey"]);
  const body = { target: zhFor(target, "zh-CN", "zh-TW"), q: texts };
  if (source && source !== "auto") body.source = zhFor(source, "zh-CN", "zh-TW");
  const res = await ok(await ctx.fetch("https://api.modernmt.com/translate", { method: "POST", headers: { "MMT-ApiKey": c.apiKey.trim(), "Content-Type": "application/json" }, body: JSON.stringify(body) }), "ModernMT");
  const d = (await res.json()).data;
  return (Array.isArray(d) ? d : [d]).map((x) => x.translation);
}

const LARA = { ja: "ja-JP", ko: "ko-KR", en: "en-US", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW" };
async function lara(ctx, c, { texts, source, target }) {
  need(c, "Lara", ["accessKeyId", "accessKeySecret"]);
  const base = "https://api.laratranslate.com";
  const authBody = JSON.stringify({ id: c.accessKeyId.trim() });
  const date = new Date().toUTCString();
  const md5 = crypto.createHash("md5").update(authBody, "utf8").digest("base64");
  const challenge = `POST\n/v2/auth\n${md5}\napplication/json\n${date}`;
  const sig = crypto.createHmac("sha256", c.accessKeySecret.trim()).update(challenge).digest("base64");
  const auth = await (await ok(await ctx.fetch(`${base}/v2/auth`, { method: "POST", headers: { "Content-Type": "application/json", "X-Lara-Date": date, "Content-MD5": md5, Authorization: `Lara:${sig}` }, body: authBody }), "Lara")).json();
  const out = [];
  for (const t of texts) {
    const res = await ok(await ctx.fetch(`${base}/v2/translate`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Lara-Date": new Date().toUTCString(), Authorization: `Bearer ${auth.token}` },
      body: JSON.stringify({ q: t, source: source && source !== "auto" ? (LARA[source] ?? source) : undefined, target: LARA[target] ?? target }),
    }), "Lara");
    // Lara answers with one JSON object per line; the last one is the finished translation.
    const rows = (await res.text()).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const last = rows[rows.length - 1];
    const body = last?.data ?? last;
    const tr = body?.translation;
    out.push(Array.isArray(tr) ? tr.map((x) => x.text ?? x).join("") : String(tr ?? ""));
  }
  return out;
}

const LANG_NAME = { ja: "Japanese", ko: "Korean", en: "English", "zh-Hans": "Simplified Chinese", "zh-Hant": "Traditional Chinese", auto: "the source language" };
async function cohere(ctx, c, { texts, source, target, notes, context }) {
  need(c, "Cohere Command A Translate", ["apiKey"]);
  const out = [];
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i];
    const extra = [context, notes?.[i]].filter(Boolean).join("\n");
    const res = await ok(await ctx.fetch("https://api.cohere.com/v2/chat", {
      method: "POST", headers: { Authorization: `Bearer ${c.apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "command-a-translate-08-2025", temperature: 0, messages: [{ role: "user", content: `Translate the following comic dialogue from ${LANG_NAME[source] ?? source} to ${LANG_NAME[target] ?? target}. Reply with the translation only, nothing else.${extra ? `\n\n${extra}` : ""}\n\nText to translate:\n${t}` }] }),
    }), "Cohere Command A Translate");
    out.push(cleanLine((await res.json()).message?.content?.map((p) => p.text ?? "").join("")));
  }
  return out;
}

async function libreTranslate(ctx, c, { texts, source, target }) {
  need(c, "LibreTranslate", ["url"]);
  const body = { q: texts, source: source && source !== "auto" ? zhFor(source, "zh", "zt") : "auto", target: zhFor(target, "zh", "zt"), format: "text" };
  if (c.apiKey?.trim()) body.api_key = c.apiKey.trim();
  const res = await ok(await ctx.fetch(`${c.url.trim().replace(/\/+$/, "")}/translate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), "LibreTranslate");
  const j = await res.json();
  return Array.isArray(j.translatedText) ? j.translatedText : [j.translatedText];
}

const TRANSLATE = { google_cloud_translation: googleTranslate, azure_translator: azureTranslate, amazon_translate: amazonTranslate, modernmt: modernMt, lara, cohere_translate: cohere, libretranslate: libreTranslate };

// ---------- public entry points ----------
async function runOcr(ctx, provider, creds, args) {
  if (isDemo(creds)) return demoOcr();
  const fn = OCR[provider];
  if (!fn) throw new Error(`Unknown reading service: ${provider}`);
  return fn(ctx, creds ?? {}, args);
}

async function runTranslate(ctx, provider, creds, args) {
  if (isDemo(creds)) return { texts: demoTranslate(args.texts), demo: true };
  const fn = TRANSLATE[provider];
  if (!fn) throw new Error(`Unknown translation service: ${provider}`);
  const texts = await fn(ctx, creds ?? {}, args);
  if (texts.length !== args.texts.length) throw new Error(`${provider}: the service returned ${texts.length} translations for ${args.texts.length} texts.`);
  return { texts };
}

/** Clipdrop "Cleanup": send the picture and a mask (white = remove), get the picture back with those parts filled in. */
async function clipdrop(ctx, c, { image, mask }) {
  need(c, "Clipdrop", ["apiKey"]);
  const form = new FormData();
  form.append("image_file", new Blob([Buffer.from(image, "base64")], { type: "image/png" }), "image.png");
  form.append("mask_file", new Blob([Buffer.from(mask, "base64")], { type: "image/png" }), "mask.png");
  form.append("mode", "quality");
  const res = await ctx.fetch("https://clipdrop-api.co/cleanup/v1", { method: "POST", headers: { "x-api-key": c.apiKey.trim() }, body: form });
  if (!res.ok) throw new Error(`Clipdrop returned HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return { image: Buffer.from(await res.arrayBuffer()).toString("base64"), mime: res.headers.get("content-type") || "image/png" };
}
const INPAINT = { clipdrop };
async function runInpaint(ctx, provider, creds, args) {
  if (isDemo(creds)) return { demo: true };
  const fn = INPAINT[provider];
  if (!fn) throw new Error(`Unknown cleaning service: ${provider}`);
  return fn(ctx, creds ?? {}, args);
}

module.exports = { runInpaint, runOcr, runTranslate, signV4, isDemo, OCR_IDS: Object.keys(OCR), TRANSLATE_IDS: Object.keys(TRANSLATE) };
