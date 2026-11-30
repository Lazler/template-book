import { href, tcode } from "../data";
import { h } from "../dom";
import type { ReleaseIndex, TemplateEntry } from "../types";

const OPEN_DE: Record<string, string> = { rows: "offene Zeilen", cols: "offene Spalten", sheets: "offene Blätter" };

let query = "";
let moduleFilter = "";

export function homePage(index: ReleaseIndex): HTMLElement {
  const rel = index.release;
  const list = h("div", { class: "fw-list" });
  const byCode = new Map(index.templates.map((t) => [t.code, t]));
  const children = new Map<string, TemplateEntry[]>();
  for (const t of index.templates) if (t.parent && byCode.has(t.parent)) children.set(t.parent, [...(children.get(t.parent) ?? []), t]);

  const matches = (t: TemplateEntry): boolean => {
    const q = query.trim().toLowerCase();
    const okQ = !q || t.code.toLowerCase().replace("_", " ").includes(q.replace("_", " ")) || t.name.toLowerCase().includes(q);
    const okM = !moduleFilter || t.modules.includes(moduleFilter);
    return okQ && okM;
  };

  const row = (t: TemplateEntry, nested = false): HTMLElement => h("li", { class: nested ? "nested" : "" },
    h("a", { href: href({ release: rel, page: "template", id: t.code }) }, h("span", { class: "tcode" }, tcode(t.code)), " ", t.name),
    h("span", { class: "meta" },
      t.abstract ? h("span", { class: "tag" }, `${children.get(t.code)?.length ?? 0} Teilbögen`) : `${t.cells} Zellen · ${t.rules} Regeln`,
      t.open.map((o) => h("span", { class: "tag" }, OPEN_DE[o])),
      t.modules.map((m) => h("span", { class: "tag mod" }, m)),
    ),
  );

  const render = () => {
    list.replaceChildren(...index.frameworks.map((fw) => {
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
        h("h2", {}, fw, " ", h("span", { class: "muted" }, `– ${fwName}`), h("span", { class: "count" }, `${n} Bögen`)),
        items.length ? h("ul", { class: "tlist" }, items) : h("p", { class: "muted" }, "Keine Treffer."));
    }));
  };

  const search = h("input", { type: "search", placeholder: "Bogen suchen, z. B. „F 18“ oder „own funds“", value: query, "aria-label": "Bögen durchsuchen",
    oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } });
  const modSel = h("select", { "aria-label": "Modul", onchange: (e: Event) => { moduleFilter = (e.target as HTMLSelectElement).value; render(); } },
    h("option", { value: "" }, "Alle Module"),
    index.modules.map((m) => h("option", { value: m.module, selected: m.module === moduleFilter }, `${m.module} – ${m.module_name} (${m.version})`)));
  render();

  return h("main", { class: "page" },
    h("section", { class: "intro" },
      h("h1", {}, "EBA-Meldebögen ", index.frameworks.join(" und ")),
      h("p", {}, `Release ${index.release} der EBA-DPM-Datenbank (${index.date}, Status ${index.status}): `,
        `${index.templates.length} Bögen, ${index.dimensions} Dimensionen, ${index.metrics} Metriken.`),
      h("p", {}, "Neu im Datenmodell? ", h("a", { href: href({ release: rel, page: "model" }) }, "So ist das DPM aufgebaut"), " – mit Beispielen aus FINREP und COREP."),
    ),
    h("div", { class: "filters" }, search, modSel),
    list,
  );
}
