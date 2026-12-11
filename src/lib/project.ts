// The ".ppproj" project file: a ZIP holding project.json (boxes, text, styles, history) and, for every page,
// the untouched picture and the cleaned picture. Opening it puts you exactly where you stopped.
import type { TextItem } from "./types";

export const PROJECT_VERSION = 1;
export interface ProjectPage { name: string; w: number; h: number; analyzed: boolean; items: TextItem[]; orig: string; work: string }
export interface ProjectFile { app: "PanelPolyglot"; version: number; savedAt: number; current: number; pages: ProjectPage[] }

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const bool = (v: unknown, d = false) => (typeof v === "boolean" ? v : d);
const box = (v: any) => ({ x: num(v?.x, 0), y: num(v?.y, 0), w: num(v?.w, 0), h: num(v?.h, 0) });

/** Rebuilds one text box from saved data, filling in anything an older or damaged file is missing. */
export function cleanItem(r: any, i = 0): TextItem {
  const it: TextItem = {
    id: str(r?.id, `box${i}`) || `box${i}`,
    original: str(r?.original), text: str(r?.text),
    cx: num(r?.cx, 0), cy: num(r?.cy, 0), w: Math.max(4, num(r?.w, 100)), h: Math.max(4, num(r?.h, 40)), rot: num(r?.rot, 0),
    font: str(r?.font, "neutral"), size: Math.max(6, num(r?.size, 20)), autoFit: bool(r?.autoFit, true),
    color: r?.color === "white" ? "white" : "black",
    outline: r?.outline === "white" || r?.outline === "black" ? r.outline : "none",
    outlineWidth: num(r?.outlineWidth, 0.16),
    bold: bool(r?.bold), italic: bool(r?.italic), underline: bool(r?.underline),
    source: box(r?.source),
  };
  if (typeof r?.colorHex === "string") it.colorHex = r.colorHex;
  if (typeof r?.outlineHex === "string") it.outlineHex = r.outlineHex;
  if (typeof r?.curve === "number" && r.curve) it.curve = r.curve;
  if (typeof r?.skew === "number" && r.skew) it.skew = r.skew;
  if (r?.hidden === true) it.hidden = true;
  if (r?.locked === true) it.locked = true;
  if (r?.vertical === true) it.vertical = true;
  if (typeof r?.lineHeight === "number") it.lineHeight = r.lineHeight;
  if (typeof r?.customFont === "string" && r.customFont) it.customFont = r.customFont;
  const sh = r?.shape;
  if (sh && Array.isArray(sh.left) && Array.isArray(sh.right) && sh.left.length === sh.right.length && sh.left.length > 0 && sh.left.every(Number.isFinite) && sh.right.every(Number.isFinite)) it.shape = { y0: num(sh.y0, 0), step: Math.max(1, num(sh.step, 2)), left: sh.left, right: sh.right };
  if (typeof r?.speaker === "string" && r.speaker.trim()) it.speaker = r.speaker.trim();
  if (r?.sfx === true) it.sfx = true;
  if (r?.sfxPrev && typeof r.sfxPrev === "object") it.sfxPrev = { cx: num(r.sfxPrev.cx, it.cx), cy: num(r.sfxPrev.cy, it.cy), w: num(r.sfxPrev.w, it.w), h: num(r.sfxPrev.h, it.h), rot: num(r.sfxPrev.rot, 0) };
  if (typeof r?.edited === "boolean") it.edited = r.edited;
  if (Array.isArray(r?.history)) it.history = r.history.filter((h: any) => typeof h?.text === "string").map((h: any) => ({ text: h.text, at: num(h.at, 0), via: h.via ?? "edit" }));
  return it;
}

export function buildProject(pages: { name: string; w: number; h: number; analyzed: boolean; items: TextItem[] }[], current: number): ProjectFile {
  return {
    app: "PanelPolyglot", version: PROJECT_VERSION, savedAt: Date.now(), current: Math.max(0, current),
    pages: pages.map((p, i) => ({ name: p.name, w: p.w, h: p.h, analyzed: p.analyzed, items: p.items, orig: `pages/${i + 1}-original.png`, work: `pages/${i + 1}-cleaned.png` })),
  };
}

/** Reads project.json text. Throws a plain-language Error when the file is not a usable project. */
export function parseProject(text: string): ProjectFile {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error("This file is not a PanelPolyglot project (project.json could not be read)."); }
  if (raw?.app !== "PanelPolyglot" || !Array.isArray(raw.pages)) throw new Error("This file is not a PanelPolyglot project.");
  if (num(raw.version, 0) > PROJECT_VERSION) throw new Error("This project was saved by a newer version of PanelPolyglot. Update the app to open it.");
  const pages: ProjectPage[] = raw.pages.map((p: any, n: number) => {
    if (typeof p?.orig !== "string" || typeof p?.work !== "string") throw new Error(`Page ${n + 1} in the project has no pictures.`);
    return { name: str(p.name, `page ${n + 1}`), w: num(p.w, 0), h: num(p.h, 0), analyzed: bool(p.analyzed, true), orig: p.orig, work: p.work, items: Array.isArray(p.items) ? p.items.map(cleanItem) : [] };
  });
  return { app: "PanelPolyglot", version: PROJECT_VERSION, savedAt: num(raw.savedAt, 0), current: Math.min(Math.max(0, num(raw.current, 0)), Math.max(0, pages.length - 1)), pages };
}
