import { describe, expect, it } from "vitest";
import { addRevision, applyGlossary, glossaryFromText, glossaryHint, memoryLookup, memoryRecord, normKey, EMPTY_KB } from "../src/lib/knowledge";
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
  const kb = { glossary: [{ from: "ルフィ", to: "Luffy" }], memory: memoryRecord({}, [{ src: "ドーン！", to: "BOOM!" }]) };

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
