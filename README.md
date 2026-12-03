# PanelPolyglot

Windows app that reads the text in a manga / comic / webtoon page, **wipes the original text out of the picture**, translates it, and re-letters it inside the bubbles. UI follows Bubble Ink Translator and Reletter.

## What it does
- **Reads text horizontally and vertically.** Online with OCR.space, or offline with Tesseract (its vertical Japanese/Korean/Chinese models, each column read separately, right to left).
- **Cleans the page.** Flat bubbles are painted with the bubble colour; busy or screentone backgrounds are rebuilt from the surroundings. Per-box *Re-clean*, plus Brush / Eraser (the eraser restores the original pixels).
- **Fits text to the bubble.** The box grows to the bubble outline, the font size is chosen to fill it.
- **Word-style text boxes.** Drag to move; 8 handles (sides and corners) to resize, Shift keeps proportions; round handle to rotate (Shift snaps to 15°); double-click to type on the image.
- **Styling.** 15 mood fonts (picked automatically from the wording, punctuation and lettering size), size, fit-to-box, bold / italic / underline, black or white text, black or white outline with adjustable thickness.
- Multi-page: reorder, save one page, export a folder or a ZIP. Undo/redo, Show original (O).

## Translators
| Choice | Needs |
|---|---|
| DeepL API | free key (ends in `:fx`) |
| MyMemory | nothing (free, limited per day) |
| Ollama (local AI) | install Ollama, `ollama pull qwen2.5:7b`; best offline quality, also picks the font mood |
| Opus-MT (offline) | `npm run fetch-models` once |

## Run it
```
npm install
npm run dev          # development
npm run dist         # Windows installer + portable exe in /release
```
For the offline edition run `npm run fetch-models` (internet, once; add language codes like `jpn kor` to limit it) *before* `npm run dist`, so the models are bundled. The GitHub workflow builds both editions on Windows (Actions -> Build Windows app).

Settings are stored per user; API keys are encrypted with Windows' own secure storage.

## Notes
- OCR.space's free tier limits image size (1 MB); tall pages are automatically cut into overlapping tiles.
- Shortcuts: V select · B brush · E eraser · X colour · [ ] size · O original · H hide menus · Ctrl+O/S/Z/Y.
