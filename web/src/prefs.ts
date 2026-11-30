import { t } from "./i18n";

// Per-viewer preferences in localStorage (may be unavailable: private mode, blocked storage).

export type Theme = "system" | "light" | "dark";

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}

export function getTheme(): Theme {
  const t = read("tb-theme");
  return t === "light" || t === "dark" ? t : "system";
}

export function applyTheme(t: Theme = getTheme()): void {
  if (t === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
}

export function setTheme(t: Theme): void {
  write("tb-theme", t);
  applyTheme(t);
}

export const themeName = (th: Theme) => t(th === "system" ? "theme.system" : th === "light" ? "theme.light" : "theme.dark");

export function cycleTheme(): Theme {
  const order: Theme[] = ["system", "light", "dark"];
  const next = order[(order.indexOf(getTheme()) + 1) % order.length];
  setTheme(next);
  return next;
}

export function panelCollapsed(): boolean { return read("tb-panel") === "collapsed"; }
export function setPanelCollapsed(v: boolean): void { write("tb-panel", v ? "collapsed" : "open"); }

/** Short message at the bottom of the screen. */
export function toast(text: string): void {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

export async function copy(text: string, what: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t("copied", { w: what }));
  } catch {
    toast(t("copy.fail"));
  }
}
