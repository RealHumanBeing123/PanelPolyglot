// Optional AI inpainting for text that sits on artwork. The built-in cleaner has already run; for the busy areas
// it could not simply repaint with a flat colour, the picture is sent to an inpainting service instead.
// If anything goes wrong the built-in result stays, so a failure never leaves a page worse than before.
import type { CleanResult } from "./cleaner";
import { notify } from "./fallback";
import type { Api } from "./ocrspace";
import { credsFor, isDemoCreds } from "./providers";
import type { Box, Page, Settings } from "./types";

const mk = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const b64 = (c: HTMLCanvasElement) => c.toDataURL("image/png").split(",")[1]!;

export const inpaintReady = (s: Settings) => s.inpaint === "clipdrop" && Object.values(credsFor(s, "clipdrop")).some((v) => v.trim());

/** Which of the cleaned regions are worth sending: text found over a busy (not flat) background. */
export const needsAi = (r: CleanResult | null | undefined): r is CleanResult & { win: Box; mask: Uint8Array } => !!r && !r.flat && !!r.win && !!r.mask && r.coverage > 0;

/**
 * Sends one window of `source` plus a mask (1 = redraw, relative to `win`) to the AI service and paints the answer into page.work
 * (only where the mask is set). Throws if the service fails. With a demo key nothing is sent back and nothing changes.
 */
export async function aiInpaintWindow(page: Page, source: CanvasImageSource, win: Box, mask: Uint8Array, s: Settings, api: Api, margin = 24): Promise<"ai" | "demo"> {
  const creds = credsFor(s, "clipdrop");
  const demo = isDemoCreds(creds);
  const g = page.work.getContext("2d")!;
  const x = Math.max(0, win.x - margin), y = Math.max(0, win.y - margin);
  const w = Math.min(page.w - x, win.w + (win.x - x) + margin), h = Math.min(page.h - y, win.h + (win.y - y) + margin);
  const img = mk(w, h); img.getContext("2d")!.drawImage(source, x, y, w, h, 0, 0, w, h);
  const m = mk(w, h), mg = m.getContext("2d")!;
  mg.fillStyle = "#000"; mg.fillRect(0, 0, w, h);
  const md = mg.getImageData(0, 0, w, h);
  for (let yy = 0; yy < win.h; yy++) for (let xx = 0; xx < win.w; xx++) {
    if (!mask[yy * win.w + xx]) continue;
    const j = ((win.y - y + yy) * w + (win.x - x + xx)) * 4;
    md.data[j] = md.data[j + 1] = md.data[j + 2] = 255;
  }
  mg.putImageData(md, 0, 0);
  const res = await api.svcInpaint({ provider: "clipdrop", creds, image: b64(img), mask: b64(m) });
  if (demo || !res.image) return "demo";
  const out = await new Promise<HTMLImageElement>((ok, bad) => { const el = new Image(); el.onload = () => ok(el); el.onerror = () => bad(new Error("The service sent back something that is not a picture.")); el.src = `data:${res.mime || "image/png"};base64,${res.image}`; });
  const oc = mk(w, h), og = oc.getContext("2d")!; og.drawImage(out, 0, 0, w, h);
  const od = og.getImageData(0, 0, w, h);
  const cur = g.getImageData(x, y, w, h);
  for (let k = 0; k < w * h; k++) if (md.data[k * 4]) { cur.data[k * 4] = od.data[k * 4]!; cur.data[k * 4 + 1] = od.data[k * 4 + 1]!; cur.data[k * 4 + 2] = od.data[k * 4 + 2]!; cur.data[k * 4 + 3] = 255; }
  g.putImageData(cur, x, y);
  return "ai";
}

export async function aiInpaintRegions(page: Page, results: (CleanResult | null)[], s: Settings, api: Api, progress: (m: string) => void): Promise<number> {
  if (!inpaintReady(s)) return 0;
  const creds = credsFor(s, "clipdrop");
  const demo = isDemoCreds(creds);
  const todo = results.filter(needsAi);
  const margin = 24;
  const g = page.work.getContext("2d")!;
  let done = 0;
  for (let i = 0; i < todo.length; i++) {
    const { win, mask } = todo[i]!;
    progress(`Repainting artwork behind the text (${i + 1}/${todo.length})…`);
    const x = Math.max(0, win.x - margin), y = Math.max(0, win.y - margin);
    const w = Math.min(page.w - x, win.w + (win.x - x) + margin), h = Math.min(page.h - y, win.h + (win.y - y) + margin);
    const img = mk(w, h); img.getContext("2d")!.drawImage(page.orig, x, y, w, h, 0, 0, w, h);
    const m = mk(w, h), mg = m.getContext("2d")!;
    mg.fillStyle = "#000"; mg.fillRect(0, 0, w, h);
    const md = mg.getImageData(0, 0, w, h);
    for (let yy = 0; yy < win.h; yy++) for (let xx = 0; xx < win.w; xx++) {
      if (!mask[yy * win.w + xx]) continue;
      const j = ((win.y - y + yy) * w + (win.x - x + xx)) * 4;
      md.data[j] = md.data[j + 1] = md.data[j + 2] = 255;
    }
    mg.putImageData(md, 0, 0);
    try {
      const res = await api.svcInpaint({ provider: "clipdrop", creds, image: b64(img), mask: b64(m) });
      if (demo || !res.image) { done++; continue; } // demo key: simulated, keep the built-in result
      const out = await new Promise<HTMLImageElement>((ok, bad) => { const el = new Image(); el.onload = () => ok(el); el.onerror = () => bad(new Error("The service sent back something that is not a picture.")); el.src = `data:${res.mime || "image/png"};base64,${res.image}`; });
      const oc = mk(w, h), og = oc.getContext("2d")!; og.drawImage(out, 0, 0, w, h);
      const od = og.getImageData(0, 0, w, h);
      const cur = g.getImageData(x, y, w, h);
      for (let k = 0; k < w * h; k++) if (md.data[k * 4]) { cur.data[k * 4] = od.data[k * 4]!; cur.data[k * 4 + 1] = od.data[k * 4 + 1]!; cur.data[k * 4 + 2] = od.data[k * 4 + 2]!; cur.data[k * 4 + 3] = 255; }
      g.putImageData(cur, x, y);
      done++;
    } catch (e) {
      notify(`AI inpainting failed (${e instanceof Error ? e.message : String(e)}). The built-in cleaner was used instead.`);
      return done; // stop here: do not keep paying for calls that fail
    }
  }
  return done;
}
