import "./style.css";
import { getJSON, href, loadIndex, parseRoute, tcode, type Route } from "./data";
import { h } from "./dom";
import { dimPage, dimsPage, metricPage, metricsPage } from "./pages/dictionary";
import { homePage } from "./pages/home";
import { modelPage } from "./pages/model";
import { consumeReveal, templatePage } from "./pages/template";
import type { ReleaseIndex } from "./types";

const app = document.getElementById("app")!;
let releases: string[] = [];
let current = "";

const go = (r: Route) => { location.hash = href(r); };

function shell(index: ReleaseIndex, route: Route, main: HTMLElement): HTMLElement[] {
  const rel = index.release;
  const nav = (page: Route["page"], label: string) =>
    h("a", { href: href({ release: rel, page }), class: route.page === page || (page === "home" && route.page === "template") || (page === "dims" && route.page === "dim") || (page === "metrics" && route.page === "metric") ? "active" : "" }, label);
  const listId = "tpl-list";
  return [
    h("header", { class: "top" },
      h("a", { class: "brand", href: href({ release: rel, page: "home" }) }, "template-book"),
      // switching release keeps the current page (template, cell, dimension …) where it exists
      h("select", { "aria-label": "Release", onchange: (e: Event) => go({ ...route, release: (e.target as HTMLSelectElement).value }) },
        releases.map((r) => h("option", { value: r, selected: r === rel }, `Release ${r}`))),
      index.status !== "released" ? h("span", { class: "badge warning", title: `Status laut EBA: ${index.status}` }, index.status) : null,
      h("nav", { class: "mainnav" }, nav("home", "Bögen"), nav("model", "Datenmodell"), nav("dims", "Dimensionen"), nav("metrics", "Metriken")),
      h("input", { class: "jump", type: "search", list: listId, placeholder: "Bogen öffnen …", "aria-label": "Bogen öffnen",
        onchange: (e: Event) => {
          const v = (e.target as HTMLInputElement).value.trim().split(" – ")[0].replace(" ", "_");
          const hit = index.templates.find((t) => t.code.toLowerCase() === v.toLowerCase());
          if (hit) go({ release: rel, page: "template", id: hit.code });
        } }),
      h("datalist", { id: listId }, index.templates.map((t) => h("option", { value: `${tcode(t.code)} – ${t.name}` }))),
    ),
    main,
  ];
}

function missing(text: string, index: ReleaseIndex): HTMLElement {
  return h("main", { class: "page" }, h("p", { class: "notice" }, text, " ", h("a", { href: href({ release: index.release, page: "home" }) }, "Zur Übersicht")));
}

async function onRoute(): Promise<void> {
  const route = parseRoute(location.hash);
  try {
    if (!releases.length) {
      const r = await getJSON<{ current: string; releases: string[] }>("releases.json");
      releases = r.releases;
      current = r.current;
    }
    if (!route.release || !releases.includes(route.release)) {
      location.replace(href({ ...route, release: current }));
      return;
    }
    const index = await loadIndex(route.release);
    let main: HTMLElement;
    switch (route.page) {
      case "model": main = await modelPage(index); break;
      case "dims": main = await dimsPage(index); document.title = "Dimensionen · template-book"; break;
      case "dim": main = await dimPage(index, route.id ?? "").catch(() => missing(`Die Dimension ${route.id} wird in Release ${index.release} nicht verwendet.`, index)); break;
      case "metrics": main = await metricsPage(index); document.title = "Metriken · template-book"; break;
      case "metric": main = await metricPage(index, route.id ?? "").catch(() => missing(`Die Metrik ${route.id} wird in Release ${index.release} nicht verwendet.`, index)); break;
      case "template":
        if (!index.templates.some((t) => t.code === route.id)) { main = missing(`Den Bogen ${tcode(route.id ?? "")} gibt es in Release ${index.release} nicht.`, index); break; }
        main = await templatePage(route, index, go);
        break;
      default: main = homePage(index); document.title = "template-book";
    }
    const reveal = consumeReveal();
    const scroll = route.page === "template" ? null : 0;
    app.replaceChildren(...shell(index, route, main));
    if (scroll !== null) window.scrollTo(0, 0);
    if (reveal && window.matchMedia("(max-width: 960px)").matches) app.querySelector(".panel")?.scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    app.replaceChildren(h("main", { class: "page" }, h("p", { class: "notice" }, `Daten konnten nicht geladen werden: ${(e as Error).message}`)));
  }
}

window.addEventListener("hashchange", onRoute);
onRoute();
