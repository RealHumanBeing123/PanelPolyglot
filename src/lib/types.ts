export interface Box { x: number; y: number; w: number; h: number }

/** A piece of text found by OCR, before grouping. */
export interface OcrLine { text: string; box: Box; orient: "h" | "v" }

/** A group of OCR lines that belong to one speech bubble / caption. */
export interface Region { original: string; box: Box; orient: "h" | "v"; lineHeight: number }

export type Outline = "none" | "white" | "black";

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

export type OcrProvider = "ocrspace" | "tesseract";
export type TranslateProvider = "deepl" | "mymemory" | "ollama" | "opusmt";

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
};
