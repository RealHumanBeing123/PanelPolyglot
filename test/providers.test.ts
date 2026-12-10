import { createRequire } from "node:module";
import crypto from "node:crypto";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const P = require("../electron/providers.cjs");

type Call = { url: string; init: any };
const json = (o: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers });
function fake(handler: (url: string, init: any, n: number) => Response) {
  const calls: Call[] = [];
  return { calls, ctx: { fetch: async (url: string, init: any) => { calls.push({ url, init }); return handler(url, init, calls.length); }, sleep: async () => {} } };
}
const body = (c: Call) => JSON.parse(c.init.body);

describe("AWS signing", () => {
  it("matches Amazon's published 'get-vanilla' test vector", () => {
    const h = P.signV4({ method: "GET", host: "example.amazonaws.com", path: "/", accessKey: "AKIDEXAMPLE", secretKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", region: "us-east-1", service: "service", amzDate: "20150830T123600Z" });
    expect(h.Authorization).toBe("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31");
  });
});

describe("OCR services", () => {
  it("Google Vision sends the key in the URL and reads paragraph boxes", async () => {
    const { ctx, calls } = fake(() => json({ responses: [{ fullTextAnnotation: { pages: [{ blocks: [{ paragraphs: [{ boundingBox: { vertices: [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 60 }, { x: 10, y: 60 }] }, words: [{ symbols: [{ text: "こ" }, { text: "ん" }] }] }] }] }] } }] }));
    const r = await P.runOcr(ctx, "google_vision", { apiKey: "K" }, { image: "AAAA", mime: "image/jpeg", lang: "ja" });
    expect(calls[0]!.url).toContain("images:annotate?key=K");
    expect(body(calls[0]!).requests[0].imageContext.languageHints).toEqual(["ja"]);
    expect(r.lines).toEqual([{ text: "こん", box: { x: 10, y: 20, w: 100, h: 40 } }]);
    expect(r.rel).toBe(false);
  });

  it("Textract sends the picture as base64 text (not a byte array) and signs the request", async () => {
    const { ctx, calls } = fake(() => json({ Blocks: [{ BlockType: "WORD", Text: "x" }, { BlockType: "LINE", Text: "HELLO", Geometry: { BoundingBox: { Left: 0.1, Top: 0.2, Width: 0.3, Height: 0.05 } } }] }));
    const r = await P.runOcr(ctx, "amazon_textract", { accessKeyId: "AK", secretAccessKey: "SK", region: "eu-west-1" }, { image: "QUJD", mime: "image/jpeg", lang: "en" });
    expect(calls[0]!.url).toBe("https://textract.eu-west-1.amazonaws.com/");
    expect(body(calls[0]!).Document.Bytes).toBe("QUJD");
    expect(calls[0]!.init.headers["X-Amz-Target"]).toBe("Textract.DetectDocumentText");
    expect(calls[0]!.init.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AK\/\d{8}\/eu-west-1\/textract\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-target, Signature=[0-9a-f]{64}$/);
    expect(r).toEqual({ lines: [{ text: "HELLO", box: { x: 0.1, y: 0.2, w: 0.3, h: 0.05 } }], rel: true });
  });

  it("Azure reads by polling and keeps the line polygons", async () => {
    const { ctx, calls } = fake((url, _i, n) => n === 1
      ? new Response(null, { status: 202, headers: { "operation-location": "https://x.cognitiveservices.azure.com/op/1" } })
      : url.endsWith("/op/1") && n === 2 ? json({ status: "running" })
      : json({ status: "succeeded", analyzeResult: { pages: [{ lines: [{ content: "やった", polygon: [5, 5, 45, 5, 45, 25, 5, 25] }] }] } }));
    const r = await P.runOcr(ctx, "azure_document_ai", { endpoint: "https://x.cognitiveservices.azure.com/", apiKey: "k" }, { image: "AAAA", mime: "image/png", lang: "ja" });
    expect(calls[0]!.url).toBe("https://x.cognitiveservices.azure.com/formrecognizer/documentModels/prebuilt-read:analyze?api-version=2023-07-31");
    expect(calls[0]!.init.headers["Ocp-Apim-Subscription-Key"]).toBe("k");
    expect(r.lines[0]).toEqual({ text: "やった", box: { x: 5, y: 5, w: 40, h: 20 } });
  });

  it("Document AI signs in with the service account, then reads normalised line boxes", async () => {
    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const sa = { client_email: "a@b.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }), project_id: "proj" };
    const { ctx, calls } = fake((url) => url.includes("oauth2") ? json({ access_token: "TOKEN" })
      : json({ document: { text: "ABCDEF", pages: [{ lines: [{ layout: { textAnchor: { textSegments: [{ startIndex: "1", endIndex: "4" }] }, boundingPoly: { normalizedVertices: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.2 }, { x: 0.1, y: 0.2 }] } } }] }] } }));
    const r = await P.runOcr(ctx, "google_document_ai", { serviceAccountJson: JSON.stringify(sa), location: "us", processorId: "p1" }, { image: "AAAA", mime: "image/jpeg", lang: "ja" });
    expect(String(calls[0]!.init.body)).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer");
    expect(calls[1]!.url).toBe("https://us-documentai.googleapis.com/v1/projects/proj/locations/us/processors/p1:process");
    expect(calls[1]!.init.headers.Authorization).toBe("Bearer TOKEN");
    expect(r.rel).toBe(true);
    expect(r.lines[0]!.text).toBe("BCD");
    expect(r.lines[0]!.box.w).toBeCloseTo(0.4);
  });

  it("Mistral, LlamaParse and Nanonets return text lines", async () => {
    const m = fake(() => json({ pages: [{ markdown: "# Title\n![img](a.png)\nline two" }] }));
    expect((await P.runOcr(m.ctx, "mistral_ocr", { apiKey: "k" }, { image: "AAAA", mime: "image/jpeg", lang: "ja" })).lines.map((l: any) => l.text)).toEqual(["Title", "line two"]);
    expect(body(m.calls[0]!).document.image_url).toBe("data:image/jpeg;base64,AAAA");

    const l = fake((url, _i, n) => n === 1 ? json({ id: "job1" }) : url.endsWith("/job1") ? json({ status: "SUCCESS" }) : json({ text: "one\ntwo" }));
    expect((await P.runOcr(l.ctx, "llamaparse", { apiKey: "k" }, { image: "AAAA", mime: "image/png", lang: "ja" })).lines.length).toBe(2);
    expect(l.calls[2]!.url).toContain("/job/job1/result/text");

    const n = fake(() => json({ results: [{ page_data: [{ words: [{ text: "hi", xmin: 1, ymin: 2, xmax: 11, ymax: 7 }] }] }] }));
    const r = await P.runOcr(n.ctx, "nanonets", { apiKey: "k" }, { image: "AAAA", mime: "image/png", lang: "en" });
    expect(r.lines[0]).toEqual({ text: "hi", box: { x: 1, y: 2, w: 10, h: 5 } });
    expect(n.calls[0]!.init.headers.Authorization).toBe(`Basic ${Buffer.from("k:").toString("base64")}`);
  });

  it("reports a missing field and a rejected key in plain words", async () => {
    await expect(P.runOcr(fake(() => json({})).ctx, "google_vision", {}, {})).rejects.toThrow('fill in "apiKey"');
    await expect(P.runOcr(fake(() => json({ error: { message: "API key not valid" } }, 403)).ctx, "google_vision", { apiKey: "bad" }, { image: "A" })).rejects.toThrow(/HTTP 403: API key not valid.*Check the key/);
  });
});

