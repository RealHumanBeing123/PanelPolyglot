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


## Screenshots

<img width="1920" height="1049" alt="PP1" src="https://github.com/user-attachments/assets/81c8f24c-7a1b-4792-a22d-01626faadadf" />

<img width="475" height="538" alt="pp2" src="https://github.com/user-attachments/assets/d6b166b2-e498-4893-880e-cea8af494278" />

<img width="847" height="832" alt="pp3" src="https://github.com/user-attachments/assets/d46da371-4e9d-4cfa-a1cb-4f31d834533d" />

## Run it
```
npm install
npm run dev          # development
npm run dist         # Windows installer + portable exe in /release
```
For the offline edition run `npm run fetch-models` (internet, once; add language codes like `jpn kor` to limit it) *before* `npm run dist`, so the models are bundled. The GitHub workflow builds both editions on Windows (Actions -> Build Windows app).

Settings are stored per user; API keys are encrypted with Windows' own secure storage.

A table showing my personal ratings of the 5 different vibecoded projects using this exact same premise on a scale of 1 to 5. 1 being the worst and 5 as the best. 

|               | [Bubble Translator (Lovable)](https://bubble-ink-translator.lovable.app)   | [InkShift (Bolt)](https://github.com/RealHumanBeing123/InkShift/) | [ReLetter (Base44)](https://reletter.base44.app)         |  Manga TransLation (QwenCode) | [PanelMend (Codex)](https://github.com/RealHumanBeing123/PanelMend/) | [PanelPolyglot (Claude)](https://github.com/RealHumanBeing123/PanelPolyglot) |
| :------------:|:-------------------:| :-------:|:----------------:|:------------------:|:------------------:|:------------------:|
| UI looks      | 4                   |    5     |        5         | 1                  | 5                  | 4                  |
| OCR detection | 5                   |    5     |        4         | 1                  | 5                  | 5                  |
| Text extraction | 5                 |    5     |        3         | 1                  | 5                  | 5                  |
| Translation   | 3                   |    4     |        2         | 1                  | 3                  | 3                  |
| Text editing  | 5                   |    5     |        4         | 1                  | 4                  | 5                  |
| Cleaning      | 4                   |    4     |        3         | 1                  | 5                  | 5                  |
| File formats  | 5                   |    5     |         5        | 5                  | 5                  | 5                  |
| Ease of use   | 5                   |    3     |         5        | 1                  | 4                  | 5                  |
| Misc Features | 3                   |    4     |         5        | 1                  | 2                  | 4                  |
| Set up        | 4                   |    4     |         5        | 1                  | 5                  | 4                  |
|Total          | 43/50               |   44/50  |       41/50      |     14/50          |  43/50             | 45/50              |

## Notes
- OCR.space's free tier limits image size (1 MB); tall pages are automatically cut into overlapping tiles.
- Shortcuts: V select · B brush · E eraser · X colour · [ ] size · O original · H hide menus · Ctrl+O/S/Z/Y.
