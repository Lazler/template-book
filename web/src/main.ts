import "./style.css";
import { fmtDate, href, loadIndex, loadReleases, parseRoute, STATUS_DE, tcode, type ReleaseInfo, type Route } from "./data";
import { h } from "./dom";
import { openHelp, openPalette, type Command } from "./palette";
import { dimPage, dimsPage, metricPage, metricsPage } from "./pages/dictionary";
import { homePage } from "./pages/home";
import { modelPage } from "./pages/model";
import { TemplateView } from "./pages/template";
import { applyTheme, cycleTheme, getTheme, setTheme, THEME_DE, toast, type Theme } from "./prefs";
import type { ReleaseIndex } from "./types";

applyTheme();
const app = document.getElementById("app")!;
let releases: ReleaseInfo[] = [];
let current = "";
let index: ReleaseIndex | null = null;
let route: Route = { page: "home" };
let view: TemplateView | null = null;
let shellFor = "";

/** Navigate. `replace` changes the URL without a history entry (keyboard moves in the grid). */
function go(r: Route, replace = false): void {
  const target = href(r);
  if (replace) {
    history.replaceState(null, "", target);
    onRoute();
  } else location.hash = target;
}

// ---------------------------------------------------------------- shell

function releaseLabel(r: ReleaseInfo): string {
  return `Release ${r.code}${r.from ? ` · ab ${fmtDate(r.from)}` : ""}${r.status !== "released" ? ` · ${STATUS_DE[r.status] ?? r.status}` : ""}`;
}

function settingsMenu(): HTMLElement {
  const wrap = h("div", { class: "menu-wrap" });
  const btn = h("button", { type: "button", class: "icon-btn", "aria-haspopup": "menu", "aria-expanded": "false", title: "Einstellungen", "aria-label": "Einstellungen" }, "⚙");
  const close = () => { wrap.querySelector(".menu")?.remove(); btn.setAttribute("aria-expanded", "false"); };
  btn.addEventListener("click", () => {
    if (wrap.querySelector(".menu")) { close(); return; }
    const item = (t: Theme) => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(getTheme() === t), onclick: () => { setTheme(t); close(); } }, THEME_DE[t]);
    const menu = h("div", { class: "menu", role: "menu" },
      h("div", { class: "menu-label" }, "Design"), item("system"), item("light"), item("dark"),
      h("div", { class: "menu-label" }, "Hilfe"),
      h("button", { type: "button", role: "menuitem", onclick: () => { close(); openHelp(); } }, "Tastaturkürzel", h("kbd", {}, "?")));
    menu.addEventListener("keydown", (e) => {
      const items = [...menu.querySelectorAll("button")];
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") { close(); btn.focus(); }
      if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    wrap.appendChild(menu);
    btn.setAttribute("aria-expanded", "true");
    (menu.querySelector("button") as HTMLButtonElement).focus();
    setTimeout(() => document.addEventListener("click", function off(e) { if (!wrap.contains(e.target as Node)) { close(); document.removeEventListener("click", off); } }));
  });
  wrap.appendChild(btn);
  return wrap;
}

function topBar(ix: ReleaseIndex): HTMLElement {
  const nav = (page: Route["page"], label: string, key: string) => {
    const on = route.page === page || (page === "home" && route.page === "template") || (page === "dims" && route.page === "dim") || (page === "metrics" && route.page === "metric");
    return h("a", { href: href({ release: ix.release, page }), class: on ? "active" : "", "aria-current": on ? "page" : null, title: `${label} (${key})` }, label);
  };
  const info = releases.find((r) => r.code === ix.release);
  return h("header", { class: "top" },
    h("a", { class: "brand", href: href({ release: ix.release, page: "home" }) }, h("span", { class: "logo", "aria-hidden": "true" }, "tb"), "template-book"),
    h("select", { class: "release-sel", "aria-label": "Release", title: "Release wechseln (, und .)",
      onchange: (e: Event) => go({ ...route, release: (e.target as HTMLSelectElement).value }) },
      releases.map((r) => h("option", { value: r.code, selected: r.code === ix.release }, releaseLabel(r)))),
    info && info.status !== "released" ? h("span", { class: "badge warning", title: "Die EBA hat dieses Release noch nicht final veröffentlicht (Status „validation“). Inhalte können sich bis zur finalen Fassung ändern." }, STATUS_DE[info.status] ?? info.status) : null,
    h("nav", { class: "mainnav", "aria-label": "Hauptnavigation" }, nav("home", "Bögen", "1"), nav("model", "Datenmodell", "2"), nav("dims", "Dimensionen", "3"), nav("metrics", "Metriken", "4")),
    h("span", { class: "spacer" }),
    h("button", { type: "button", class: "btn search-btn", onclick: () => palette(), "aria-label": "Suche öffnen" },
      h("span", {}, "⌕ ", h("span", { class: "label" }, "Suchen …")), h("kbd", {}, "Strg K")),
    settingsMenu(),
  );
}

