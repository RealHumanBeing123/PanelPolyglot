import JSZip from "jszip";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BatchDialog, type BatchOptions } from "./components/BatchDialog";
import { onFallback } from "./lib/fallback";
import { expandFile } from "./lib/archive";
import { canvasBytes, loadPage, renderPageCanvas } from "./lib/pageio";
import { buildCbz, buildPdf, type OutPage } from "./lib/exporters";
import { processFile } from "./lib/autoexport";
import { describeUpdate } from "./components/UpdateControls";
import { Tour } from "./components/Tour";
import { WatchDialog, type WatchLog } from "./components/WatchDialog";
import { CompareDialog } from "./components/CompareDialog";
import { KnowledgeDialog } from "./components/KnowledgeDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { Stage, type Tool } from "./components/Stage";
import { Icon } from "./components/Icon";
import { TextPanel } from "./components/TextPanel";
import { ensureFonts } from "./lib/fonts";
import { applyTheme, followSystem } from "./lib/theme";
import { addRevision, EMPTY_KB, memoryRecord, type Knowledge } from "./lib/knowledge";
import { analyzePage, boxArea, cleanBox, disableSfx, enableSfx, redetectItem, resetWork, retranslateItem, translateTexts, uid } from "./lib/pipeline";
import { providerById } from "./lib/providers";
import { buildProject, parseProject } from "./lib/project";
import { bubbleShape } from "./lib/shape";
import { clipBox, growMask, redrawMasked, type RGBA } from "./lib/cleaner";
import { aiInpaintWindow, inpaintReady } from "./lib/inpaint";
import { moveItem, nudgeItem, scriptToCsv, scriptToText } from "./lib/script";
import { drawItem, fitFontSize } from "./lib/render";
import { DEFAULT_SETTINGS, type Page, type Revision, type Settings, type TextItem } from "./lib/types";

type Snap = { items: TextItem[]; paint?: ImageData };
const numOf = (n: string) => { const m = n.match(/\d+/); return m ? parseInt(m[0], 10) : null; };
const sortPages = (ps: Page[]) => [...ps].sort((a, b) => {
  const na = numOf(a.name), nb = numOf(b.name);
  if (na !== null && nb !== null) return na - nb || a.name.localeCompare(b.name);
  return na !== null ? -1 : nb !== null ? 1 : a.name.localeCompare(b.name);
});


/** On some keyboards Alt+letter arrives as another character; fall back to the physical key. */
const dead = (e: KeyboardEvent, letter: string) => e.code === `Key${letter.toUpperCase()}`;

