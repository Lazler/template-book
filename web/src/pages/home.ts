import { href, tcode, type Route } from "../data";
import { h } from "../dom";
import { num, t as tx } from "../i18n";
import type { ReleaseIndex, TemplateEntry } from "../types";

const openName = (o: string) => tx(o === "rows" ? "open.rows" : o === "cols" ? "open.cols" : "open.sheets");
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
      t.abstract ? h("span", {}, tx("home.sub", { n: children.get(t.code)?.length ?? 0 })) : h("span", {}, tx("home.cellsrules", { c: num(t.cells), r: num(t.rules) })),
      t.open.map((o) => h("span", { class: "pill neutral" }, openName(o))),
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
        h("div", { class: "fw-head" }, h("h2", {}, fw), h("span", { class: "muted" }, fwName), h("span", { class: "count" }, tx("home.count", { n }))),
        items.length ? h("ul", { class: "tlist" }, items) : h("p", { class: "hint" }, tx("home.none")));
    }));
  };

  const setFilter = (over: Partial<Route>) => { location.hash = href({ release: rel, page: "home", fw: fwFilter || undefined, mod: modFilter || undefined, ...over }); };
  render();
  return h("main", { class: "page" },
    h("h1", {}, tx("home.title", { f: index.frameworks.join(tx("and")) })),
    h("p", { class: "lead" }, tx("home.lead", { r: index.release, t: num(index.templates.length), d: num(index.dimensions), m: num(index.metrics) }),
      tx("home.new"), h("a", { href: href({ release: rel, page: "model" }) }, tx("home.newlink")), "."),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: tx("home.filter"), value: query, "aria-label": tx("home.filter.label"),
        oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } }),
      h("select", { "aria-label": tx("framework"), onchange: (e: Event) => setFilter({ fw: (e.target as HTMLSelectElement).value || undefined, mod: undefined }) },
        h("option", { value: "" }, tx("home.allfw")), index.frameworks.map((f) => h("option", { value: f, selected: f === fwFilter }, f))),
      h("select", { "aria-label": tx("module"), onchange: (e: Event) => setFilter({ mod: (e.target as HTMLSelectElement).value || undefined }) },
        h("option", { value: "" }, tx("home.allmod")),
        index.modules.filter((m) => !fwFilter || m.framework === fwFilter).map((m) => h("option", { value: m.module, selected: m.module === modFilter }, `${m.module} – ${m.module_name}`))),
      fwFilter || modFilter ? h("button", { type: "button", class: "btn small", onclick: () => setFilter({ fw: undefined, mod: undefined }) }, tx("home.reset")) : null,
      h("span", { class: "hint" }, tx("home.global"), h("kbd", {}, `${tx("k.ctrl")} K`)),
    ),
    list,
  );
}
