import { describe, expect, it } from "vitest";
import { addRevision, applyGlossary, glossaryFromText, glossaryHint, memoryLookup, memoryRecord, normKey, EMPTY_KB, voiceNote, pageContextNote } from "../src/lib/knowledge";
import { cleanRegion, redrawMasked } from "../src/lib/cleaner";
import { describeNeed, estimateBatch } from "../src/lib/estimate";
import { pagesFromEntries } from "../src/lib/archive";
import { boxWarnings } from "../src/lib/checks";
import { translateAll } from "../src/lib/translate";
import { DEFAULT_SETTINGS } from "../src/lib/types";

describe("glossary", () => {
  const g = [{ from: "ルフィ", to: "Luffy" }, { from: "ルフィ兄", to: "Big Bro Luffy" }, { from: "ゴムゴム", to: "Gomu Gomu" }];
  it("swaps terms before translation, longest term first", () => {
    expect(applyGlossary("ルフィ兄はどこ？", g)).toEqual({ text: "Big Bro Luffyはどこ？", hits: 1 });
    expect(applyGlossary("ルフィとルフィ", g).text).toBe("LuffyとLuffy");
  });
  it("answers directly when the whole text is a term", () => {
    expect(applyGlossary(" ゴムゴム ", g).exact).toBe("Gomu Gomu");
  });
  it("reads 'a → b' lines from pasted text", () => {
    expect(glossaryFromText("ルフィ → Luffy\nゾロ = Zoro\n\nbad line\nナミ->Nami")).toEqual([{ from: "ルフィ", to: "Luffy" }, { from: "ゾロ", to: "Zoro" }, { from: "ナミ", to: "Nami" }]);
  });
  it("gives an AI translator only the terms that appear", () => {
    expect(glossaryHint(["ルフィが来た"], g)).toContain("ルフィ = Luffy");
    expect(glossaryHint(["ルフィが来た"], g)).not.toContain("ゴムゴム");
    expect(glossaryHint(["こんにちは"], g)).toBe("");
  });
});

describe("translation memory", () => {
  it("finds the same text despite spacing and full-width marks", () => {
    const m = memoryRecord({}, [{ src: "ドーン！", to: "BOOM!" }]);
    expect(memoryLookup(m, " ドーン! ")).toBe("BOOM!");
    expect(memoryLookup(m, "ドン")).toBeUndefined();
    expect(normKey("Ａ　Ｂ")).toBe("ab");
  });
  it("keeps the newest wording and counts uses", () => {
    let m = memoryRecord({}, [{ src: "はい", to: "Yes" }], 1);
    m = memoryRecord(m, [{ src: "はい", to: "Okay" }], 2);
    expect(Object.values(m)).toEqual([{ src: "はい", to: "Okay", at: 2, uses: 2 }]);
  });
  it("ignores empty or huge entries", () => {
    expect(memoryRecord({}, [{ src: "", to: "x" }, { src: "a", to: "  " }, { src: "x".repeat(401), to: "y" }])).toEqual({});
  });
});

describe("translateAll with glossary and memory", () => {
  const calls: string[][] = [];
  const api: any = { svcTranslate: async ({ texts }: { texts: string[] }) => { calls.push(texts); return texts.map((t) => `T(${t})`); } };
  const s = { ...DEFAULT_SETTINGS, translateProvider: "google_cloud_translation", creds: { google_cloud_translation: { apiKey: "k" } } };
  const kb = { glossary: [{ from: "ルフィ", to: "Luffy" }], memory: memoryRecord({}, [{ src: "ドーン！", to: "BOOM!" }]), voices: [] };

  it("uses memory and glossary first, sends repeats once, and keeps the order", async () => {
    calls.length = 0;
    const out = await translateAll(["ドーン！", "ルフィ", "やあ", "やあ", "ルフィだ"], s, api, () => {}, undefined, { kb });
    expect(out.map((o) => o.text)).toEqual(["BOOM!", "Luffy", "T(やあ)", "T(やあ)", "T(Luffyだ)"]);
    expect(out.map((o) => o.via)).toEqual(["memory", "glossary", "service", "service", "service"]);
    expect(calls).toEqual([["やあ", "Luffyだ"]]);
  });
  it("skips memory when asked to translate again, but still applies the glossary", async () => {
    calls.length = 0;
    const out = await translateAll(["ドーン！"], s, api, () => {}, undefined, { kb, skipMemory: true });
    expect(out[0]!.text).toBe("T(ドーン！)");
    const g = await translateAll(["ルフィ"], s, api, () => {}, undefined, { kb, skipMemory: true });
    expect(g[0]!.text).toBe("Luffy");
  });
  it("can be switched off in Settings", async () => {
    calls.length = 0;
    const out = await translateAll(["ドーン！"], { ...s, useMemory: false }, api, () => {}, undefined, { kb });
    expect(out[0]!.text).toBe("T(ドーン！)");
  });
  it("works without any knowledge", async () => {
    expect((await translateAll(["a"], s, api, () => {}, undefined, { kb: EMPTY_KB }))[0]!.text).toBe("T(a)");
  });
});