export default function App() {
  const [pages, setPages] = useState<Page[]>([]);
  const [curId, setCurId] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [brushColor, setBrushColor] = useState<"white" | "black">("white");
  const [brushSize, setBrushSize] = useState(24);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [showOriginal, setShowOriginal] = useState(false);
  const [hideUi, setHideUi] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [fmt, setFmt] = useState<"png" | "jpeg" | "webp">("png");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [showSettings, setShowSettings] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [fontsReady, setFontsReady] = useState(0);
  const [kb, setKbState] = useState<Knowledge>(EMPTY_KB);
  const kbRef = useRef<Knowledge>(EMPTY_KB);
  const kbLoaded = useRef(false);
  const [showKb, setShowKb] = useState(false);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [showBatch, setShowBatch] = useState(false);
  const [boxBusy, setBoxBusy] = useState<{ id: string; what: "translate" | "read" } | null>(null);
  const [, force] = useState(0);
  const redo = useRef<Map<string, Snap[]>>(new Map());
  const dragId = useRef<string | null>(null);
  const thumbs = useRef<Map<string, string>>(new Map());

  const page = pages.find((p) => p.id === curId) ?? null;
  const rerender = () => force((n) => n + 1);

  useEffect(() => { window.api.getSettings().then((s) => { setSettings({ ...DEFAULT_SETTINGS, ...s }); setLoaded(true); if (!s?.tourDone) setShowTour(true); }).catch(() => setLoaded(true)); ensureFonts().then(() => setFontsReady((n) => n + 1)); }, []);

  const setKb = (fn: (k: Knowledge) => Knowledge) => { const n = fn(kbRef.current); kbRef.current = n; setKbState(n); };
  const remember = (pairs: { src: string; to: string }[]) => { if (pairs.length) setKb((k) => ({ ...k, memory: memoryRecord(k.memory, pairs) })); };
  useEffect(() => {
    Promise.all([window.api.loadStore("glossary"), window.api.loadStore("memory"), window.api.loadStore("voices")]).then(([g, m, v]) => {
      const n = { glossary: Array.isArray(g) ? g : [], memory: m && typeof m === "object" ? m : {}, voices: Array.isArray(v) ? v : [] };
      kbRef.current = n; setKbState(n); kbLoaded.current = true;
    }).catch(() => { kbLoaded.current = true; });
  }, []);
  // save the glossary / memory a moment after they change
  useEffect(() => {
    if (!kbLoaded.current) return;
    const t = setTimeout(() => { void window.api.saveStore("glossary", kb.glossary); void window.api.saveStore("memory", kb.memory); void window.api.saveStore("voices", kb.voices); }, 500);
    return () => clearTimeout(t);
  }, [kb]);

  useEffect(() => { applyTheme(settings.theme); return followSystem(settings.theme); }, [settings.theme]);

  // ---- undo / redo (text box edits and brush strokes share one history) ----
  const snapOf = (p: Page, kind: "items" | "paint"): Snap => ({
    items: p.items.map((i) => ({ ...i })),
    paint: kind === "paint" ? p.work.getContext("2d")!.getImageData(0, 0, p.w, p.h) : undefined,
  });
  const begin = useCallback((kind: "items" | "paint") => {
    if (!page) return;
    const hist = page.undo as unknown as Snap[];
    // merge rapid text-box drags into one undo step
    hist.push(snapOf(page, kind));
    if (hist.length > 40) hist.shift();
    redo.current.set(page.id, []);
  }, [page]);
  const restore = (p: Page, s: Snap) => { p.items = s.items; if (s.paint) p.work.getContext("2d")!.putImageData(s.paint, 0, 0); };
  const undo = () => {
    if (!page) return;
    const hist = page.undo as unknown as Snap[];
    const s = hist.pop();
    if (!s) return;
    const r = redo.current.get(page.id) ?? [];
    r.push(snapOf(page, s.paint ? "paint" : "items")); redo.current.set(page.id, r);
    restore(page, s); setPages((ps) => [...ps]);
  };
  const redoStep = () => {
    if (!page) return;
    const r = redo.current.get(page.id) ?? [];
    const s = r.pop();
    if (!s) return;
    (page.undo as unknown as Snap[]).push(snapOf(page, s.paint ? "paint" : "items"));
    restore(page, s); setPages((ps) => [...ps]);
  };

  const patchItem = useCallback((id: string, patch: Partial<TextItem>) => {
    setPages((ps) => ps.map((p) => {
      if (p.id !== curId) return p;
      return { ...p, items: p.items.map((it) => {
        if (it.id !== id) return it;
        const n = { ...it, ...patch };
        // moving, resizing or rotating by hand takes the text off the bubble outline and back to the plain box
        if (!("shape" in patch) && ["cx", "cy", "w", "h", "rot"].some((k) => k in patch)) delete n.shape;
        const sizeAffecting = ["text", "font", "customFont", "lineHeight", "w", "h", "bold", "italic", "autoFit", "outline", "outlineWidth", "shape", "vertical", "curve"].some((k) => k in patch);
        if (n.autoFit && sizeAffecting && !("size" in patch)) n.size = fitFontSize(n);
        return n;
      }) };
    }));
  }, [curId]);

  const setItems = (fn: (xs: TextItem[]) => TextItem[]) => setPages((ps) => ps.map((p) => (p.id === curId ? { ...p, items: fn(p.items) } : p)));

  // ---- opening files ----
  async function openImages() {
    setErr("");
    try {
      const files = await window.api.openImages();
      if (!files.length) return;
      const news: Page[] = [];
      try {
        for (const f of files) for (const pg of await expandFile(f, setBusy)) news.push(await loadPage(pg.name, pg.data, pg.mime));
      } finally { setBusy(""); }
      const merged = sortPages([...pages, ...news]);
      setPages(merged);
      switchTo(news[0]!.id, merged);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  const scanRunning = useRef(false);
  async function scan(p: Page) {
    if (scanRunning.current) return;
    scanRunning.current = true; setBusy("Starting…"); setErr("");
    try {
      await ensureFonts();
      const items = await analyzePage(p, settings, window.api, setBusy, kbRef.current);
      (p.undo as unknown as Snap[]).length = 0;
      p.items = items; p.analyzed = true;
      remember(items.filter((i) => i.original && i.history?.[i.history.length - 1]?.via !== "memory").map((i) => ({ src: i.original, to: i.text })));
      setPages((ps) => [...ps]);
      if (items[0]) setSelId(items[0].id);
      if (!items.length) setErr("No text was found. If the text is there, try another OCR engine or language in Settings.");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { scanRunning.current = false; setBusy(""); }
  }
  function switchTo(id: string, list = pages) {
    setCurId(id); setSelId(null); setEditingId(null); setTool("select"); setShowOriginal(false);
    const p = list.find((x) => x.id === id);
    if (p && !p.analyzed) { p.analyzed = true; void scan(p); }
  }
  function removePage(id: string) {
    const ps = pages.filter((p) => p.id !== id);
    setPages(ps);
    if (id === curId) { const n = ps[0]; if (n) switchTo(n.id, ps); else setCurId(null); }
  }
  function reorder(a: string | null, b: string) {
    if (!a || a === b) return;
    const ps = [...pages]; const f = ps.findIndex((p) => p.id === a), t = ps.findIndex((p) => p.id === b);
    if (f < 0 || t < 0) return; const [m] = ps.splice(f, 1); ps.splice(t, 0, m!); setPages(ps);
  }

  function addBox() {
    if (!page) return;
    begin("items");
    const it: TextItem = { id: uid(), original: "", text: "New text", cx: page.w / 2, cy: page.h / 2, w: page.w * 0.3, h: page.h * 0.1, rot: 0, font: "neutral", size: 20, autoFit: true, color: "black", outline: "none", outlineWidth: 0.16, bold: false, italic: false, underline: false, source: { x: 0, y: 0, w: 0, h: 0 } };
    it.size = fitFontSize(it);
    setItems((x) => [...x, it]); setSelId(it.id); setTool("select");
  }
  function deleteItem(id: string) { begin("items"); setItems((x) => x.filter((i) => i.id !== id)); if (selId === id) setSelId(null); }
  function recleanItem(id: string) {
    if (!page) return; const it = page.items.find((i) => i.id === id);
    if (!it || it.source.w === 0) return;
    begin("paint"); cleanBox(page, it.source); rerender();
  }
  function recleanAll() {
    if (!page) return; begin("paint"); resetWork(page);
    for (const it of page.items) if (it.source.w) cleanBox(page, it.source);
    rerender();
  }

  // ---- per-box actions: translate again, read again, history, style ----
  const itemOf = (id: string) => page?.items.find((i) => i.id === id);
  async function retranslateBox(id: string) {
    const it = itemOf(id);
    if (!page || !it || boxBusy || scanRunning.current) return;
    setBoxBusy({ id, what: "translate" }); setErr("");
    try {
      const text = await retranslateItem(it, settings, window.api, () => {}, kbRef.current, page.items.map((i) => i.original));
      if (!text) throw new Error("The service returned an empty translation.");
      begin("items");
      patchItem(id, { text, edited: false, history: addRevision(it.history, text, "retranslate") });
      remember([{ src: it.original, to: text }]);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBoxBusy(null); }
  }
  async function redetectBox(id: string) {
    const it = itemOf(id);
    if (!page || !it || boxBusy || scanRunning.current) return;
    setBoxBusy({ id, what: "read" }); setErr("");
    try {
      await ensureFonts();
      const r = await redetectItem(page, it, settings, window.api, () => {}, kbRef.current);
      begin("paint");
      if (settings.autoClean) cleanBox(page, r.source);
      patchItem(id, { original: r.original, source: r.source, text: r.text, edited: false, history: addRevision(it.history, r.text, r.via === "memory" ? "memory" : "redetect") });
      if (r.via !== "memory") remember([{ src: r.original, to: r.text }]);
      rerender();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBoxBusy(null); }
  }
  /** Called when the person leaves the translation field: keeps an earlier-versions entry and teaches the memory. */
  function commitText(id: string) {
    const it = itemOf(id);
    if (!it) return;
    const h = addRevision(it.history, it.text, "edit");
    if (h !== (it.history ?? [])) { patchItem(id, { history: h }); if (it.original && it.text.trim()) remember([{ src: it.original, to: it.text }]); }
  }
  function restoreRevision(id: string, rev: Revision) {
    const it = itemOf(id);
    if (!it) return;
    begin("items");
    patchItem(id, { text: rev.text, edited: true, history: addRevision(it.history, rev.text, "restore") });
    if (it.original && rev.text.trim()) remember([{ src: it.original, to: rev.text }]);
  }
  /** Sound-effect mode: keep the original lettering and show the translation as a small note beside it. */
  /** The Inpaint brush: redraws whatever was painted over, with AI when a Clipdrop key is set (falls back to the built-in method). */
  async function inpaintStroke(maskCanvas: HTMLCanvasElement) {
    if (!page) return;
    const full = maskCanvas.getContext("2d")!.getImageData(0, 0, page.w, page.h).data;
    let x0 = page.w, y0 = page.h, x1 = -1, y1 = -1;
    for (let y = 0; y < page.h; y++) for (let x = 0; x < page.w; x++) if (full[(y * page.w + x) * 4 + 3]! > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return;
    const grow = 2;
    const win = clipBox({ x: x0 - grow, y: y0 - grow, w: x1 - x0 + 1 + 2 * grow, h: y1 - y0 + 1 + 2 * grow }, page.w, page.h);
    let mask: Uint8Array = new Uint8Array(win.w * win.h);
    for (let y = 0; y < win.h; y++) for (let x = 0; x < win.w; x++) if (full[((win.y + y) * page.w + win.x + x) * 4 + 3]! > 40) mask[y * win.w + x] = 1;
    mask = growMask(mask, win.w, win.h, grow); // cover the soft edge of the stroke
    begin("paint");
    const g = page.work.getContext("2d")!;
    let ai = false;
    if (inpaintReady(settings)) {
      setBusy("Redrawing with AI…");
      try { ai = (await aiInpaintWindow(page, page.work, win, mask, settings, window.api)) === "ai"; }
      catch (e) { setNotice(`AI inpainting failed (${e instanceof Error ? e.message : String(e)}). The built-in method was used instead.`); }
      finally { setBusy(""); }
    }
    if (!ai) {
      const d = g.getImageData(0, 0, page.w, page.h);
      redrawMasked(d as unknown as RGBA, win, mask);
      g.putImageData(d, 0, 0);
    }
    rerender();
  }

  function toggleSfx(id: string) {
    const it = itemOf(id);
    if (!page || !it) return;
    begin("paint");
    const n = it.sfx ? disableSfx(page, it, settings.autoClean) : enableSfx(page, it);
    setItems((xs) => xs.map((x) => (x.id === id ? n : x)));
    rerender();
  }
  /** Switches a box between following the bubble outline and filling its plain rectangle. */
  function toggleShape(id: string) {
    const it = itemOf(id);
    if (!page || !it) return;
    begin("items");
    if (it.shape) { patchItem(id, { shape: undefined }); return; }
    const sh = bubbleShape(page.work.getContext("2d")!.getImageData(0, 0, page.w, page.h) as unknown as RGBA, boxArea(it));
    if (!sh) { setErr("This bubble has no clear outline to follow (the background behind the text is busy), so the plain box is used."); return; }
    patchItem(id, { shape: sh });
  }
  function applyStyleToAll(id: string) {
    const src = itemOf(id);
    if (!src) return;
    begin("items");
    const style = { font: src.font, customFont: src.customFont, color: src.color, colorHex: src.colorHex, outline: src.outline, outlineHex: src.outlineHex, outlineWidth: src.outlineWidth, bold: src.bold, italic: src.italic, underline: src.underline, lineHeight: src.lineHeight };
    setItems((xs) => xs.map((it) => { const n = { ...it, ...style }; if (n.autoFit) n.size = fitFontSize(n); return n; }));
  }

  // ---- batch: translate again / read again for many pages ----
  async function batchPage(p: Page, o: BatchOptions, progress: (m: string) => void): Promise<string> {
    if (scanRunning.current) throw new Error("A page is being scanned right now. Try again in a moment.");
    scanRunning.current = true;
    try { return await batchPageInner(p, o, progress); } finally { scanRunning.current = false; }
  }
  async function batchPageInner(p: Page, o: BatchOptions, progress: (m: string) => void): Promise<string> {
    await ensureFonts();
    // a page that was never opened has nothing to re-translate yet, so it gets a full read first
    if (o.mode === "read" || (!p.analyzed && !p.items.length)) {
      const items = await analyzePage(p, settings, window.api, progress, kbRef.current);
      (p.undo as unknown as Snap[]).length = 0;
      p.items = items; p.analyzed = true;
      remember(items.filter((i) => i.original).map((i) => ({ src: i.original, to: i.text })));
      setPages((ps) => [...ps]);
      return items.length ? `${items.length} boxes found` : "No text found";
    }
    const todo = p.items.filter((i) => i.original.trim() && !(o.keepEdited && i.edited));
    if (!p.items.length) return "Skipped: no text boxes on this page";
    if (!todo.length) return "Skipped: nothing to re-translate";
    const res = await translateTexts(todo.map((i) => i.original), settings, window.api, progress, kbRef.current, !o.useMemory, { speakers: todo.map((i) => i.speaker), context: p.items.map((i) => i.original) });
    (p.undo as unknown as Snap[]).push({ items: p.items.map((i) => ({ ...i })) });
    let changed = 0;
    const byId = new Map(todo.map((it, k) => [it.id, res[k]!]));
    p.items = p.items.map((it) => {
      const r = byId.get(it.id);
      const text = r?.text.trim();
      if (!r || !text || text === it.text) return it;
      changed++;
      const n = { ...it, text, edited: false, history: addRevision(it.history, text, "bulk") };
      if (n.autoFit) n.size = fitFontSize(n);
      return n;
    });
    remember(todo.map((it) => ({ src: it.original, to: byId.get(it.id)?.text ?? "" })));
    setPages((ps) => [...ps]);
    return `${changed} of ${todo.length} boxes changed`;
  }

  // ---- script order and export ----
  const reorderItems = (from: string, to: string) => { begin("items"); setItems((xs) => moveItem(xs, from, to)); };
  const nudgeItemBy = (id: string, dir: -1 | 1) => { begin("items"); setItems((xs) => nudgeItem(xs, id, dir)); };
  async function exportScript(kind: "csv" | "txt") {
    if (!pages.length) return;
    const body = kind === "csv" ? scriptToCsv(pages) : scriptToText(pages);
    await window.api.saveFile({ name: `script.${kind}`, data: new TextEncoder().encode(body), filters: [{ name: kind === "csv" ? "Spreadsheet (CSV)" : "Text", extensions: [kind] }] });
  }

  // ---- projects (.ppproj) ----
  const pngOf = (c: HTMLCanvasElement) => new Promise<Uint8Array>((res, rej) => c.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error("Could not encode a page"))), "image/png"));
  async function saveProject() {
    if (!pages.length) return;
    setBusy("Saving project…"); setErr("");
    try {
      const proj = buildProject(pages, pages.findIndex((p) => p.id === curId));
      const zip = new JSZip();
      zip.file("project.json", JSON.stringify(proj));
      for (let i = 0; i < pages.length; i++) {
        zip.file(proj.pages[i]!.orig, await pngOf(pages[i]!.orig));
        zip.file(proj.pages[i]!.work, await pngOf(pages[i]!.work));
      }
      const data = new Uint8Array(await zip.generateAsync({ type: "uint8array", compression: "STORE" }));
      await window.api.saveFile({ name: "project.ppproj", data, filters: [{ name: "PanelPolyglot project", extensions: ["ppproj"] }] });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }
  async function openProject() {
    setErr("");
    try {
      const f = await window.api.openProject();
      if (!f) return;
      if (pages.length && !window.confirm("Replace the pages that are open with this project?")) return;
      setBusy("Opening project…");
      const zip = await JSZip.loadAsync(f.data);
      const meta = zip.file("project.json");
      if (!meta) throw new Error("This file is not a PanelPolyglot project (project.json is missing).");
      const proj = parseProject(await meta.async("string"));
      const canvasOf = async (path: string, w: number, h: number) => {
        const entry = zip.file(path);
        if (!entry) throw new Error(`The project is missing ${path}.`);
        const bmp = await createImageBitmap(new Blob([await entry.async("uint8array") as BlobPart], { type: "image/png" }));
        const c = document.createElement("canvas"); c.width = w || bmp.width; c.height = h || bmp.height;
        c.getContext("2d")!.drawImage(bmp, 0, 0); bmp.close();
        return c;
      };
      const loaded: Page[] = [];
      for (const pp of proj.pages) {
        const orig = await canvasOf(pp.orig, pp.w, pp.h), work = await canvasOf(pp.work, pp.w, pp.h);
        loaded.push({ id: uid(), name: pp.name, w: orig.width, h: orig.height, orig, work, items: pp.items, undo: [], analyzed: pp.analyzed });
      }
      redo.current.clear(); thumbs.current.clear();
      setPages(loaded);
      const cur = loaded[proj.current] ?? loaded[0];
      if (cur) switchTo(cur.id, loaded); else setCurId(null);
      await ensureFonts(); setFontsReady((n) => n + 1);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }

  // ---- saving ----
  const renderPage = renderPageCanvas;
  const blobOf = (c: HTMLCanvasElement) => new Promise<Uint8Array>((res, rej) => c.toBlob(async (b) => (b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error("Could not encode the image"))), `image/${fmt}`, 0.95));
  const ext = fmt === "jpeg" ? "jpg" : fmt;
  async function save() {
    if (!page) return; await ensureFonts();
    const data = await blobOf(renderPage(page));
    const where = await window.api.saveFile({ name: `${page.name}-translated.${ext}`, data, filters: [{ name: fmt.toUpperCase(), extensions: [ext] }] });
    if (where) setErr("");
  }
  async function exportAll() {
    if (!pages.length) return; setBusy("Exporting pages…");
    try {
      await ensureFonts();
      const files = [] as { name: string; data: Uint8Array }[];
      for (let i = 0; i < pages.length; i++) files.push({ name: `${String(i + 1).padStart(3, "0")}.${ext}`, data: await blobOf(renderPage(pages[i]!)) });
      await window.api.saveFolder({ files });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }
  async function exportZip() {
    if (!pages.length) return; setBusy("Building ZIP…");
    try {
      await ensureFonts();
      const zip = new JSZip();
      for (let i = 0; i < pages.length; i++) zip.file(`${i + 1}.${ext}`, await blobOf(renderPage(pages[i]!)));
      const data = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
      await window.api.saveFile({ name: "translated.zip", data, filters: [{ name: "ZIP", extensions: ["zip"] }] });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }

  async function exportPages(kind: "cbz" | "pdf") {
    if (!pages.length) return; setBusy(kind === "pdf" ? "Building PDF…" : "Building CBZ…");
    try {
      await ensureFonts();
      const out: OutPage[] = [];
      const type = kind === "pdf" ? "image/jpeg" : `image/${fmt}`;
      for (const p of pages) out.push({ name: `p.${kind === "pdf" ? "jpg" : ext}`, data: await canvasBytes(renderPage(p), type, 0.93), mime: type, w: p.w, h: p.h });
      const data = kind === "pdf" ? await buildPdf(out) : await buildCbz(out);
      await window.api.saveFile({ name: `translated.${kind}`, data, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(""); }
  }

  // ---- watch a folder ----
  const [showWatch, setShowWatch] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => window.api.onUpdateStatus((u) => { if (u.state === "available" || u.state === "ready") setNotice(describeUpdate(u) + " Open Settings to update."); }), []);
  useEffect(() => { let t: ReturnType<typeof setTimeout>; const off = onFallback((m) => { setNotice(m); clearTimeout(t); t = setTimeout(() => setNotice(""), 15000); }); return () => { off(); clearTimeout(t); }; }, []);
  const [watch, setWatch] = useState<{ running: boolean; inDir: string; outDir: string; log: WatchLog[]; current: string }>({ running: false, inDir: "", outDir: "", log: [], current: "" });
  const live = useRef({ settings, kb });
  live.current = { settings, kb };
  const watchQueue = useRef<{ name: string; data: Uint8Array }[]>([]);
  const watchBusy = useRef(false);
  const addLog = (kind: WatchLog["kind"], text: string) => setWatch((w) => ({ ...w, log: [...w.log, { at: Date.now(), kind, text }].slice(-60) }));
  async function drainWatch() {
    if (watchBusy.current) return;
    watchBusy.current = true;
    try {
      for (let f = watchQueue.current.shift(); f; f = watchQueue.current.shift()) {
        setWatch((w) => ({ ...w, current: f!.name }));
        try {
          const r = await processFile({ name: f.name, data: f.data, mime: "application/octet-stream" }, live.current.settings, window.api, live.current.kb, (m) => setWatch((w) => ({ ...w, current: m })));
          const saved = await window.api.watchSave({ name: r.name, data: r.data });
          remember(r.pairs);
          addLog("done", `${f.name} → ${saved} (${r.boxes} text boxes)`);
        } catch (e) { addLog("error", `${f.name}: ${e instanceof Error ? e.message : String(e)}`); }
      }
    } finally { watchBusy.current = false; setWatch((w) => ({ ...w, current: "" })); }
  }
  useEffect(() => {
    const off1 = window.api.onWatchFile((f) => { addLog("info", `Found ${f.name}`); watchQueue.current.push(f); void drainWatch(); });
    const off2 = window.api.onWatchError((m) => addLog("error", m));
    return () => { off1(); off2(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function startWatch(inDir: string, outDir: string, includeExisting: boolean) {
    try {
      await window.api.watchStart({ inDir, outDir, includeExisting });
      setWatch((w) => ({ ...w, running: true, inDir, outDir, log: [...w.log, { at: Date.now(), kind: "info", text: `Watching ${inDir}` }] }));
    } catch (e) { addLog("error", e instanceof Error ? e.message : String(e)); }
  }
  async function stopWatch() { await window.api.watchStop(); watchQueue.current = []; setWatch((w) => ({ ...w, running: false })); addLog("info", "Stopped watching"); }

  // ---- keyboard ----
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (e.altKey && !e.ctrlKey && !e.metaKey && page) {
      const k = e.key.toLowerCase();
      const idx = page.items.findIndex((i) => i.id === selId);
      if (k === "arrowdown" || k === "arrowup") {
        e.preventDefault();
        if (!page.items.length) return;
        const next = k === "arrowdown" ? (idx + 1) % page.items.length : (idx <= 0 ? page.items.length - 1 : idx - 1);
        setSelId(page.items[next]!.id); setEditingId(null); return;
      }
      if (selId && (k === "t" || dead(e, "t"))) { e.preventDefault(); void retranslateBox(selId); return; }
      if (selId && (k === "r" || dead(e, "r"))) { e.preventDefault(); void redetectBox(selId); return; }
      if (selId && (k === "c" || dead(e, "c"))) { e.preventDefault(); setCompareId(selId); return; }
    }
    if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && !(e.ctrlKey || e.metaKey)) return;
    if (t?.tagName === "TEXTAREA" && (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === "o" && !e.shiftKey) { e.preventDefault(); void openImages(); return; }
    if (mod && k === "s" && e.shiftKey) { e.preventDefault(); void saveProject(); return; }
    if (mod && k === "o" && e.shiftKey) { e.preventDefault(); void openProject(); return; }
    if (mod && k === "s") { e.preventDefault(); void save(); return; }
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redoStep(); return; }
    if (mod || e.altKey) return;
    if (k === "h") setHideUi((v) => !v);
    else if (!page) return;
    else if (k === "v") setTool("select");
    else if (k === "b") setTool("brush");
    else if (k === "e") setTool("eraser");
    else if (k === "i") setTool("inpaint");
    else if (k === "x") setBrushColor((c) => (c === "white" ? "black" : "white"));
    else if (k === "[") setBrushSize((b) => Math.max(1, b - 5));
    else if (k === "]") setBrushSize((b) => Math.min(500, b + 5));
    else if (k === "o") setShowOriginal((v) => !v);
    else if (k === "t") addBox();
    else if ((k === "delete" || k === "backspace") && selId) { e.preventDefault(); deleteItem(selId); }
    else if (k === "escape") { setSelId(null); setEditingId(null); }
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, []);

  const thumb = (p: Page) => {
    let u = thumbs.current.get(p.id);
    if (!u) { const c = document.createElement("canvas"); const k = 160 / Math.max(p.w, p.h); c.width = Math.max(1, p.w * k); c.height = Math.max(1, p.h * k); c.getContext("2d")!.drawImage(p.orig, 0, 0, c.width, c.height); u = c.toDataURL("image/jpeg", 0.7); thumbs.current.set(p.id, u); }
    return u;
  };
  const readerName = settings.ocrProvider === "tesseract" ? "Offline (Tesseract)" : providerById(settings.ocrProvider)?.label ?? settings.ocrProvider;
  const translatorName = ({ mymemory: "MyMemory", ollama: "Ollama (local AI)", opusmt: "Offline (Opus-MT)" } as Record<string, string>)[settings.translateProvider] ?? providerById(settings.translateProvider)?.label ?? settings.translateProvider;
  const painting = tool !== "select";
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "es"}`;
  const TOOLS = [["select", "V", "Select and edit text"], ["brush", "B", "Brush"], ["eraser", "E", "Eraser (paints the original back)"], ["inpaint", "I", "Inpaint brush (redraws what you paint over from its surroundings)"]] as const;

  return (
    <div className="app">
      {hideUi && <button className="hide-btn" onClick={() => setHideUi(false)}>Show panels (H)</button>}
      {!hideUi && (
        <header className="appbar">
          <div className="brand"><span className="seal" aria-hidden="true">訳</span><h1>PanelPolyglot</h1></div>
          <span className="vsep" />
          <button className="btn primary" onClick={openImages} title="Open images, a PDF or a comic archive (Ctrl+O)"><Icon name="open" />Open images</button>
          <button className="btn" onClick={openProject} title="Open a saved project (Ctrl+Shift+O)">Open project</button>
          <button className="btn" disabled={!pages.length || !!busy} onClick={saveProject} title="Save all pages, boxes and history to one file (Ctrl+Shift+S)">Save project</button>
          <span className="vsep" />
          <button className="btn" disabled={!page || !!busy} onClick={() => page && scan(page)} title="Read and translate this page again"><Icon name="rescan" />Re-scan page</button>
          <button className="btn" onClick={() => setShowKb(true)} title="Glossary and translation memory"><Icon name="book" />Glossary</button>
          <button className="btn" disabled={!pages.length || !!busy} onClick={() => setShowBatch(true)} title="Re-run many pages and export"><Icon name="batch" />Batch</button>
          <button className="btn" onClick={() => setShowWatch(true)} title="Translate new files in a folder automatically"><Icon name="scan" />{watch.running ? "Watching…" : "Watch folder"}</button>
          <div className="grow" />
          <label className="inline">Save as
            <select className="field sm" value={fmt} onChange={(e) => setFmt(e.target.value as typeof fmt)}><option value="png">PNG</option><option value="jpeg">JPG</option><option value="webp">WebP</option></select>
          </label>
          <button className="btn" disabled={!page} onClick={save} title="Save image (Ctrl+S)"><Icon name="save" />Save image</button>
          <button className="btn" disabled={pages.length < 2 || !!busy} onClick={exportAll}>Export folder</button>
          <button className="btn" disabled={pages.length < 2 || !!busy} onClick={exportZip}>Export ZIP</button>
          <span className="vsep" />
          <button className="btn icon" onClick={() => setShowSettings(true)} title="Settings" aria-label="Settings"><Icon name="sliders" /></button>
        </header>
      )}

      <div className="work">
        {!hideUi && (
          <nav className="rail" aria-label="Tools">
            {TOOLS.map(([t, key, label]) => (
              <button key={t} className={`tool ${tool === t ? "on" : ""}`} disabled={!page} title={`${label} (${key})`} aria-label={label} aria-pressed={tool === t} onClick={() => setTool(t)}><Icon name={t} /></button>
            ))}
            <span className="hsep" />
            <button className="tool" disabled={!page} title="Add text box (T)" aria-label="Add text box" onClick={addBox}><Icon name="textbox" /></button>
          </nav>
        )}

        {pages.length > 0 && !hideUi && (
          <aside className="pages" aria-label="Pages">
            <div className="head"><span>Pages</span><span className="n">{pages.length}</span></div>
            <div className="pages-list">
              {pages.map((p, i) => (
                <div key={p.id} className={`thumb ${curId === p.id ? "on" : ""}`} draggable onDragStart={() => (dragId.current = p.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => reorder(dragId.current, p.id)} onClick={() => switchTo(p.id)}>
                  <div className="frame">
                    <img src={thumb(p)} alt="" draggable={false} />
                    <span className="no">{i + 1}</span>
                    <button className="x" aria-label={`Remove ${p.name}`} onClick={(e) => { e.stopPropagation(); removePage(p.id); }}>✕</button>
                  </div>
                  <div className="cap">
                    <span className="nm" title={p.name}>{p.name}</span>
                    <span className="ct">{curId === p.id && busy ? "Scanning…" : p.items.length ? count(p.items.length, "box") : p.analyzed ? "No text found" : "Not scanned"}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="foot">Drag to reorder. Exports are numbered 001, 002, 003…</div>
          </aside>
        )}

        <div className="center">
          {page && !hideUi && (
            <div className="optbar">
              <button className="btn icon" onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></button>
              <button className="btn icon" onClick={redoStep} title="Redo (Ctrl+Y)" aria-label="Redo"><Icon name="redo" /></button>
              <span className="vsep" />
              {tool === "select" ? (
                <button className="btn" onClick={recleanAll} title="Wipe the original text under every box again"><Icon name="broom" />Re-clean all text</button>
              ) : (
                <>
                  {tool === "brush" && (
                    <span className="swatches" role="group" aria-label="Brush colour">
                      {(["white", "black"] as const).map((c) => (
                        <button key={c} className={`swatch ${brushColor === c ? "on" : ""}`} aria-label={`${c} brush`} aria-pressed={brushColor === c} style={{ background: c }} onClick={() => setBrushColor(c)} />
                      ))}
                    </span>
                  )}
                  <label className="inline">Size
                    <input type="range" min={2} max={200} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} style={{ width: 150 }} />
                    <input className="field sm" type="number" min={1} max={500} value={brushSize} style={{ width: 64 }} onChange={(e) => setBrushSize(Math.max(1, Number(e.target.value) || 1))} />
                  </label>
                  {tool === "eraser" && <span className="muted">Paints the original picture back.</span>}
                  {tool === "inpaint" && <span className="muted">{inpaintReady(settings) ? "Paint over something and it is redrawn by AI." : "Paint over something and it is redrawn from the area around it."}</span>}
                </>
              )}
              <div className="grow" />
              <button className="btn" aria-pressed={showOriginal} onClick={() => setShowOriginal((v) => !v)} title="Compare with the untouched page (O)"><Icon name="eye" />Original</button>
              <select className="field sm" aria-label="Zoom" value={String(zoom)} onChange={(e) => setZoom(e.target.value === "fit" ? "fit" : Number(e.target.value))}>
                <option value="fit">Fit width</option><option value="0.5">50%</option><option value="1">100%</option><option value="1.5">150%</option><option value="2">200%</option>
              </select>
            </div>
          )}

          <main className="canvas" onPointerDown={() => setSelId(null)}>
            {!page ? (
              <div className="empty">
                <span className="seal" aria-hidden="true">訳</span>
                <h2>Open pages to translate</h2>
                <p>Choose one or more PNG, JPG or WebP pages. Each page is read, cleaned and re-lettered as soon as you open it.</p>
                <button className="btn primary" onClick={openImages}><Icon name="open" />Open images</button>
              </div>
            ) : (
              <div onPointerDown={(e) => e.stopPropagation()} style={{ position: "relative", width: zoom === "fit" ? "100%" : undefined, maxWidth: zoom === "fit" ? 1100 : undefined }}>
                <Stage
                  page={page} zoom={zoom} tool={tool} brushColor={brushColor} brushSize={brushSize} onInpaint={inpaintStroke}
                  selId={selId} editingId={editingId} showOriginal={showOriginal} fontsReady={fontsReady}
                  onSelect={setSelId} onEdit={setEditingId} onPatch={patchItem} onBegin={begin}
                />
                {busy && <div className="busy" role="status"><div className="line" /><div className="msg">{busy}</div></div>}
              </div>
            )}
          </main>
        </div>

        {!hideUi && (
          <TextPanel
            items={page?.items ?? []} selId={selId} err={err}
            onSelect={setSelId} onPatch={patchItem} onSnap={() => begin("items")} onDelete={deleteItem} onReclean={recleanItem} onDismiss={() => setErr("")}
            boxBusy={boxBusy} onRetranslate={retranslateBox} onRedetect={redetectBox} onCommit={commitText} onRestore={restoreRevision} onStyleAll={applyStyleToAll} onToggleShape={toggleShape} onToggleSfx={toggleSfx} onCompare={setCompareId} pageH={page?.h ?? 0} voiceNames={kb.voices.map((v) => v.name).filter(Boolean)} onReorder={reorderItems} onNudge={nudgeItemBy} onExportScript={exportScript}
          />
        )}
      </div>

      {!hideUi && (
        <footer className="statusbar">
          <span className="num">{page ? `${page.w} × ${page.h} px` : "No page open"}</span>
          {page && <span>{page.items.length === 1 ? "1 text box" : `${page.items.length} text boxes`}</span>}
          {busy && <span className="live">{busy}</span>}
          {notice && <span className="live" role="status">{notice}</span>}
          <div className="grow" />
          <span><span className="k">Reader</span>{readerName}</span>
          <span><span className="k">Translator</span>{translatorName}</span>
          <button className="linkbtn" onClick={() => setShowTour(true)}>Tour</button>
          <button className="linkbtn" onClick={() => setShowKeys(true)}>Shortcuts</button>
        </footer>
      )}

      {compareId && page && itemOf(compareId) && (
        <CompareDialog item={itemOf(compareId)!} settings={settings} kb={kb} pageOriginals={page.items.map((i) => i.original)} onClose={() => setCompareId(null)}
          onPick={(text) => { const it = itemOf(compareId)!; begin("items"); patchItem(it.id, { text, edited: false, history: addRevision(it.history, text, "retranslate") }); remember([{ src: it.original, to: text }]); setCompareId(null); }} />
      )}
      {showTour && loaded && <Tour onDone={() => { setShowTour(false); if (!settings.tourDone) { const n = { ...settings, tourDone: true }; setSettings(n); void window.api.saveSettings(n); } }} />}
      {showWatch && <WatchDialog state={watch} onStart={startWatch} onStop={stopWatch} onClose={() => setShowWatch(false)} />}
      {showKb && <KnowledgeDialog kb={kb} onChange={(n) => setKb(() => n)} onClose={() => setShowKb(false)} />}
      {showBatch && <BatchDialog pages={pages} settings={settings} runPage={batchPage} onExportFolder={exportAll} onExportZip={exportZip} onExportCbz={() => exportPages("cbz")} onExportPdf={() => exportPages("pdf")} onClose={() => setShowBatch(false)} />}
      {showSettings && <SettingsDialog settings={settings} onOpenKnowledge={() => { setShowSettings(false); setShowKb(true); }} onClose={() => setShowSettings(false)} onSave={(s) => { setSettings(s); void window.api.saveSettings(s); setShowSettings(false); }} />}
      {showKeys && (
        <div className="modal-bg" onPointerDown={() => setShowKeys(false)}>
          <div className="modal" style={{ width: 460 }} role="dialog" aria-label="Keyboard shortcuts" onPointerDown={(e) => e.stopPropagation()}>
            <h2>Keyboard shortcuts</h2>
            <dl className="keys">
              {([["V", "Select and edit text"], ["B", "Brush"], ["E", "Eraser"], ["X", "Switch brush colour"], ["[ and ]", "Smaller and larger brush"], ["T", "Add a text box"], ["O", "Show or hide the original page"], ["H", "Hide or show the panels"], ["Delete", "Delete the selected box"], ["Ctrl+O / Ctrl+S", "Open images / Save image"], ["Ctrl+Shift+O / Ctrl+Shift+S", "Open project / Save project"], ["Ctrl+Z / Ctrl+Y", "Undo / Redo"], ["Alt+Down / Alt+Up", "Next / previous text box"], ["Alt+T", "Translate the selected box again"], ["Alt+R", "Read the selected box again"], ["Alt+C", "Compare translations for the selected box"], ["Shift while resizing", "Keep proportions"], ["Shift while rotating", "Snap to 15 degrees"]] as const).map(([k, d]) => (
                <div key={k} style={{ display: "contents" }}><dt><kbd>{k}</kbd></dt><dd>{d}</dd></div>
              ))}
            </dl>
            <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}><button className="btn primary" onClick={() => setShowKeys(false)}>Close</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
