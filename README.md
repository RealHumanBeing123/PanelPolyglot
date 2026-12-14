# PanelPolyglot

Windows app that reads the text in a manga / comic / webtoon page, **wipes the original text out of the picture**, translates it, and re-letters it inside the bubbles. UI follows Bubble Ink Translator and Reletter.

## What it does
- **Reads text horizontally and vertically.** Online with OCR.space, or offline with Tesseract (its vertical Japanese/Korean/Chinese models, each column read separately, right to left).
- **Cleans the page.** Flat bubbles are painted with the bubble colour; busy or screentone backgrounds are rebuilt from the surroundings. Per-box *Re-clean*, plus Brush / Eraser (the eraser restores the original pixels).
- **Fits text to the bubble.** The box grows to the bubble outline, the font size is chosen to fill it.
- **Word-style text boxes.** Drag to move; 8 handles (sides and corners) to resize, Shift keeps proportions; round handle to rotate (Shift snaps to 15°); double-click to type on the image.
- **Styling.** 15 mood fonts (picked automatically from the wording, punctuation and lettering size), size, fit-to-box, bold / italic / underline, black or white text, black or white outline with adjustable thickness.
- Light, Dark or "Match Windows" theme (Settings → Appearance).
- **Per-box tools.** *Translate again* and *Read again* on any text box (no need to re-scan the page), an *Earlier versions* list to restore a previous wording, custom text and outline colours, any installed font, line spacing, and *Apply style to all boxes*.
- **Glossary and translation memory.** A list of fixed translations (`ルフィ → Luffy`) is applied to every translation service; repeated text (sound effects, names) is filled in from memory across pages. Both are saved on your computer.
- **Batch.** Re-run *Translate again* or *Read and translate again* on many pages with a progress list, then export.
- Multi-page: reorder, save one page, export a folder or a ZIP. Undo/redo, Show original (O).

## Reading and translating services
Pick them in Settings. Each online service uses **your own** account key (saved encrypted with Windows), and a small meter beside the service shows this month's usage against its free allowance. DeepL's meter is read live from DeepL; the others are counted by the app, so treat them as a guide. **Use demo key** fills a simulated key so you can try any service without an account (nothing is sent over the internet; replies are made-up samples).

| Reading (OCR) | Needs | Says where the text is |
|---|---|---|
| Tesseract (offline) | `npm run fetch-models` once | yes |
| OCR.space | free key | yes |
| Google Cloud Vision | API key | yes |
| Azure AI Document Intelligence | endpoint + key | yes |
| Amazon Textract | access key, secret, region (no Japanese/Korean/Chinese) | yes |
| Google Document AI | service-account JSON + processor | yes |
| Nanonets | API key | yes |
| LlamaParse, Mistral OCR, ABBYY Vantage | key (ABBYY: tenant URL, login, skill) | no: the app finds each bubble and sends it separately |

| Translating | Needs |
|---|---|
| DeepL | free key (ends in `:fx`) |
| Google Cloud Translation | API key |
| Microsoft Azure Translator | key (+ region) |
| Amazon Translate | access key, secret, region |
| Lara / ModernMT | API key |
| Lara (direct API) | access key id + secret |
| Cohere Command A Translate | API key |
| LibreTranslate | server address (+ key) |
| MyMemory | nothing (free, limited per day) |
| Ollama (local AI) | install Ollama, `ollama pull qwen2.5:7b`; best offline quality, also picks the font mood |
| Opus-MT (offline) | `npm run fetch-models` once |

Services marked "not yet tried against a live account" in Settings (LlamaParse, Document AI, Mistral OCR, ABBYY, Nanonets, ModernMT, Cohere) are written from the providers' documentation and tested against mocked replies only.

## Keyboard shortcuts
V select tool 

B brush (drawing tool)

E eraser

X switches the brush between black and white

] makes the brush 5 smaller, and [ makes it 5 larger.

Ctrl+Z undoes the last brush stroke, ctrl+y redoes it.

Delete/Backspace removes the selected text box.

Ctrl+O opens an image, Ctrl+S saves it.

## Screenshots

<img width="1920" height="1050" alt="pp1" src="https://github.com/user-attachments/assets/245c1b20-f8d2-4432-b01d-1a47790d4a74" />

<img width="480" height="599" alt="pp2" src="https://github.com/user-attachments/assets/ae6f5c17-633e-4726-812d-54eed592457b" />

<img width="257" height="445" alt="pp3" src="https://github.com/user-attachments/assets/171e13b9-d764-4d45-8db3-6f7c5f70c123" />

<img width="333" height="368" alt="pp4" src="https://github.com/user-attachments/assets/30e8c71a-8602-4209-9bd1-9481812f0933" />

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
| Translation   | 3                   |    4     |        2         | 1                  | 3                  | 4                  |
| Text editing  | 5                   |    5     |        4         | 1                  | 4                  | 5                  |
| Cleaning      | 4                   |    4     |        3         | 1                  | 5                  | 5                  |
| File formats  | 5                   |    5     |         5        | 1                  | 5                  | 5                  |
| Ease of use   | 5                   |    3     |         5        | 1                  | 4                  | 5                  |
| Misc Features | 3                   |    3     |         3        | 1                  | 2                  | 5                  |
| Set up        | 4                   |    4     |         5        | 1                  | 5                  | 4                  |
|Total          | 43/50               |   42/50  |       39/50      |     10/50          |  43/50             | 47/50              |

## Notes
- OCR.space's free tier limits image size (1 MB); tall pages are automatically cut into overlapping tiles.
- Shortcuts: V select · B brush · E eraser · I inpaint brush · X colour · [ ] size · O original · H hide menus · Ctrl+O/S/Z/Y.
- More shortcuts: Alt+Down / Alt+Up next or previous box · Alt+T translate again · Alt+R read again · Alt+C compare · Ctrl+Shift+S / Ctrl+Shift+O save / open a project.

## More features
- **Projects** (`.ppproj`): save and reopen your work with every page, text box, edit and history.
- **Script view**: drag lines to change reading order; export the script as CSV or TXT.
- **Bubble outline fitting**, **sound-effect mode** (keep the original lettering and add a small translated note), **curved, slanted and vertically stacked text**, **layers** (hide / lock boxes), **eyedropper**.
- **Context and character voices**: AI translators (Cohere, local AI) can be sent the whole page and a per-speaker style note.
- **Compare**: translate one box with two services and keep the better one. **Spell check** underlines and **readability warnings** for text that shrank a lot.
- **Open** images, PDFs, CBZ and CBR; **export** a folder, ZIP, CBZ or PDF; **Watch folder** translates new files automatically.
- **Batch** shows a cost estimate first; **backup services** take over when one fails or runs out; **Test my setup** checks every key; optional **AI inpainting** (Clipdrop) for text over artwork.
- **Updates**: the installed app can check GitHub releases (Settings -> Updates). The portable build cannot update itself.
- **Inpaint brush** (I): paint over anything (a leftover letter, a watermark) and it is redrawn from the area around it, or by AI when a Clipdrop key is set. Cleaning after a scan now leaves bubble borders and neighbouring artwork alone; the Eraser puts back anything it still removed.
