import type { Shape } from "./shape";

export interface Box { x: number; y: number; w: number; h: number }

/** A piece of text found by OCR, before grouping. */
export interface OcrLine { text: string; box: Box; orient: "h" | "v" }

/** A group of OCR lines that belong to one speech bubble / caption. */
export interface Region { original: string; box: Box; orient: "h" | "v"; lineHeight: number }

export type Outline = "none" | "white" | "black";

/** One saved version of a box's translation, so an earlier wording can be brought back. */
export interface Revision { text: string; at: number; via: "scan" | "edit" | "retranslate" | "redetect" | "memory" | "restore" | "bulk" }

export interface TextItem {
  id: string;
  original: string;
  text: string;
  /** centre, size (image pixels) and rotation (degrees) of the text box */
  cx: number; cy: number; w: number; h: number; rot: number;
  font: string;      // key into FONTS
  size: number;      // font size in image pixels
  autoFit: boolean;
  color: "black" | "white";
  outline: Outline;
  outlineWidth: number; // outline thickness as a fraction of font size
  bold: boolean; italic: boolean; underline: boolean;
  /** Optional per-box styling. Empty means "use the simple choices above". */
  colorHex?: string;        // custom text colour, e.g. "#ff3355"
  outlineHex?: string;      // custom outline colour
  lineHeight?: number;      // 0.9 .. 1.8 (default 1.15)
  customFont?: string;      // name of any font installed on this computer; overrides `font`
  /** true once the person typed in the translation (bulk re-translate can leave these alone) */
  edited?: boolean;
  history?: Revision[];
  /** how wide the speech bubble is at each height; text then follows its outline (dropped when the box is moved or resized by hand) */
  shape?: Shape;
  /** Sound effect: the original lettering is kept and this box is a small note beside it. */
  /** who says this line (used by AI translators together with the character notes) */
  speaker?: string;
  /** layers: hidden boxes are not shown or exported; locked boxes cannot be moved or resized on the page */
  hidden?: boolean;
  locked?: boolean;
  /** bend the text along an arc, -100 (valley) .. 100 (arch) */
  curve?: number;
  /** slant the text sideways, -40 .. 40 degrees */
  skew?: number;
  /** stack the letters top to bottom, columns read right to left */
  vertical?: boolean;
  sfx?: boolean;
  /** where the box was before it became a note, so turning the mode off puts it back */
  sfxPrev?: { cx: number; cy: number; w: number; h: number; rot: number };
  /** where the original text was (used by the cleaner) */
  source: Box;
}

export interface Page {
  id: string;
  name: string;
  w: number; h: number;
  orig: HTMLCanvasElement;   // untouched pixels
  work: HTMLCanvasElement;   // cleaned + hand-painted pixels
  items: TextItem[];
  undo: ImageData[];
  analyzed: boolean;
}

/** "tesseract" (offline) or the id of an online service from providers.ts. */
export type OcrProvider = string;
/** "mymemory", "ollama", "opusmt" or the id of an online service from providers.ts. */
export type TranslateProvider = string;

export interface Settings {
  ocrProvider: OcrProvider;
  ocrSpaceKey: string;
  ocrEngine: "1" | "2" | "3";
  sourceLang: "jpn" | "kor" | "chs" | "cht" | "eng" | "auto";
  tileHeight: number;
  translateProvider: TranslateProvider;
  deeplKey: string;
  targetLang: string; // "EN"
  ollamaUrl: string;
  ollamaModel: string;
  myMemoryEmail: string;
  autoClean: boolean;
  theme: "light" | "dark" | "system";
  /** Credentials of the online services, one object per service id (OCR.space and DeepL keep their own fields above). */
  creds: Record<string, Record<string, string>>;
  /** Reuse earlier translations of the same text (translation memory). */
  useMemory: boolean;
  /** treat short katakana lines (ドーン！) as sound effects when scanning */
  sfxAuto: boolean;
  /** send the other lines of the page to AI translators (Ollama, Cohere) as context */
  contextAware: boolean;
  /** a second service to continue with when the chosen one fails or runs out ("" = none) */
  /** how text over artwork is removed: the built-in method, or an AI inpainting service */
  inpaint: "classic" | "clipdrop";
  /** the first-run tour has been shown */
  tourDone: boolean;
  /** look for a new version when the app starts */
  autoUpdate: boolean;
  fallbackOcr: string;
  fallbackTranslate: string;
}

export const DEFAULT_SETTINGS: Settings = {
  ocrProvider: "ocrspace",
  ocrSpaceKey: "",
  ocrEngine: "2",
  sourceLang: "jpn",
  tileHeight: 2400,
  translateProvider: "mymemory",
  deeplKey: "",
  targetLang: "EN",
  ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "qwen2.5:7b",
  myMemoryEmail: "",
  autoClean: true,
  theme: "light",
  creds: {},
  useMemory: true,
  sfxAuto: false,
  contextAware: true,
  inpaint: "classic",
  tourDone: false,
  autoUpdate: true,
  fallbackOcr: "",
  fallbackTranslate: "",
};
