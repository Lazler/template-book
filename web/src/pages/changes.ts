import { href, loadChanges, tcode, type ReleaseInfo, type Route } from "../data";
import { h } from "../dom";
import { num, t } from "../i18n";
import type { ChangeCounts, ReleaseIndex } from "../types";

type K = Parameters<typeof t>[0];
const COUNT_KEYS: (keyof ChangeCounts)[] = ["added", "removed", "dp", "void", "headers", "rulesAdded", "rulesRemoved", "rulesChanged", "rulesSeverity", "rulesActivation"];

let query = "";
let onlyChanged = true;

/** Small count chips: "+3 cells", "12 formulas" … (zero counts are left out). */
export function countChips(c: ChangeCounts): HTMLElement[] {
  return COUNT_KEYS.filter((k) => (c[k] ?? 0) > 0).map((k) =>
    h("span", { class: `chg-chip chg-${k}` }, t(`ch.c.${k}` as K, { n: num(c[k] ?? 0) })));
}

export async function changesPage(index: ReleaseIndex, route: Route, info: ReleaseInfo | undefined, go: (r: Route) => void): Promise<HTMLElement> {
  const rel = index.release;
  const options = info?.compare ?? [];
  const from = route.vs && options.includes(route.vs) ? route.vs : options[options.length - 1];
  document.title = `${t("nav.changes")} · template-book`;
  if (!from) return h("main", { class: "page" }, h("h1", {}, t("nav.changes")), h("p", { class: "notice info" }, t("ch.none", { r: rel })));
  const ch = await loadChanges(rel, from);
  const list = h("div");
  const tot = ch.totals;

  const render = () => {
    const q = query.trim().toLowerCase().replace(/_/g, " ");
    list.replaceChildren(...index.frameworks.map((fw) => {
      const items = ch.templates.filter((x) => x.frameworks.includes(fw) && (!onlyChanged || x.status !== "same")
        && (!q || x.code.toLowerCase().replace(/_/g, " ").includes(q) || x.name.toLowerCase().includes(q)));
      return h("section", { class: "fw" },
        h("div", { class: "fw-head" }, h("h2", {}, fw), h("span", { class: "count" }, t("home.count", { n: items.length }))),
        items.length ? h("ul", { class: "tlist" }, items.map((x) => h("li", {},
          h("a", { class: "tl", href: href({ release: x.status === "removed" ? from : rel, page: "template", id: x.code, vs: x.status === "changed" ? from : undefined }) },
            h("span", { class: "tcode" }, tcode(x.code)), h("span", { class: "tname" }, x.name)),
          h("span", { class: "meta" }, h("span", { class: `badge st-${x.status}` }, t(`ch.s.${x.status}` as K)), countChips(x))))) : h("p", { class: "hint" }, t("home.none")));
    }));
  };
  render();
  return h("main", { class: "page" },
    h("h1", {}, t("ch.title", { f: from, t: rel })),
    h("p", { class: "lead" }, t("ch.lead")),
    h("div", { class: "facts" },
      h("div", {}, h("span", { class: "k" }, t("ch.tot.templates")), h("span", { class: "v" },
        `+${num(tot.templates_added)} · −${num(tot.templates_removed)} · ${num(tot.templates_changed)} ${t("ch.s.changed")}`)),
      h("div", {}, h("span", { class: "k" }, t("ch.tot.cells")), h("span", { class: "v" },
        `+${num(tot.added)} · −${num(tot.removed)} · ${t("ch.c.dp", { n: num(tot.dp) })}`)),
      h("div", {}, h("span", { class: "k" }, t("ch.tot.rules")), h("span", { class: "v" },
        `+${num(tot.rulesAdded)} · −${num(tot.rulesRemoved)} · ${t("ch.c.rulesChanged", { n: num(tot.rulesChanged) })} · ${t("ch.c.rulesSeverity", { n: num(tot.rulesSeverity ?? 0) })}`)),
    ),
    h("div", { class: "filters" },
      h("label", { class: "check" }, t("ch.vs"), " ",
        h("select", { onchange: (e: Event) => go({ release: rel, page: "changes", vs: (e.target as HTMLSelectElement).value }) },
          options.map((o) => h("option", { value: o, selected: o === from }, `${t("release")} ${o}`)))),
      h("input", { type: "search", placeholder: t("ch.filter"), value: query, "aria-label": t("ch.filter"), oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } }),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: onlyChanged, onchange: (e: Event) => { onlyChanged = (e.target as HTMLInputElement).checked; render(); } }), t("ch.only")),
    ),
    list,
  );
}
