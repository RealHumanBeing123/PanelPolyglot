// Sound effects: big lettering drawn into the artwork. Instead of erasing it, we keep the original and put
// a small translated note next to it (the usual fan-translation style).
import type { Box } from "./types";

/** Short, katakana / symbol-only text such as ドーン！ or バキッ is almost always a sound effect. */
export function looksLikeSfx(original: string): boolean {
  const t = original.replace(/\s+/g, "");
  if (t.length < 1 || t.length > 10) return false;
  return /^[゠-ヿㇰ-ㇿー〜～゛゜！？!?…・、。ぁ-ゖ]+$/.test(t) && /[゠-ヿ]/.test(t);
}

export interface Note { cx: number; cy: number; w: number; h: number }

/** Where the small note goes: just below the original effect, or above it when there is no room below. */
export function noteBox(src: Box, W: number, H: number): Note {
  const h = Math.min(60, Math.max(22, src.h * 0.25));
  const w = Math.min(W * 0.5, Math.max(96, src.w));
  const cx = Math.min(W - w / 2, Math.max(w / 2, src.x + src.w / 2));
  const below = src.y + src.h + 6 + h <= H;
  const cy = below ? src.y + src.h + 6 + h / 2 : Math.max(h / 2, src.y - 6 - h / 2);
  return { cx, cy, w, h };
}
