import "./style.css";
import { href, loadIndex, loadReleases, parseRoute, tcode, type ReleaseInfo, type Route } from "./data";
import { h } from "./dom";
import { fmtDate, lang, LANG_NAME, LANGS, preferredLang, setLang, t, type Lang } from "./i18n";
import { openHelp, openPalette, type Command } from "./palette";
import { dimPage, dimsPage, metricPage, metricsPage } from "./pages/dictionary";
import { homePage } from "./pages/home";
import { changesPage } from "./pages/changes";
import { datapointPage } from "./pages/datapoint";
import { explorerPage } from "./pages/explorer";
import { addToDesk, deskActiveView, deskPage } from "./pages/desk";
import { notesPage } from "./pages/notes";
import { searchPage } from "./pages/search";
import { modelPage } from "./pages/model";
import { TemplateView } from "./pages/template";
import { applyTheme, cycleTheme, getTheme, setTheme, themeName, toast, type Theme } from "./prefs";
import type { ReleaseIndex } from "./types";

applyTheme();
setLang(preferredLang(), false);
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

const statusName = (s: string) => (s === "released" ? t("status.released") : s === "validation" ? t("status.validation") : s);
function releaseLabel(r: ReleaseInfo): string {
  return `${t("release")} ${r.code}${r.from && r.from < "9000" ? ` · ${t("release.from", { d: fmtDate(r.from) })}` : ""}${r.status !== "released" ? ` · ${statusName(r.status)}` : ""}`;
}

/** Switch the UI language and re-render the current page in it. */
function switchLang(l: Lang): void {
  setLang(l);
  shellFor = "";
  view = null;
  location.hash = href(route, l);
}

function settingsMenu(): HTMLElement {
  const wrap = h("div", { class: "menu-wrap" });
  const btn = h("button", { type: "button", class: "icon-btn", "aria-haspopup": "menu", "aria-expanded": "false", title: t("settings"), "aria-label": t("settings") }, "⚙");
  const close = () => { wrap.querySelector(".menu")?.remove(); btn.setAttribute("aria-expanded", "false"); };
  btn.addEventListener("click", () => {
    if (wrap.querySelector(".menu")) { close(); return; }
    const item = (th: Theme) => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(getTheme() === th), onclick: () => { setTheme(th); close(); } }, themeName(th));
    const langItem = (l: Lang) => h("button", { type: "button", role: "menuitemradio", "aria-checked": String(lang() === l), onclick: () => { close(); switchLang(l); } }, LANG_NAME[l]);
    const menu = h("div", { class: "menu", role: "menu" },
      h("div", { class: "menu-label" }, t("settings.language")), LANGS.map(langItem),
      h("div", { class: "menu-label" }, t("settings.design")), item("system"), item("light"), item("dark"),
      h("div", { class: "menu-label" }, t("settings.help")),
      h("button", { type: "button", role: "menuitem", onclick: () => { close(); openHelp(); } }, t("shortcuts"), h("kbd", {}, "?")));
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
    const on = route.page === page || (page === "home" && (route.page === "template" || route.page === "dp")) || (page === "dims" && route.page === "dim") || (page === "metrics" && route.page === "metric");
    return h("a", { href: href({ release: ix.release, page }), class: on ? "active" : "", "aria-current": on ? "page" : null, title: `${label} (${key})` }, label);
  };
  const info = releases.find((r) => r.code === ix.release);
  return h("header", { class: "top" },
    h("a", { class: "brand", href: href({ release: ix.release, page: "home" }) }, h("span", { class: "logo", "aria-hidden": "true" }, "tb"), "template-book"),
    h("select", { class: "release-sel", "aria-label": t("release"), title: t("release.switch"),
      onchange: (e: Event) => go({ ...route, release: (e.target as HTMLSelectElement).value }) },
      releases.map((r) => h("option", { value: r.code, selected: r.code === ix.release }, releaseLabel(r)))),
    info && info.status !== "released" ? h("span", { class: "badge warning", title: t("status.validation.tip") }, statusName(info.status)) : null,
    h("button", { type: "button", class: "icon-btn menu-btn", "aria-label": t("nav.menu"), "aria-expanded": "false",
      onclick: (e: Event) => { const b = e.currentTarget as HTMLElement; const open = b.closest(".top")!.classList.toggle("nav-open"); b.setAttribute("aria-expanded", String(open)); } }, "☰"),
    h("nav", { class: "mainnav", "aria-label": t("nav.main") }, nav("home", t("nav.templates"), "1"), nav("model", t("nav.model"), "2"), nav("dims", t("nav.dims"), "3"), nav("metrics", t("nav.metrics"), "4"), nav("rules", t("nav.rules"), "5"), nav("changes", t("nav.changes"), "6"), nav("notes", t("nav.notes"), "7"), nav("desk", t("nav.desk"), "8")),
    h("span", { class: "spacer" }),
    h("button", { type: "button", class: "btn search-btn", onclick: () => palette(), "aria-label": t("search.open") },
      h("span", {}, "⌕ ", h("span", { class: "label" }, t("search"))), h("kbd", {}, `${t("k.ctrl")} K`)),
    settingsMenu(),
  );
}