function commands(): Command[] {
  const rel = index?.release ?? current;
  return [
    { label: "Zur Übersicht der Bögen", keys: "1", run: () => go({ release: rel, page: "home" }) },
    { label: "Datenmodell erklärt", keys: "2", run: () => go({ release: rel, page: "model" }) },
    { label: "Alle Dimensionen", keys: "3", run: () => go({ release: rel, page: "dims" }) },
    { label: "Alle Metriken", keys: "4", run: () => go({ release: rel, page: "metrics" }) },
    { label: "Design: System", run: () => setTheme("system") },
    { label: "Design: Hell", run: () => setTheme("light") },
    { label: "Design: Dunkel", run: () => setTheme("dark") },
    { label: "Tastaturkürzel anzeigen", keys: "?", run: openHelp },
    ...releases.map((r) => ({ label: `Wechseln zu ${releaseLabel(r)}`, run: () => go({ ...route, release: r.code }) })),
  ];
}

function palette(): void { if (index) openPalette(index, (r) => go(r), commands()); }

function missing(text: string, ix: ReleaseIndex): HTMLElement {
  return h("main", { class: "page" }, h("p", { class: "notice" }, text, " ", h("a", { href: href({ release: ix.release, page: "home" }) }, "Zur Übersicht")));
}

// ---------------------------------------------------------------- routing

let routeSeq = 0;
async function onRoute(): Promise<void> {
  const seq = ++routeSeq;
  route = parseRoute(location.hash);
  try {
    if (!releases.length) {
      const r = await loadReleases();
      releases = r.releases;
      current = r.current;
    }
    if (!route.release || !releases.some((r) => r.code === route.release)) {
      location.replace(href({ ...route, release: current }));
      return;
    }
    // same template: update in place (selection, panel) instead of rebuilding the page
    if (view && view.matches(route) && shellFor === route.release) {
      view.update(route);
      return;
    }
    index = await loadIndex(route.release);
    const ix = index;
    // show a loading state if the page takes a moment (large templates are several MB)
    const loader = setTimeout(() => {
      if (seq !== routeSeq) return;
      const label = route.page === "template" ? `Lade ${tcode(route.id ?? "")} …` : "Lade …";
      app.replaceChildren(topBar(ix), h("main", { class: "page" }, h("div", { class: "loading", role: "status" }, h("span", { class: "spinner" }), label)));
    }, 150);
    let main: HTMLElement;
    view = null;
    switch (route.page) {
      case "model": main = await modelPage(ix); break;
      case "dims": main = await dimsPage(ix); document.title = "Dimensionen · template-book"; break;
      case "dim": main = await dimPage(ix, route.id ?? "").catch(() => missing(`Die Dimension ${route.id} wird in Release ${ix.release} nicht verwendet.`, ix)); break;
      case "metrics": main = await metricsPage(ix); document.title = "Metriken · template-book"; break;
      case "metric": main = await metricPage(ix, route.id ?? "").catch(() => missing(`Die Metrik ${route.id} wird in Release ${ix.release} nicht verwendet.`, ix)); break;
      case "template":
        if (!ix.templates.some((t) => t.code === route.id)) { main = missing(`Den Bogen ${tcode(route.id ?? "")} gibt es in Release ${ix.release} nicht.`, ix); break; }
        view = await TemplateView.create(route, ix, go);
        main = view.el;
        break;
      default: main = homePage(ix, route); document.title = "template-book";
    }
    clearTimeout(loader);
    if (seq !== routeSeq) return;
    app.replaceChildren(topBar(ix), main);
    shellFor = ix.release;
    if (route.page !== "template") window.scrollTo(0, 0);
  } catch (e) {
    app.replaceChildren(h("main", { class: "page" }, h("p", { class: "notice" }, `Daten konnten nicht geladen werden: ${(e as Error).message}`)));
  }
}

// ---------------------------------------------------------------- keyboard

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
};

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette(); return; }
  if (document.querySelector(".overlay") || typing(e) || e.altKey || e.ctrlKey || e.metaKey) return;
  const rel = index?.release ?? current;
  const relIdx = releases.findIndex((r) => r.code === rel);
  const handled = (() => {
    switch (e.key) {
      case "/": palette(); return true;
      case "?": openHelp(); return true;
      case "1": go({ release: rel, page: "home" }); return true;
      case "2": go({ release: rel, page: "model" }); return true;
      case "3": go({ release: rel, page: "dims" }); return true;
      case "4": go({ release: rel, page: "metrics" }); return true;
      case "D": toast(`Design: ${THEME_DE[cycleTheme()]}`); return true;
      case ",": if (relIdx > 0) go({ ...route, release: releases[relIdx - 1].code }); return true;
      case ".": if (relIdx >= 0 && relIdx < releases.length - 1) go({ ...route, release: releases[relIdx + 1].code }); return true;
    }
    if (!view) return false;
    switch (e.key) {
      case "Escape": return view.clear();
      case "g": view.focusGrid(); return true;
      case "p": view.togglePanel(); return true;
      case "d": view.setTab(view.selected || route.hdr ? "dp" : "info"); return true;
      case "r": view.setTab("rules"); return true;
      case "j": return view.ruleKey("next");
      case "k": return view.ruleKey("prev");
      case "o": return view.ruleKey("toggle");
      case "m": return view.ruleKey("pin");
      case "c": view.copyCell(); return true;
      case "l": view.copyLink(); return true;
      case "[": view.nextSheet(-1); return true;
      case "]": view.nextSheet(1); return true;
    }
    return false;
  })();
  if (handled) e.preventDefault();
});

window.addEventListener("hashchange", onRoute);
onRoute();