describe("translation services", () => {
  const args = { texts: ["こんにちは", "ありがとう"], source: "ja", target: "en" };
  it("Google Cloud Translation", async () => {
    const { ctx, calls } = fake(() => json({ data: { translations: [{ translatedText: "Hello" }, { translatedText: "Thanks" }] } }));
    expect((await P.runTranslate(ctx, "google_cloud_translation", { apiKey: "K" }, args)).texts).toEqual(["Hello", "Thanks"]);
    expect(body(calls[0]!)).toMatchObject({ q: args.texts, source: "ja", target: "en", format: "text" });
  });
  it("Azure Translator keeps the order and sends the region", async () => {
    const { ctx, calls } = fake(() => json([{ translations: [{ text: "Hello" }] }, { translations: [{ text: "Thanks" }] }]));
    expect((await P.runTranslate(ctx, "azure_translator", { apiKey: "k", region: "westeurope" }, args)).texts).toEqual(["Hello", "Thanks"]);
    expect(calls[0]!.url).toBe("https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=en&from=ja");
    expect(calls[0]!.init.headers["Ocp-Apim-Subscription-Region"]).toBe("westeurope");
    expect(body(calls[0]!)).toEqual([{ Text: "こんにちは" }, { Text: "ありがとう" }]);
  });
  it("Amazon Translate sends one signed request per text", async () => {
    const { ctx, calls } = fake((_u, init) => json({ TranslatedText: `T:${JSON.parse(init.body).Text}` }));
    expect((await P.runTranslate(ctx, "amazon_translate", { accessKeyId: "AK", secretAccessKey: "SK", region: "us-east-1" }, args)).texts).toEqual(["T:こんにちは", "T:ありがとう"]);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.init.headers["X-Amz-Target"]).toBe("AWSShineFrontendV20170701.TranslateText");
    expect(body(calls[0]!)).toMatchObject({ SourceLanguageCode: "ja", TargetLanguageCode: "en" });
  });
  it("ModernMT, LibreTranslate and Cohere", async () => {
    const mm = fake(() => json({ status: 200, data: [{ translation: "Hello" }, { translation: "Thanks" }] }));
    expect((await P.runTranslate(mm.ctx, "modernmt", { apiKey: "k" }, args)).texts).toEqual(["Hello", "Thanks"]);
    expect(mm.calls[0]!.init.headers["MMT-ApiKey"]).toBe("k");

    const lt = fake(() => json({ translatedText: ["Hello", "Thanks"] }));
    expect((await P.runTranslate(lt.ctx, "libretranslate", { url: "http://localhost:5000/", apiKey: "z" }, args)).texts).toEqual(["Hello", "Thanks"]);
    expect(lt.calls[0]!.url).toBe("http://localhost:5000/translate");
    expect(body(lt.calls[0]!).api_key).toBe("z");

    const co = fake(() => json({ message: { content: [{ type: "text", text: " Hi " }] } }));
    expect((await P.runTranslate(co.ctx, "cohere_translate", { apiKey: "k" }, args)).texts).toEqual(["Hi", "Hi"]);
    expect(body(co.calls[0]!).model).toBe("command-a-translate-08-2025");
  });
  it("Lara signs in with the access key, then translates", async () => {
    const { ctx, calls } = fake((url) => url.endsWith("/v2/auth") ? json({ token: "TKN" }) : new Response('{"status":200,"data":{"translation":"par"}}\n{"status":200,"data":{"translation":"Hello"}}\n'));
    expect((await P.runTranslate(ctx, "lara", { accessKeyId: "id1", accessKeySecret: "sec" }, { ...args, texts: ["こんにちは"] })).texts).toEqual(["Hello"]);
    const auth = calls[0]!.init.headers;
    const challenge = `POST\n/v2/auth\n${auth["Content-MD5"]}\napplication/json\n${auth["X-Lara-Date"]}`;
    expect(auth.Authorization).toBe(`Lara:${crypto.createHmac("sha256", "sec").update(challenge).digest("base64")}`);
    expect(calls[1]!.init.headers.Authorization).toBe("Bearer TKN");
    expect(body(calls[1]!)).toMatchObject({ source: "ja-JP", target: "en-US" });
  });
  it("fails clearly when the service returns the wrong number of texts", async () => {
    const { ctx } = fake(() => json({ data: { translations: [{ translatedText: "only one" }] } }));
    await expect(P.runTranslate(ctx, "google_cloud_translation", { apiKey: "K" }, args)).rejects.toThrow(/1 translations for 2 texts/);
  });
});