function footer(): HTMLElement {
  return h("footer", { class: "site-footer" },
    h("p", {}, `© ${new Date().getFullYear()} László Miller · `, t("foot.project"), " · ",
      h("a", { href: "https://github.com/Lazler/template-book" }, t("foot.source")), " (MIT)"),
    h("p", {}, t("foot.data"), " ", h("a", { href: "https://www.eba.europa.eu/risk-and-data-analysis/reporting-frameworks" }, "EBA DPM 2.0"),
      " © European Banking Authority. ", t("foot.disclaimer")));
}

function commands(): Command[] {
  const rel = index?.release ?? current;
  return [
    { label: t("cmd.home"), keys: "1", run: () => go({ release: rel, page: "home" }) },
    { label: t("cmd.model"), keys: "2", run: () => go({ release: rel, page: "model" }) },
    { label: t("cmd.dims"), keys: "3", run: () => go({ release: rel, page: "dims" }) },
    { label: t("cmd.metrics"), keys: "4", run: () => go({ release: rel, page: "metrics" }) },
    { label: t("cmd.rules"), keys: "5", run: () => go({ release: rel, page: "rules" }) },
    { label: t("cmd.changes"), keys: "6", run: () => go({ release: rel, page: "changes" }) },
    { label: t("cmd.notes"), keys: "7", run: () => go({ release: rel, page: "notes" }) },
    { label: t("cmd.desk"), keys: "8", run: () => go({ release: rel, page: "desk" }) },
    ...(["system", "light", "dark"] as Theme[]).map((th) => ({ label: t("cmd.theme", { t: themeName(th) }), run: () => setTheme(th) })),
    ...LANGS.map((l) => ({ label: t("cmd.lang", { l: LANG_NAME[l] }), keys: "⇧L", run: () => switchLang(l) })),
    { label: t("cmd.help"), keys: "?", run: openHelp },
    ...releases.map((r) => ({ label: t("cmd.release", { r: releaseLabel(r) }), run: () => go({ ...route, release: r.code }) })),
  ];
}

function palette(): void { if (index) openPalette(index, (r) => go(r), commands()); }

function missing(text: string, ix: ReleaseIndex): HTMLElement {
  return h("main", { class: "page" }, h("p", { class: "notice" }, text, " ", h("a", { href: href({ release: ix.release, page: "home" }) }, t("to.overview"))));
}

// ---------------------------------------------------------------- routing

