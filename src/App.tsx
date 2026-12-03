import JSZip from "jszip";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SettingsDialog } from "./components/SettingsDialog";
import { Stage, type Tool } from "./components/Stage";
import { Icon } from "./components/Icon";
import { TextPanel } from "./components/TextPanel";
import { ensureFonts } from "./lib/fonts";
import { applyTheme, followSystem } from "./lib/theme";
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
  const [showKeys, setShowKeys] = useState(false);
  const [fontsReady, setFontsReady] = useState(0);
  const [, force] = useState(0);
  const redo = useRef<Map<string, Snap[]>>(new Map());
  const dragId = useRef<string | null>(null);
  const thumbs = useRef<Map<string, string>>(new Map());

  const page = pages.find((p) => p.id === curId) ?? null;
  const rerender = () => force((n) => n + 1);

  useEffect(() => { window.api.getSettings().then((s) => setSettings({ ...DEFAULT_SETTINGS, ...s })); ensureFonts().then(() => setFontsReady((n) => n + 1)); }, []);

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
  const readerName = settings.ocrProvider === "tesseract" ? "Offline (Tesseract)" : "OCR.space";
  const translatorName = { deepl: "DeepL", mymemory: "MyMemory", ollama: "Ollama (local AI)", opusmt: "Offline (Opus-MT)" }[settings.translateProvider];
  const painting = tool !== "select";
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "es"}`;
  const TOOLS = [["select", "V", "Select and edit text"], ["brush", "B", "Brush"], ["eraser", "E", "Eraser (paints the original back)"]] as const;

  return (
    <div className="app">
      {hideUi && <button className="hide-btn" onClick={() => setHideUi(false)}>Show panels (H)</button>}
      {!hideUi && (
        <header className="appbar">
          <div className="brand"><span className="seal" aria-hidden="true">訳</span><h1>PanelPolyglot</h1></div>
          <span className="vsep" />
          <button className="btn primary" onClick={openImages} title="Open images (Ctrl+O)"><Icon name="open" />Open images</button>
          <button className="btn" disabled={!page || !!busy} onClick={() => page && scan(page)} title="Read and translate this page again"><Icon name="rescan" />Re-scan page</button>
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
                  page={page} zoom={zoom} tool={tool} brushColor={brushColor} brushSize={brushSize}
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
          />
        )}
      </div>

      {!hideUi && (
        <footer className="statusbar">
          <span className="num">{page ? `${page.w} × ${page.h} px` : "No page open"}</span>
          {page && <span>{page.items.length === 1 ? "1 text box" : `${page.items.length} text boxes`}</span>}
          {busy && <span className="live">{busy}</span>}
          <div className="grow" />
          <span><span className="k">Reader</span>{readerName}</span>
          <span><span className="k">Translator</span>{translatorName}</span>
          <button className="linkbtn" onClick={() => setShowKeys(true)}>Shortcuts</button>
        </footer>
      )}

      {showSettings && <SettingsDialog settings={settings} onClose={() => setShowSettings(false)} onSave={(s) => { setSettings(s); void window.api.saveSettings(s); setShowSettings(false); }} />}
      {showKeys && (
        <div className="modal-bg" onPointerDown={() => setShowKeys(false)}>
          <div className="modal" style={{ width: 460 }} role="dialog" aria-label="Keyboard shortcuts" onPointerDown={(e) => e.stopPropagation()}>
            <h2>Keyboard shortcuts</h2>
            <dl className="keys">
              {([["V", "Select and edit text"], ["B", "Brush"], ["E", "Eraser"], ["X", "Switch brush colour"], ["[ and ]", "Smaller and larger brush"], ["T", "Add a text box"], ["O", "Show or hide the original page"], ["H", "Hide or show the panels"], ["Delete", "Delete the selected box"], ["Ctrl+O / Ctrl+S", "Open images / Save image"], ["Ctrl+Z / Ctrl+Y", "Undo / Redo"], ["Shift while resizing", "Keep proportions"], ["Shift while rotating", "Snap to 15 degrees"]] as const).map(([k, d]) => (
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