describe("demo keys", () => {
  it("never touch the network", async () => {
    const { ctx, calls } = fake(() => { throw new Error("network used"); });
    const o = await P.runOcr(ctx, "amazon_textract", { accessKeyId: "demo-accessKeyId", secretAccessKey: "demo-secretAccessKey", region: "demo-region" }, {});
    expect(o.rel).toBe(true);
    expect(o.lines.length).toBeGreaterThan(1);
    const t = await P.runTranslate(ctx, "deepl", { apiKey: "demo-apiKey" }, { texts: ["ドーン！", "ふむ"], source: "ja", target: "en" });
    expect(t.texts).toEqual(["BOOM!", "[demo] ふむ"]);
    expect(calls).toHaveLength(0);
  });
});

import { classify, exhausted, withFallback } from "../src/lib/fallback";
describe("retry and fallback", () => {
  const nap = async () => {};
  it("classifies errors", () => {
    expect(classify(new Error("DeepL returned HTTP 456: Quota exceeded"))).toBe("quota");
    expect(classify(new Error("HTTP 429 Too Many Requests"))).toBe("transient");
    expect(classify(new Error("fetch failed"))).toBe("transient");
    expect(classify(new Error("bad key"))).toBe("other");
  });
  it("retries a hiccup once on the same service", async () => {
    const seen: string[] = [];
    const r = await withFallback({ kind: "translate", primary: "a", backup: "b", sleep: nap }, async (id) => { seen.push(id); if (seen.length === 1) throw new Error("timeout"); return "ok"; });
    expect(r).toBe("ok"); expect(seen).toEqual(["a", "a"]);
  });
  it("moves to the backup on a quota error and remembers it", async () => {
    exhausted.clear();
    const seen: string[] = [];
    const run = async (id: string) => { seen.push(id); if (id === "a") throw new Error("Quota exceeded"); return id; };
    expect(await withFallback({ kind: "translate", primary: "a", backup: "b", sleep: nap }, run)).toBe("b");
    expect(await withFallback({ kind: "translate", primary: "a", backup: "b", sleep: nap }, run)).toBe("b");
    expect(seen).toEqual(["a", "b", "b"]);
  });
  it("throws when there is no backup or the backup fails too", async () => {
    exhausted.clear();
    await expect(withFallback({ kind: "ocr", primary: "a", backup: "", sleep: nap }, async () => { throw new Error("nope"); })).rejects.toThrow("nope");
    await expect(withFallback({ kind: "ocr", primary: "a", backup: "b", sleep: nap }, async (id) => { throw new Error("bad " + id); })).rejects.toThrow("bad b");
  });
});

