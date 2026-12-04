import { href, loadChanges, tcode, type ReleaseInfo, type Route } from "../data";
import { h } from "../dom";
import { num, t } from "../i18n";
import type { ChangeCounts, ReleaseIndex } from "../types";

type K = Parameters<typeof t>[0];
const COUNT_KEYS: (keyof ChangeCounts)[] = ["added", "removed", "dp", "void", "headers", "rulesAdded", "rulesRemoved", "rulesChanged", "rulesSeverity", "rulesActivation"];

const CONTENT_KEYS: (keyof ChangeCounts)[] = ["added", "removed", "dp", "void", "headers", "rulesAdded", "rulesRemoved", "rulesChanged"];
type Kind = "content" | "minor" | "changed" | "all";
type Sort = "code" | "size";

let query = "";
let kind: Kind = "content";
let sort: Sort = "code";

/** Size of the content changes (cells, labels, rule formulas); severity and activation do not count. */
export const contentScore = (c: ChangeCounts): number => CONTENT_KEYS.reduce((n, k) => n + (c[k] ?? 0), 0);

/** Small count chips: "+3 cells", "12 formulas" … (zero counts are left out). */
export function countChips(c: ChangeCounts): HTMLElement[] {
  return COUNT_KEYS.filter((k) => (c[k] ?? 0) > 0).map((k) =>
    h("span", { class: `chg-chip chg-${k}${CONTENT_KEYS.includes(k) ? "" : " minor"}` }, t(`ch.c.${k}` as K, { n: num(c[k] ?? 0) })));
}

export async function changesPage(index: ReleaseIndex, route: Route, info: ReleaseInfo | undefined, go: (r: Route) => void): Promise<HTMLElement> {
  const rel = index.release;
  const options = info?.compare ?? [];
  let from = route.vs && options.includes(route.vs) ? route.vs : options[options.length - 1];
  // default: the newest older release that actually differs (patch releases are often identical)
  if (!route.vs) {
    for (const o of [...options].reverse()) {
      const c = await loadChanges(rel, o).catch(() => null);
      const tt = c?.totals;
      if (tt && (tt.templates_added ?? 0) + (tt.templates_removed ?? 0) + (tt.templates_changed ?? 0) > 0) { from = o; break; }
    }
  }
  document.title = `${t("nav.changes")} · Template Book`;
  if (!from) return h("main", { class: "page" }, h("h1", {}, t("nav.changes")), h("p", { class: "notice info" }, t("ch.none", { r: rel })));
  const ch = await loadChanges(rel, from);
  const list = h("div");
  const tot = ch.totals;
  type Entry = (typeof ch.templates)[number];
  const isContent = (x: Entry) => x.status === "added" || x.status === "removed" || (x.status === "changed" && contentScore(x) > 0);
  const isMinor = (x: Entry) => x.status === "changed" && contentScore(x) === 0;
  const keep = (x: Entry) => kind === "all" || (kind === "changed" ? x.status !== "same" : kind === "content" ? isContent(x) : isMinor(x));
  const nContent = ch.templates.filter(isContent).length;
  const nMinor = ch.templates.filter(isMinor).length;
  const maxScore = Math.max(1, ...ch.templates.map(contentScore));

  const render = () => {
    const q = query.trim().toLowerCase().replace(/_/g, " ");
    list.replaceChildren(...index.frameworks.map((fw) => {
      const items = ch.templates.filter((x) => x.frameworks.includes(fw) && keep(x)
        && (!q || x.code.toLowerCase().replace(/_/g, " ").includes(q) || x.name.toLowerCase().includes(q)));
      if (sort === "size") items.sort((a, b) => contentScore(b) - contentScore(a) || a.code.localeCompare(b.code));
      return h("section", { class: "fw" },
        h("div", { class: "fw-head" }, h("h2", {}, fw), h("span", { class: "count" }, t("home.count", { n: items.length }))),
        items.length ? h("ul", { class: "tlist" }, items.map((x) => h("li", {},
          h("a", { class: "tl", href: href({ release: x.status === "removed" ? from : rel, page: "template", id: x.code, vs: x.status === "changed" ? from : undefined }) },
            h("span", { class: "tcode" }, tcode(x.code)), h("span", { class: "tname" }, x.name)),
          h("span", { class: "meta" },
            x.status === "changed" ? h("span", { class: "size-bar", title: t("ch.size.tip", { n: num(contentScore(x)) }), "aria-label": t("ch.size.tip", { n: num(contentScore(x)) }) },
              h("span", { style: `width:${Math.max(2, Math.round(Math.sqrt(contentScore(x) / maxScore) * 100))}%` })) : null,
            h("span", { class: `badge st-${x.status}` }, t(`ch.s.${x.status}` as K)), countChips(x))))) : h("p", { class: "hint" }, t("home.none")));
    }));
  };
  render();
  return h("main", { class: "page" },
    h("h1", {}, t("ch.title", { f: from, t: rel })),
    h("p", { class: "lead" }, t("ch.lead")),
    h("div", { class: "facts" },
      h("div", {}, h("span", { class: "k" }, t("ch.tot.templates")), h("span", { class: "v" },
        `+${num(tot.templates_added)} · −${num(tot.templates_removed)} · ${num(tot.templates_changed)} ${t("ch.s.changed")}`),
        h("span", { class: "hint block" }, t("ch.split", { c: num(nContent - (tot.templates_added ?? 0) - (tot.templates_removed ?? 0)), m: num(nMinor) }))),
      h("div", {}, h("span", { class: "k" }, t("ch.tot.cells")), h("span", { class: "v" },
        `+${num(tot.added)} · −${num(tot.removed)} · ${t("ch.c.dp", { n: num(tot.dp) })}`)),
      h("div", {}, h("span", { class: "k" }, t("ch.tot.rules")), h("span", { class: "v" },
        `+${num(tot.rulesAdded)} · −${num(tot.rulesRemoved)} · ${t("ch.c.rulesChanged", { n: num(tot.rulesChanged) })} · ${t("ch.c.rulesSeverity", { n: num(tot.rulesSeverity ?? 0) })}`)),
    ),
    h("div", { class: "filters" },
      h("label", { class: "check" }, t("ch.vs"), " ",
        h("select", { onchange: (e: Event) => go({ release: rel, page: "changes", vs: (e.target as HTMLSelectElement).value }) },
          [...options].reverse().map((o) => h("option", { value: o, selected: o === from }, `${t("release")} ${o}`)))),
      h("input", { type: "search", placeholder: t("ch.filter"), value: query, "aria-label": t("ch.filter"), oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; render(); } }),
      h("select", { "aria-label": t("ch.kind"), onchange: (e: Event) => { kind = (e.target as HTMLSelectElement).value as Kind; render(); } },
        (["content", "minor", "changed", "all"] as Kind[]).map((k) => h("option", { value: k, selected: k === kind }, t(`ch.kind.${k}` as K)))),
      h("select", { "aria-label": t("ch.sort"), onchange: (e: Event) => { sort = (e.target as HTMLSelectElement).value as Sort; render(); } },
        (["code", "size"] as Sort[]).map((k) => h("option", { value: k, selected: k === sort }, t(`ch.sort.${k}` as K)))),
    ),
    list,
  );
}