describe("history", () => {
  it("records each different wording once, newest last, capped", () => {
    let h = addRevision(undefined, "Hi", "scan", 1);
    h = addRevision(h, "Hi", "edit", 2);
    h = addRevision(h, "Hello", "edit", 3);
    expect(h.map((r) => r.text)).toEqual(["Hi", "Hello"]);
    for (let i = 0; i < 50; i++) h = addRevision(h, `v${i}`, "edit", 10 + i);
    expect(h).toHaveLength(30);
    expect(h[29]!.text).toBe("v49");
  });
});

import { buildProject, cleanItem, parseProject } from "../src/lib/project";
describe("project file", () => {
  const page = { name: "001", w: 600, h: 800, analyzed: true, items: [cleanItem({ id: "a", text: "Hi", original: "やあ", colorHex: "#ff0000", history: [{ text: "Hi", at: 1, via: "scan" }] })] };
  it("round-trips boxes, custom styling and history", () => {
    const back = parseProject(JSON.stringify(buildProject([page], 0)));
    expect(back.pages[0]!.items[0]).toMatchObject({ id: "a", text: "Hi", original: "やあ", colorHex: "#ff0000", history: [{ text: "Hi", at: 1, via: "scan" }] });
    expect(back.pages[0]!.orig).toBe("pages/1-original.png");
  });
  it("fills in what an older file is missing", () => {
    const it = cleanItem({ text: "x" });
    expect(it).toMatchObject({ font: "neutral", autoFit: true, color: "black", outline: "none", size: 20 });
  });
  it("refuses files that are not projects, in plain words", () => {
    expect(() => parseProject("nope")).toThrow(/not a PanelPolyglot project/);
    expect(() => parseProject('{"app":"x","pages":[]}')).toThrow(/not a PanelPolyglot project/);
    expect(() => parseProject(JSON.stringify({ ...buildProject([page], 0), version: 99 }))).toThrow(/newer version/);
  });
  it("keeps the current page number inside the page list", () => {
    expect(parseProject(JSON.stringify({ ...buildProject([page], 0), current: 7 })).current).toBe(0);
  });
});