let routeSeq = 0;
async function onRoute(): Promise<void> {
  const seq = ++routeSeq;
  const parsed = parseRoute(location.hash);
  const { lang: urlLang, ...rest } = parsed;
  route = rest;
  if (urlLang && urlLang !== lang()) { setLang(urlLang, false); shellFor = ""; view = null; }
  if (!urlLang) { location.replace(href(route, lang())); return; }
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
      const label = route.page === "template" ? t("loading.t", { t: tcode(route.id ?? "") }) : t("loading");
      app.replaceChildren(topBar(ix), h("main", { class: "page" }, h("div", { class: "loading", role: "status" }, h("span", { class: "spinner" }), label)));
    }, 150);
    let main: HTMLElement;
    view = null;
    switch (route.page) {
      case "model": main = await modelPage(ix); break;
      case "dims": main = await dimsPage(ix); document.title = `${t("nav.dims")} · template-book`; break;
      case "dim": main = await dimPage(ix, route.id ?? "").catch(() => missing(t("missing.dim", { t: route.id ?? "", r: ix.release }), ix)); break;
      case "metrics": main = await metricsPage(ix); document.title = `${t("nav.metrics")} · template-book`; break;
      case "rules": main = await explorerPage(ix, route, (r) => go(r)); break;
      case "changes": main = await changesPage(ix, route, releases.find((r) => r.code === ix.release), (r) => go(r)); break;
      case "dp": main = await datapointPage(ix, route.id ?? ""); break;
      case "search": main = await searchPage(ix, route, go); break;
      case "notes": main = notesPage(ix); break;
      case "desk": main = deskPage(ix, releases.find((r) => r.code === ix.release)?.compare ?? [], (r) => go(r)); break;
      case "metric": main = await metricPage(ix, route.id ?? "").catch(() => missing(t("missing.metric", { t: route.id ?? "", r: ix.release }), ix)); break;
      case "template":
        if (!ix.templates.some((x) => x.code === route.id)) { main = missing(t("missing.template", { t: tcode(route.id ?? ""), r: ix.release }), ix); break; }
        view = await TemplateView.create(route, ix, go, releases.find((r) => r.code === ix.release)?.compare ?? []);
        main = view.el;
        break;
      default: main = homePage(ix, route); document.title = "template-book";
    }
    clearTimeout(loader);
    if (seq !== routeSeq) return;
    app.replaceChildren(topBar(ix), main, footer());
    shellFor = ix.release;
    if (route.page !== "template") window.scrollTo(0, 0);
  } catch (e) {
    app.replaceChildren(h("main", { class: "page" }, h("p", { class: "notice" }, t("error.load", { e: (e as Error).message }))));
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
      case "5": go({ release: rel, page: "rules" }); return true;
      case "6": go({ release: rel, page: "changes" }); return true;
      case "7": go({ release: rel, page: "notes" }); return true;
      case "8": go({ release: rel, page: "desk" }); return true;
      case "D": toast(t("theme.toast", { t: themeName(cycleTheme()) })); return true;
      case "L": { const next = lang() === "de" ? "en" : "de"; switchLang(next); toast(t("lang.toast")); return true; }
      case ",": if (relIdx > 0) go({ ...route, release: releases[relIdx - 1].code }); return true;
      case ".": if (relIdx >= 0 && relIdx < releases.length - 1) go({ ...route, release: releases[relIdx + 1].code }); return true;
    }
    const v = view ?? (route.page === "desk" ? deskActiveView() : null);
    if (!v) return false;
    switch (e.key) {
      case "Escape": return v.clear();
      case "g": v.focusGrid(); return true;
      case "p": v.togglePanel(); return true;
      case "v": v.toggleCompare(); return true;
      case "s": v.togglePinned(); return true;
      case "w": if (view) { addToDesk(view.t.code, { row: view.state.row, col: view.state.col, sheet: view.state.sheet }); go({ release: rel, page: "desk" }); return true; } return false;
      case "f": v.focusGoto(); return true;
      case "x": v.toggleCompact(); return true;
      case "e": v.toggleHideEmpty(); return true;
      case "R": return v.bandOfSelection("r");
      case "C": return v.bandOfSelection("c");
      case "d": v.setTab(v.selected || v.state.hdr ? "dp" : "info"); return true;
      case "r": v.setTab("rules"); return true;
      case "j": return v.ruleKey("next");
      case "k": return v.ruleKey("prev");
      case "o": return v.ruleKey("toggle");
      case "m": return v.ruleKey("pin");
      case "c": v.copyCell(); return true;
      case "l": v.copyLink(); return true;
      case "[": v.nextSheet(-1); return true;
      case "]": v.nextSheet(1); return true;
    }
    return false;
  })();
  if (handled) e.preventDefault();
});

window.addEventListener("hashchange", onRoute);
onRoute();
