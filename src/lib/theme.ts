import type { Settings } from "./types";

type Theme = Settings["theme"];
const KEY = "pp-theme";
const dark = () => window.matchMedia("(prefers-color-scheme: dark)");

export function resolveTheme(t: Theme): "light" | "dark" {
  return t === "system" ? (dark().matches ? "dark" : "light") : t;
}

/** Switches the whole app to the chosen theme. Remembered so the next start has no light flash. */
export function applyTheme(t: Theme): void {
  document.documentElement.dataset.theme = resolveTheme(t);
  try { localStorage.setItem(KEY, t); } catch { /* storage can be unavailable; the setting is still saved by the app */ }
}

export function initTheme(): void {
  let t: Theme = "light";
  try { const v = localStorage.getItem(KEY); if (v === "dark" || v === "system" || v === "light") t = v; } catch { /* ignore */ }
  document.documentElement.dataset.theme = resolveTheme(t);
}

/** When the theme is "Match Windows", follow the system setting live. Returns a cleanup function. */
export function followSystem(t: Theme): () => void {
  if (t !== "system") return () => {};
  const mq = dark();
  const on = () => applyTheme("system");
  mq.addEventListener("change", on);
  return () => mq.removeEventListener("change", on);
}
