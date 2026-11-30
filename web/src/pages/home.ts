import { href, tcode, type Route } from "../data";
import { h } from "../dom";
import type { ReleaseIndex, TemplateEntry } from "../types";

const OPEN_DE: Record<string, string> = { rows: "offene Zeilen", cols: "offene Spalten", sheets: "offene Blätter" };
let query = "";

export function homePage(index: ReleaseIndex, route: Route): HTMLElement {
  const rel = index.release;
  const fwFilter = route.fw && index.frameworks.includes(route.fw) ? route.fw : "";
  const modFilter = route.mod && index.modules.some((m) => m.module === route.mod) ? route.mod : "";
  const list = h("div");
  const byCode = new Map(index.templates.map((t) => [t.code, t]));
  const children = new Map<string, TemplateEntry[]>();
  for (const t of index.templates) if (t.parent && byCode.has(t.parent)) children.set(t.parent, [...(children.get(t.parent) ?? []), t]);

  const matches = (t: TemplateEntry): boolean => {
    const q = query.trim().toLowerCase().replace(/_/g, " ");
    return (!q || t.code.toLowerCase().replace(/_/g, " ").includes(q) || t.name.toLowerCase().includes(q)) && (!modFilter || t.modules.includes(modFilter));
  };

  const tags = (mods: string[]) => {
    const shown = mods.slice(0, 2);
    return [shown.map((m) => h("span", { class: "tag" }, m)), mods.length > 2 ? h("span", { class: "tag", title: mods.slice(2).join(", ") }, `+${mods.length - 2}`) : null];
  };
  const row = (t: TemplateEntry, nested = false): HTMLElement => h("li", { class: nested ? "nested" : "" },
    h("a", { class: "tl", href: href({ release: rel, page: "template", id: t.code }) }, h("span", { class: "tcode" }, tcode(t.code)), h("span", { class: "tname" }, t.name)),
    h("span", { class: "meta" },
      t.abstract ? h("span", {}, `${children.get(t.code)?.length ?? 0} Teilbögen`) : h("span", {}, `${t.cells.toLocaleString("de-DE")} Zellen · ${t.rules} Regeln`),
      t.open.map((o) => h("span", { class: "pill key" }, OPEN_DE[o])),
      tags(t.modules)),
  );

  const render = () => {
    list.replaceChildren(...index.frameworks.filter((fw) => !fwFilter || fw === fwFilter).map((fw) => {
      const fwName = index.modules.find((m) => m.framework === fw)?.framework_name ?? fw;
      const top = index.templates.filter((t) => t.frameworks.includes(fw) && (!t.parent || !byCode.has(t.parent)));
      const items: HTMLElement[] = [];
      let n = 0;
      for (const t of top) {
        const kids = (children.get(t.code) ?? []).filter(matches);
        if (!matches(t) && !kids.length) continue;
        n += 1 + kids.length;
        items.push(row(t));
        for (const k of kids) items.push(row(k, true));
      }
      return h("section", { class: "fw" },
        h("div", { class: "fw-head" }, h("h2", {}, fw), h("span", { class: "muted" }, fwName), h("span", { class: "count" }, `${n} Bögen`)),
        items.length ? h("ul", { class: "tlist" }, items) : h("p", { class: "hint" }, "Keine Treffer."));
    }));
  };

  const setFilter = (over: Partial<Route>) => { location.hash = href({ release: rel, page: "home", fw: fwFilter || undefined, mod: modFilter || undefined, ...over }); };
  render();
  return h("main", { class: "page" },
    h("h1", {}, "EBA-Meldebögen ", index.frameworks.join(" und ")),
    h("p", { class: "lead" }, `Release ${index.release}: ${index.templates.length} Bögen, ${index.dimensions} Dimensionen, ${index.metrics} Metriken. `,
      "Neu im Datenmodell? ", h("a", { href: href({ release: rel, page: "model" }) }, "So ist das DPM aufgebaut"), "."),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: "Bögen filtern, z. B. „F 18“ oder „own funds“", value: query, "aria-label": "Bögen filtern",
        oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } }),
      h("select", { "aria-label": "Rahmenwerk", onchange: (e: Event) => setFilter({ fw: (e.target as HTMLSelectElement).value || undefined, mod: undefined }) },
        h("option", { value: "" }, "Alle Rahmenwerke"), index.frameworks.map((f) => h("option", { value: f, selected: f === fwFilter }, f))),
      h("select", { "aria-label": "Modul", onchange: (e: Event) => setFilter({ mod: (e.target as HTMLSelectElement).value || undefined }) },
        h("option", { value: "" }, "Alle Module"),
        index.modules.filter((m) => !fwFilter || m.framework === fwFilter).map((m) => h("option", { value: m.module, selected: m.module === modFilter }, `${m.module} – ${m.module_name}`))),
      fwFilter || modFilter ? h("button", { type: "button", class: "btn small", onclick: () => setFilter({ fw: undefined, mod: undefined }) }, "Filter zurücksetzen") : null,
      h("span", { class: "hint" }, "Globale Suche: ", h("kbd", {}, "Strg K")),
    ),
    list,
  );
}