describe("inpainting (Clipdrop)", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  it("sends image and mask with the key header and returns the picture", async () => {
    const f = fake(() => new Response(png, { status: 200, headers: { "content-type": "image/png" } }));
    const r = await P.runInpaint(f.ctx, "clipdrop", { apiKey: " k1 " }, { image: png.toString("base64"), mask: png.toString("base64") });
    expect(f.calls[0]!.url).toBe("https://clipdrop-api.co/cleanup/v1");
    expect(f.calls[0]!.init.headers["x-api-key"]).toBe("k1");
    const form = f.calls[0]!.init.body as FormData;
    expect(form.get("image_file")).toBeInstanceOf(Blob); expect(form.get("mask_file")).toBeInstanceOf(Blob);
    expect(r.image).toBe(png.toString("base64"));
  });
  it("shows the service's error, and a demo key never calls out", async () => {
    const f = fake(() => json({ error: "no credits" }, 402));
    await expect(P.runInpaint(f.ctx, "clipdrop", { apiKey: "k" }, { image: "AA", mask: "AA" })).rejects.toThrow(/402/);
    const g = fake(() => json({}));
    expect(await P.runInpaint(g.ctx, "clipdrop", { apiKey: "demo-apiKey" }, { image: "AA", mask: "AA" })).toEqual({ demo: true });
    expect(g.calls.length).toBe(0);
  });
});