import { moveItem, nudgeItem, scriptToCsv, scriptToText } from "../src/lib/script";
describe("script export and order", () => {
  const pages = [{ name: "001", items: [{ original: "やあ", text: 'Hi, "friend"' }, { original: "", text: "Line\nbreak" }] }];
  it("writes a spreadsheet file with quoting and a BOM", () => {
    const csv = scriptToCsv(pages);
    expect(csv.startsWith("﻿Page,Line,Original,Translation\r\n")).toBe(true);
    expect(csv).toContain('001,1,やあ,"Hi, ""friend"""');
    expect(csv).toContain('001,2,,"Line\nbreak"');
  });
  it("writes readable text", () => {
    expect(scriptToText(pages)).toBe('=== 001 ===\n1. やあ\n   → Hi, "friend"\n2. (added by hand)\n   → Line\nbreak\n');
  });
  it("reorders by drag and by nudging", () => {
    const xs = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(moveItem(xs, "a", "c").map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(moveItem(xs, "c", "a").map((x) => x.id)).toEqual(["c", "a", "b"]);
    expect(nudgeItem(xs, "b", -1).map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(nudgeItem(xs, "a", -1)).toBe(xs);
  });
});

import { bubbleShape, extentOf, spanAt, wrapShaped } from "../src/lib/shape";
describe("bubble shape", () => {
  // grey page with a white oval bubble (centre 200,150; radii 170 x 110) and a text area in the middle
  const W = 400, H = 300;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inside = ((x - 200) / 170) ** 2 + ((y - 150) / 110) ** 2 <= 1;
    const v = inside ? 255 : 120, i = (y * W + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  const img = { data, width: W, height: H };
  const box = { x: 130, y: 120, w: 140, h: 60 };
  it("measures a narrower bubble near the top and bottom than in the middle", () => {
    const sh = bubbleShape(img, box)!;
    expect(sh).not.toBeNull();
    const mid = spanAt(sh, 150)!, top = spanAt(sh, 62)!;
    expect(mid[1] - mid[0]).toBeGreaterThan(top[1] - top[0]);
    const [a, b] = extentOf(sh);
    expect(a).toBeLessThan(120); expect(b).toBeGreaterThan(180);
  });
  it("gives no shape on a busy background", () => {
    const noisy = { data: data.map((v, i) => (i % 4 === 3 ? 255 : ((i >> 2) * 37) % 256)), width: W, height: H };
    expect(bubbleShape(noisy, box)).toBeNull();
  });
  it("wraps text into a diamond: short first and last lines, longer in the middle", () => {
    const sh = bubbleShape(img, box)!;
    const w = wrapShaped("one two three four five six seven eight nine ten eleven twelve thirteen fourteen", (s) => s.length * 8, sh, 150, 20);
    expect(w.lines.length).toBeGreaterThanOrEqual(3);
    const mid = w.widths[Math.floor(w.lines.length / 2)]!;
    expect(w.widths[0]!).toBeLessThanOrEqual(mid);
    expect(w.widths[w.lines.length - 1]!).toBeLessThanOrEqual(mid);
    expect(w.lines.join(" ")).toBe("one two three four five six seven eight nine ten eleven twelve thirteen fourteen");
    expect(w.ys[0]!).toBeLessThan(w.ys[1]!);
    for (const x of w.xs) expect(Math.abs(x - 200)).toBeLessThan(30);
  });
});

import { looksLikeSfx, noteBox } from "../src/lib/sfx";
describe("sound effects", () => {
  it("spots short katakana effects but not dialogue", () => {
    for (const t of ["ドーン！", "バキッ", "ゴゴゴゴ…", "ドン ドン"]) expect(looksLikeSfx(t)).toBe(true);
    for (const t of ["こんにちは！", "ありがとう", "本当にそうなの？", "", "ハロー、ワールドをよろしくお願いします"]) expect(looksLikeSfx(t)).toBe(false);
  });
  it("puts the note below the effect, or above at the page bottom, always inside the page", () => {
    const below = noteBox({ x: 100, y: 100, w: 200, h: 120 }, 600, 800);
    expect(below.cy - below.h / 2).toBeGreaterThanOrEqual(220);
    const above = noteBox({ x: 100, y: 700, w: 200, h: 98 }, 600, 800);
    expect(above.cy + above.h / 2).toBeLessThanOrEqual(700);
    const edge = noteBox({ x: 0, y: 10, w: 30, h: 30 }, 600, 800);
    expect(edge.cx - edge.w / 2).toBeGreaterThanOrEqual(0);
  });
});

describe("context and voices", () => {
  it("builds a speaker note", () => {
    expect(voiceNote("Zoro", [{ name: "zoro", note: "blunt" }])).toBe("The speaker is Zoro. Their voice: blunt.");
    expect(voiceNote("Nami", [])).toBe("The speaker is Nami.");
    expect(voiceNote("", [])).toBe("");
  });
  it("builds a page note, and none for a single line", () => {
    expect(pageContextNote(["a"])).toBe("");
    expect(pageContextNote(["one", "two"])).toContain("1. one\n2. two");
  });
  it("sends notes and context to the service", async () => {
    let got: any;
    const api: any = { svcTranslate: async (r: any) => { got = r; return r.texts.map((t: string) => `T:${t}`); } };
    const s = { ...DEFAULT_SETTINGS, translateProvider: "cohere_translate", contextAware: true, creds: { cohere_translate: { apiKey: "k" } } } as any;
    await translateAll(["こんにちは", "やあ"], s, api, () => {}, undefined, { kb: { glossary: [], memory: {}, voices: [] }, notes: ["The speaker is Zoro.", ""], context: ["こんにちは", "やあ"] });
    expect(got.notes[0]).toContain("Zoro");
    expect(got.context).toContain("1. こんにちは");
  });
});

describe("readability warnings", () => {
  const mk = (o: any) => ({ id: "a", original: "こんにちは", text: "Hello", size: 30, autoFit: true, ...o }) as any;
  it("flags tiny and much-smaller text", () => {
    expect(boxWarnings(mk({ size: 7 }), [], 1000).map((w) => w.kind)).toContain("small");
    const others = [mk({ id: "b", size: 40 }), mk({ id: "c", size: 42 })];
    expect(boxWarnings(mk({ size: 18 }), others, 1000).map((w) => w.kind)).toContain("shrunk");
    expect(boxWarnings(mk({ size: 38 }), others, 1000)).toEqual([]);
  });
  it("flags very long translations, ignores empty boxes", () => {
    expect(boxWarnings(mk({ text: "x".repeat(60) }), [], 1000).map((w) => w.kind)).toContain("long");
    expect(boxWarnings(mk({ text: "" , size: 5 }), [], 1000)).toEqual([]);
  });
});

describe("archives", () => {
  it("orders pages naturally and names them after the archive", () => {
    const e = (path: string) => ({ path, data: new Uint8Array([1]) });
    const r = pagesFromEntries("Vol 1.cbz", [e("c/p10.png"), e("c/p2.jpg"), e("c/readme.txt"), e("c/p1.png"), e("__MACOSX/x.png")]);
    expect(r.map((x) => x.name)).toEqual(["Vol 1-1.png", "Vol 1-2.jpg", "Vol 1-3.png"]);
    expect(r[1]!.mime).toBe("image/jpeg");
  });
});

describe("exporters", () => {
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  it("builds a PDF with one page per image", async () => {
    const { buildPdf } = await import("../src/lib/exporters");
    const { PDFDocument } = await import("pdf-lib");
    const bytes = await buildPdf([{ name: "a.png", data: png, mime: "image/png", w: 100, h: 150 }, { name: "b.png", data: png, mime: "image/png", w: 80, h: 80 }]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize()).toEqual({ width: 100, height: 150 });
  });
  it("builds a CBZ with numbered pages", async () => {
    const { buildCbz } = await import("../src/lib/exporters");
    const JSZip = (await import("jszip")).default;
    const z = await JSZip.loadAsync(await buildCbz([{ name: "x.png", data: png, mime: "image/png", w: 1, h: 1 }, { name: "x.jpg", data: png, mime: "image/jpeg", w: 1, h: 1 }]));
    expect(Object.keys(z.files)).toEqual(["001.png", "002.jpg"]);
  });
});

describe("batch estimate", () => {
  const pg = (texts: string[], analyzed = true) => ({ analyzed, items: texts.map((t) => ({ original: t })) }) as any;
  const used = { used: { deepl: 100 }, live: null };
  it("counts characters against what is left", () => {
    const s = { ...DEFAULT_SETTINGS, translateProvider: "deepl", ocrProvider: "tesseract" } as any;
    const [t] = estimateBatch([pg(["abcde", "fghij"])], "translate", s, used).filter((n) => n.what === "translating");
    expect(t!.need).toBe(10);
    expect(t!.left).toBe(499900);
    expect(describeNeed(t!)).toContain("about 10 characters of your 499,900 characters left");
  });
  it("warns when it would go over, and says local services are free", () => {
    const s = { ...DEFAULT_SETTINGS, translateProvider: "deepl", ocrProvider: "tesseract" } as any;
    const big = estimateBatch([pg(["x".repeat(600000)])], "translate", s, used)[0]!;
    expect(big.over).toBe(true);
    expect(describeNeed(estimateBatch([pg(["a"])], "translate", { ...s, translateProvider: "ollama" }, used)[0]!)).toContain("runs on this computer");
  });
  it("counts unread pages as reading work", () => {
    const s = { ...DEFAULT_SETTINGS, translateProvider: "mymemory", ocrProvider: "google_vision" } as any;
    const r = estimateBatch([pg([], false), pg(["a"])], "translate", s, null).find((n) => n.what === "reading")!;
    expect(r.need).toBe(1);
  });
});

describe("cleaning keeps outlines", () => {
  const mkimg = (W: number, H: number): any => { const data = new Uint8ClampedArray(W * H * 4).fill(255); return { data, width: W, height: H }; };
  const px = (img: any, x: number, y: number) => img.data[(y * img.width + x) * 4]!;
  const dark = (img: any, x0: number, y0: number, w: number, h: number) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const j = (y * img.width + x) * 4; img.data[j] = img.data[j + 1] = img.data[j + 2] = 0; } };
  it("erases the text but not a border line that runs through the window", () => {
    const img = mkimg(200, 120);
    dark(img, 70, 40, 6, 20); dark(img, 90, 45, 6, 15); // "letters"
    dark(img, 0, 73, 200, 3);                           // a long border just under the text box, inside the padded window
    const box = { x: 60, y: 35, w: 50, h: 30 };
    cleanRegion(img, box);
    expect(px(img, 72, 50)).toBe(255);   // letter gone
    expect(px(img, 100, 74)).toBe(0);    // border still there
    expect(px(img, 30, 74)).toBe(0);
  });
  it("redrawMasked fills a flat area with its colour", () => {
    const img = mkimg(60, 60); dark(img, 20, 20, 10, 10);
    const win = { x: 15, y: 15, w: 30, h: 30 }; const mask = new Uint8Array(900);
    for (let y = 3; y < 17; y++) for (let x = 3; x < 17; x++) mask[y * 30 + x] = 1;
    expect(redrawMasked(img, win, mask).flat).toBe(true);
    expect(px(img, 24, 24)).toBe(255);
  });
});
