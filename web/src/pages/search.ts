import { loadCellIndex, searchCells } from "../cellsearch";
import { cellHref, href, tcode, type Route } from "../data";
import { h } from "../dom";
import { num, t } from "../i18n";
import type { ReleaseIndex } from "../types";

const MAX = 600;

/** Mark the search words in a text (safe: text nodes only). */
function mark(text: string, terms: string[]): (Node | string)[] {
  const lower = text.toLowerCase();
  const spans: [number, number][] = [];
  for (const term of terms) { let i = lower.indexOf(term); while (i >= 0) { spans.push([i, i + term.length]); i = lower.indexOf(term, i + term.length); } }
  spans.sort((a, b) => a[0] - b[0]);
  const out: (Node | string)[] = [];
  let pos = 0;
  for (const [a, b] of spans) { if (a < pos) continue; out.push(text.slice(pos, a), h("mark", {}, text.slice(a, b))); pos = b; }
  out.push(text.slice(pos));
  return out;
}

export async function searchPage(index: ReleaseIndex, route: Route, go: (r: Route, replace?: boolean) => void): Promise<HTMLElement> {
  const rel = index.release;
  const q = route.id ?? "";
  document.title = `${t("sr.title", { q })} · template-book`;
  const cells = await loadCellIndex(rel);
  const terms = q.toLowerCase().split(/\s+/).filter((x) => x.length > 1);
  const hits = searchCells(cells, q);
  const names = new Map(index.templates.map((x) => [x.code, x.name]));
  const byTpl = new Map<string, typeof hits>();
  for (const c of hits.slice(0, MAX)) byTpl.set(c.template, [...(byTpl.get(c.template) ?? []), c]);

  const input = h("input", { type: "search", value: q, placeholder: t("sr.placeholder"), "aria-label": t("sr.placeholder"),
    onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === "Enter") go({ release: rel, page: "search", id: (e.target as HTMLInputElement).value.trim() }, true); } });
  return h("main", { class: "page" },
    h("h1", {}, t("sr.title", { q })),
    h("p", { class: "lead" }, t("sr.lead")),
    h("div", { class: "filters" }, input, h("span", { class: "hint" }, t("sr.count", { n: num(hits.length), t: num(new Set(hits.map((x) => x.template)).size) }))),
    hits.length > MAX ? h("p", { class: "hint" }, t("sr.capped", { n: num(MAX) })) : null,
    !hits.length ? h("p", { class: "notice info" }, t("sr.none")) : null,
    [...byTpl.entries()].map(([tpl, list]) => h("section", { class: "search-group" },
      h("h2", {}, h("a", { class: "tl", href: href({ release: rel, page: "template", id: tpl }) }, h("span", { class: "tcode" }, tcode(tpl)), h("span", { class: "tname" }, names.get(tpl) ?? ""))),
      h("ul", { class: "coord-list" }, list.map((c) => h("li", { class: "coord-row" },
        h("div", { class: "coord-main" },
          h("div", { class: "coord-line" }, h("a", { class: "mono", href: cellHref(rel, tpl, c.key) }, `r${c.row || "*"} c${c.col}`),
            h("span", {}, ...mark([c.rowLabel, c.colLabel].filter(Boolean).join(" · "), terms))),
          h("div", { class: "coord-codes" }, ...mark([c.metric, ...c.members].join(" · "), terms)))))))),
  );
}
