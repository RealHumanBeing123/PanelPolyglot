import JSZip from "jszip";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SettingsDialog } from "./components/SettingsDialog";
import { Stage, type Tool } from "./components/Stage";
import { TextPanel } from "./components/TextPanel";
import { ensureFonts } from "./lib/fonts";
import { analyzePage, cleanBox, resetWork, uid } from "./lib/pipeline";
import { drawItem, fitFontSize } from "./lib/render";
import { DEFAULT_SETTINGS, type Page, type Settings, type TextItem } from "./lib/types";

type Snap = { items: TextItem[]; paint?: ImageData };
const numOf = (n: string) => { const m = n.match(/\d+/); return m ? parseInt(m[0], 10) : null; };
const sortPages = (ps: Page[]) => [...ps].sort((a, b) => {
  const na = numOf(a.name), nb = numOf(b.name);
  if (na !== null && nb !== null) return na - nb || a.name.localeCompare(b.name);
  return na !== null ? -1 : nb !== null ? 1 : a.name.localeCompare(b.name);
});

async function loadPage(name: string, data: Uint8Array, mime: string): Promise<Page> {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`Could not open ${name}`)); i.src = url; });
  const mk = () => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; return c; };
  const orig = mk(), work = mk();
  orig.getContext("2d")!.drawImage(img, 0, 0);
  work.getContext("2d")!.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  return { id: uid(), name: name.replace(/\.[^.]+$/, ""), w: img.naturalWidth, h: img.naturalHeight, orig, work, items: [], undo: [], analyzed: false };
}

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
  const [fontsReady, setFontsReady] = useState(0);
  const [, force] = useState(0);
  const redo = useRef<Map<string, Snap[]>>(new Map());
  const dragId = useRef<string | null>(null);
  const thumbs = useRef<Map<string, string>>(new Map());

  const page = pages.find((p) => p.id === curId) ?? null;
  const rerender = () => force((n) => n + 1);

  useEffect(() => { window.api.getSettings().then((s) => setSettings({ ...DEFAULT_SETTINGS, ...s })); ensureFonts().then(() => setFontsReady((n) => n + 1)); }, []);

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
        const sizeAffecting = ["text", "font", "w", "h", "bold", "italic", "autoFit", "outline", "outlineWidth"].some((k) => k in patch);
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
      for (const f of files) news.push(await loadPage(f.name, f.data, f.mime));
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
      const items = await analyzePage(p, settings, window.api, setBusy);
      (p.undo as unknown as Snap[]).length = 0;
      p.items = items; p.analyzed = true;
      setPages((ps) => [...ps]);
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

  // ---- saving ----
  function renderPage(p: Page): HTMLCanvasElement {
    const c = document.createElement("canvas"); c.width = p.w; c.height = p.h;
    const g = c.getContext("2d")!; g.drawImage(p.work, 0, 0);
    for (const it of p.items) drawItem(g, it);
    return c;
  }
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

  // ---- keyboard ----
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) && !(e.ctrlKey || e.metaKey)) return;
    if (t?.tagName === "TEXTAREA" && (e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === "o") { e.preventDefault(); void openImages(); return; }
    if (mod && k === "s") { e.preventDefault(); void save(); return; }
    if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redoStep(); return; }
    if (mod || e.altKey) return;
    if (k === "h") setHideUi((v) => !v);
    else if (!page) return;
    else if (k === "v") setTool("select");
    else if (k === "b") setTool("brush");
    else if (k === "e") setTool("eraser");
    else if (k === "x") setBrushColor((c) => (c === "white" ? "black" : "white"));
    else if (k === "[") setBrushSize((b) => Math.max(1, b - 5));
    else if (k === "]") setBrushSize((b) => Math.min(500, b + 5));
    else if (k === "o") setShowOriginal((v) => !v);
    else if ((k === "delete" || k === "backspace") && selId) { e.preventDefault(); deleteItem(selId); }
    else if (k === "escape") { setSelId(null); setEditingId(null); }
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, []);

  const thumb = (p: Page) => {
    let u = thumbs.current.get(p.id);
    if (!u) { const c = document.createElement("canvas"); const k = 160 / Math.max(p.w, p.h); c.width = Math.max(1, p.w * k); c.height = Math.max(1, p.h * k); c.getContext("2d")!.drawImage(p.orig, 0, 0, c.width, c.height); u = c.toDataURL("image/jpeg", 0.7); thumbs.current.set(p.id, u); }
    return u;
  };
  const badge = useMemo(() => `${settings.ocrProvider === "tesseract" ? "Offline OCR" : "OCR.space"} · ${{ deepl: "DeepL", mymemory: "MyMemory", ollama: "Local AI", opusmt: "Offline translator" }[settings.translateProvider]}`, [settings]);
  const painting = tool !== "select";

  return (
    <div className="app">
      {hideUi && <button className="hide-btn" onClick={() => setHideUi(false)}>Show menus (H)</button>}
      {!hideUi && (
        <header className="row header">
          <h1 className="title">PanelPolyglot</h1>
          <span className="badge">{badge}</span>
          <div className="row spacer">
            <button className="btn" onClick={openImages}>Open images</button>
            <button className="btn secondary" disabled={!page || !!busy} onClick={() => page && scan(page)}>Re-scan</button>
            <button className="btn secondary" disabled={!page} onClick={addBox}>Add text box</button>
            <select className="field" value={fmt} onChange={(e) => setFmt(e.target.value as typeof fmt)} aria-label="Save format"><option value="png">.png</option><option value="jpeg">.jpg</option><option value="webp">.webp</option></select>
            <button className="btn secondary" disabled={!page} onClick={save}>Save image</button>
            <button className="btn secondary" disabled={pages.length < 2 || !!busy} onClick={exportAll}>Export all (folder)</button>
            <button className="btn secondary" disabled={pages.length < 2 || !!busy} onClick={exportZip}>ZIP</button>
            <button className="btn secondary" onClick={() => setShowSettings(true)}>Settings</button>
          </div>
        </header>
      )}

      {page && !hideUi && (
        <div className="row toolbar">
          {(["select", "brush", "eraser"] as Tool[]).map((t) => (
            <button key={t} className={`btn sm ${tool === t ? "" : "secondary"}`} onClick={() => setTool(t)}>{t === "select" ? "Select / Edit text" : t === "brush" ? "Brush" : "Eraser (restore)"}</button>
          ))}
          <span className="sep" /><span className="muted">Colour</span>
          {(["white", "black"] as const).map((c) => (
            <button key={c} aria-label={`${c} brush`} className={`swatch ${brushColor === c ? "on" : ""}`} style={{ background: c }} onClick={() => { setBrushColor(c); setTool("brush"); }} />
          ))}
          <label className="row muted" style={{ gap: 8 }}>Size
            <input type="range" min={2} max={200} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} style={{ width: 140 }} />
            <input className="field sm" type="number" min={1} max={500} value={brushSize} style={{ width: 64 }} onChange={(e) => setBrushSize(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <button className="btn sm secondary" onClick={undo}>Undo</button>
          <button className="btn sm secondary" onClick={redoStep}>Redo</button>
          <button className="btn sm secondary" onClick={recleanAll} title="Wipe the original text under every box again">Re-clean all</button>
          <span className="sep" />
          <button className={`btn sm ${showOriginal ? "" : "secondary"}`} onClick={() => setShowOriginal((v) => !v)} title="Hold O to compare">Show original</button>
          <select className="field sm" value={String(zoom)} onChange={(e) => setZoom(e.target.value === "fit" ? "fit" : Number(e.target.value))}>
            <option value="fit">Fit width</option><option value="0.5">50%</option><option value="1">100%</option><option value="1.5">150%</option><option value="2">200%</option>
          </select>
          <span className="spacer muted" style={{ fontSize: 12 }} title="Ctrl+O open · Ctrl+S save · Ctrl+Z / Ctrl+Y undo / redo · Delete removes the selected box">Keys: V select · B brush · E eraser · X colour · [ ] size · O original · H hide menus</span>
        </div>
      )}

      <div className="body">
        {pages.length > 0 && !hideUi && (
          <aside className="pages">
            <div className="panel-title">Pages ({pages.length})</div>
            <div className="pages-list">
              {pages.map((p, i) => (
                <div key={p.id} className={`page-card ${curId === p.id ? "on" : ""}`} draggable onDragStart={() => (dragId.current = p.id)} onDragOver={(e) => e.preventDefault()} onDrop={() => reorder(dragId.current, p.id)} onClick={() => switchTo(p.id)}>
                  <div className="meta"><span>#{i + 1}</span><button className="link" aria-label={`Remove ${p.name}`} onClick={(e) => { e.stopPropagation(); removePage(p.id); }}>✕</button></div>
                  <img src={thumb(p)} alt={p.name} draggable={false} />
                  <div className="name" title={p.name}>{p.name}</div>
                </div>
              ))}
            </div>
            <div className="footnote">Drag to reorder. Exports are numbered 001, 002, 003…</div>
          </aside>
        )}

        <main className="main" onPointerDown={() => { setSelId(null); }}>
          {!page ? (
            <button className="drop" onClick={openImages}>
              <div className="big">Open an image</div>
              <div style={{ marginTop: 8, fontSize: 14 }}>Text is read, translated to English, wiped from the picture and re-lettered.</div>
            </button>
          ) : (
            <div onPointerDown={(e) => e.stopPropagation()} style={{ position: "relative", width: zoom === "fit" ? "100%" : undefined, maxWidth: zoom === "fit" ? 1100 : undefined, flexShrink: 0 }}>
              <Stage
                page={page} zoom={zoom} tool={tool} brushColor={brushColor} brushSize={brushSize}
                selId={selId} editingId={editingId} showOriginal={showOriginal} fontsReady={fontsReady}
                onSelect={setSelId} onEdit={setEditingId} onPatch={patchItem} onBegin={begin}
              />
              {busy && <div className="busy"><span>{busy}</span></div>}
            </div>
          )}
        </main>

        {!hideUi && (
          <TextPanel
            items={page?.items ?? []} selId={selId} err={err}
            onSelect={setSelId} onPatch={patchItem} onSnap={() => begin("items")} onDelete={deleteItem} onReclean={recleanItem}
          />
        )}
      </div>

      {showSettings && <SettingsDialog settings={settings} onClose={() => setShowSettings(false)} onSave={(s) => { setSettings(s); void window.api.saveSettings(s); setShowSettings(false); }} />}
      {painting && null}
    </div>
  );
}
