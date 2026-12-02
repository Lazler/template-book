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

// ---- template lists kept in the browser: recently opened and pinned (per release-independent code)
function readList(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}
function writeList(key: string, v: string[]): void { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } }

export const recentTemplates = (): string[] => readList("tb-recent");
export function addRecent(code: string): void { writeList("tb-recent", [code, ...recentTemplates().filter((c) => c !== code)].slice(0, 8)); }
export function clearRecent(): void { writeList("tb-recent", []); }

export const pinnedTemplates = (): string[] => readList("tb-pins");
export const isPinned = (code: string) => pinnedTemplates().includes(code);
export function togglePin(code: string): boolean {
  const pins = pinnedTemplates();
  const on = !pins.includes(code);
  writeList("tb-pins", on ? [...pins, code] : pins.filter((c) => c !== code));
  return on;
}

export type HomeView = "themes" | "list";
export const homeView = (): HomeView => (read("tb-home") === "list" ? "list" : "themes");
export const setHomeView = (v: HomeView) => write("tb-home", v);

/** Template view options: flatter headers, hide rows/columns without reportable cells. */
export function tableCompact(): boolean { return read("tb-compact") === "1"; }
export function setTableCompact(v: boolean): void { write("tb-compact", v ? "1" : "0"); }
export function hideEmpty(): boolean { return read("tb-hide-empty") === "1"; }
export function setHideEmpty(v: boolean): void { write("tb-hide-empty", v ? "1" : "0"); }

/** First-visit hint about keyboard shortcuts and search. */
export function tipSeen(): boolean { return read("tb-tip") === "1"; }
export function setTipSeen(): void { write("tb-tip", "1"); }
