import { cellHref, getJSON, href, loadDescriptions, tcode } from "../data";
import { h } from "../dom";
import { num, periodKey, t } from "../i18n";
import type { DimDetail, DimIndexEntry, MetricDetail, MetricIndexEntry, ReleaseIndex, Usage } from "../types";

type K = Parameters<typeof t>[0];
const periodShort = (p: string | null) => (p ? t(`period.short.${periodKey(p)}` as K) : "–");

let listQuery = "";
let listFw = "";

function fwFilter(index: ReleaseIndex, onChange: () => void): HTMLElement {
  return h("select", { "aria-label": t("framework"), onchange: (e: Event) => { listFw = (e.target as HTMLSelectElement).value; onChange(); } },
    h("option", { value: "" }, t("d.both", { f: index.frameworks.join(t("and")) })),
    index.frameworks.map((f) => h("option", { value: f, selected: f === listFw }, t("d.only", { f }))));
}

// ---------------------------------------------------------------- lists

export async function dimsPage(index: ReleaseIndex): Promise<HTMLElement> {
  const rel = index.release;
  const dims = await getJSON<DimIndexEntry[]>(`${rel}/dictionary/dimensions.json`);
  const body = h("tbody");
  const render = () => {
    const q = listQuery.toLowerCase();
    const rows = dims.filter((d) => (!listFw || d.frameworks.includes(listFw)) &&
      (!q || d.code.toLowerCase().includes(q) || (d.label ?? "").toLowerCase().includes(q) || (d.domainLabel ?? "").toLowerCase().includes(q)))
      .sort((a, b) => b.cells - a.cells);
    body.replaceChildren(...rows.map((d) => h("tr", {},
      h("td", {}, h("a", { href: href({ release: rel, page: "dim", id: d.code }) }, d.label ?? d.code), h("br"), h("code", {}, d.code)),
      h("td", {}, d.domainLabel ?? "–", d.domain ? [h("br"), h("code", {}, d.domain)] : null),
      h("td", { class: "num" }, `${num(d.usedMembers)} / ${num(d.domainSize)}`),
      h("td", { class: "num" }, num(d.templates)),
      h("td", { class: "num" }, num(d.cells)),
      h("td", {}, d.frameworks.join(", ")),
    )));
  };
  render();
  return h("main", { class: "page" },
    h("h1", {}, t("d.title")),
    h("p", { class: "lead" }, t("d.lead"), h("a", { href: href({ release: rel, page: "model" }) }, t("d.more")), "."),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: t("d.search"), value: listQuery, "aria-label": t("d.searchlabel"),
        oninput: (e: Event) => { listQuery = (e.target as HTMLInputElement).value; render(); } }),
      fwFilter(index, render)),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, t("d.col.dim")), h("th", {}, t("d.col.domain")), h("th", { class: "num", title: t("d.col.members.tip") }, t("d.col.members")),
        h("th", { class: "num" }, t("d.col.templates")), h("th", { class: "num" }, t("d.col.cells")), h("th", {}, t("d.col.fw")))),
      body)),
  );
}

export async function metricsPage(index: ReleaseIndex): Promise<HTMLElement> {
  const rel = index.release;
  const mets = await getJSON<MetricIndexEntry[]>(`${rel}/dictionary/metrics.json`);
  const body = h("tbody");
  const render = () => {
    const q = listQuery.toLowerCase();
    const rows = mets.filter((m) => (!listFw || m.frameworks.includes(listFw)) && (!q || m.code.toLowerCase().includes(q) || (m.label ?? "").toLowerCase().includes(q)))
      .sort((a, b) => b.cells - a.cells);
    body.replaceChildren(...rows.map((m) => h("tr", {},
      h("td", {}, h("a", { href: href({ release: rel, page: "metric", id: m.code }) }, m.label ?? m.code), h("br"), h("code", {}, m.code)),
      h("td", {}, m.datatype ?? "–"),
      h("td", {}, periodShort(m.period)),
      h("td", { class: "num" }, num(m.templates)),
      h("td", { class: "num" }, num(m.cells)),
      h("td", {}, m.frameworks.join(", ")),
    )));
  };
  render();
  return h("main", { class: "page" },
    h("h1", {}, t("m.title")),
    h("p", { class: "lead" }, t("m.lead")),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: t("m.search"), value: listQuery, "aria-label": t("m.searchlabel"),
        oninput: (e: Event) => { listQuery = (e.target as HTMLInputElement).value; render(); } }),
      fwFilter(index, render)),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, t("m.col.metric")), h("th", {}, t("m.col.datatype")), h("th", {}, t("m.col.period")),
        h("th", { class: "num" }, t("d.col.templates")), h("th", { class: "num" }, t("d.col.cells")), h("th", {}, t("d.col.fw")))),
      body)),
  );
}

// ---------------------------------------------------------------- details

function usageSection(index: ReleaseIndex, usage: Usage[], memberLabel?: (code: string) => string | null): HTMLElement {
  const rel = index.release;
  return h("section", {},
    h("h2", {}, t("u.usage", { n: num(usage.length) })),
    index.frameworks.map((fw) => {
      const list = usage.filter((u) => u.frameworks.includes(fw));
      if (!list.length) return null;
      return h("details", { class: "usage", open: list.length <= 15 },
        h("summary", {}, t("u.summary", { f: fw, t: num(list.length), c: num(list.reduce((s, u) => s + u.count, 0)) })),
        h("ul", { class: "tlist" }, list.map((u) => h("li", {},
          h("a", { class: "tl", href: href({ release: rel, page: "template", id: u.template }) }, h("span", { class: "tcode" }, tcode(u.template)), h("span", { class: "tname" }, u.name ?? "")),
          h("span", { class: "meta" }, t("u.cells", { n: num(u.count) })),
          h("div", { class: "cells" },
            u.cells.map(([key, mem]) => {
              const [r, c, s] = key.split("|");
              const label = `${r ? "r" + r : "r*"} ${"c" + c}${s ? " s" + s : ""}`;
              return h("a", { class: "chip mono", href: cellHref(rel, u.template, key), title: mem ? memberLabel?.(mem) ?? mem : "" }, label);
            }),
            u.count > u.cells.length ? h("span", { class: "muted" }, t("u.more", { n: num(u.count - u.cells.length) })) : null),
        ))));
    }),
  );
}

export async function dimPage(index: ReleaseIndex, code: string): Promise<HTMLElement> {
  const rel = index.release;
  const [d, desc] = await Promise.all([getJSON<DimDetail>(`${rel}/dictionary/dim/${code}.json`), loadDescriptions(rel)]);
  document.title = `${d.label ?? code} · template-book`;
  const labelOf = new Map(d.members.map((m) => [m.code, m.label]));
  const memberBody = h("tbody");
  let q = "";
  let onlyUsed = d.members.some((m) => m.used > 0) && d.members.length > 40;
  const renderMembers = () => memberBody.replaceChildren(...d.members
    .filter((m) => (!onlyUsed || m.used > 0) && (!q || m.code.toLowerCase().includes(q) || (m.label ?? "").toLowerCase().includes(q)))
    .map((m) => h("tr", { class: m.used ? "" : "unused" },
      h("td", {}, m.label ?? "–", desc.members[m.code] ? h("details", { class: "desc" }, h("summary", {}, t("t.definition")), h("p", {}, desc.members[m.code])) : null),
      h("td", {}, h("code", {}, m.code)),
      h("td", { class: "num" }, m.used ? num(m.used) : "–"),
    )));
  renderMembers();
  const used = d.members.filter((m) => m.used > 0).length;

  return h("main", { class: "page" },
    h("nav", { class: "crumbs" }, h("a", { href: href({ release: rel, page: "dims" }) }, t("nav.dims")), "›", d.code),
    h("h1", {}, d.label ?? d.code, " ", h("code", {}, d.code)),
    h("p", { class: "lead" }, t("dd.lead")),
    d.description ? h("blockquote", {}, d.description) : null,
    h("div", { class: "facts" },
      h("div", {}, h("span", { class: "k" }, t("dd.domain")), h("span", { class: "v" }, d.domain.label ?? "–", " ", h("code", {}, d.domain.code ?? ""))),
      h("div", {}, h("span", { class: "k" }, t("dd.used")), h("span", { class: "v" }, t("dd.usedOf", { u: num(used), n: num(d.members.length) }))),
      h("div", {}, h("span", { class: "k" }, t("d.col.templates")), h("span", { class: "v" }, num(d.usage.length))),
      h("div", {}, h("span", { class: "k" }, t("d.col.cells")), h("span", { class: "v" }, num(d.usage.reduce((s, u) => s + u.count, 0)))),
    ),
    d.domain.description ? h("p", {}, h("span", { class: "muted" }, `${t("dd.domain")}: `), d.domain.description) : null,
    h("section", {},
      h("h2", {}, t("dd.members")),
      h("div", { class: "filters" },
        h("input", { type: "search", placeholder: t("dd.search"), "aria-label": t("dd.searchlabel"), oninput: (e: Event) => { q = (e.target as HTMLInputElement).value.toLowerCase(); renderMembers(); } }),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: onlyUsed, onchange: (e: Event) => { onlyUsed = (e.target as HTMLInputElement).checked; renderMembers(); } }),
          t("dd.onlyused", { f: index.frameworks.join("/") }))),
      h("div", { class: "table-scroll" }, h("table", { class: "list" },
        h("thead", {}, h("tr", {}, h("th", {}, t("t.member")), h("th", {}, t("dd.code")), h("th", { class: "num" }, t("d.col.cells")))), memberBody)),
    ),
    usageSection(index, d.usage, (c) => labelOf.get(c) ?? null),
  );
}

export async function metricPage(index: ReleaseIndex, code: string): Promise<HTMLElement> {
  const rel = index.release;
  const m = await getJSON<MetricDetail>(`${rel}/dictionary/metric/${code}.json`);
  document.title = `${m.label ?? code} · template-book`;
  return h("main", { class: "page" },
    h("nav", { class: "crumbs" }, h("a", { href: href({ release: rel, page: "metrics" }) }, t("nav.metrics")), "›", m.code),
    h("h1", {}, m.label ?? m.code, " ", h("code", {}, m.code)),
    h("p", { class: "lead" }, t("md.lead")),
    m.description ? h("blockquote", {}, m.description) : null,
    h("div", { class: "facts" },
      h("div", {}, h("span", { class: "k" }, t("m.col.datatype")), h("span", { class: "v" }, m.datatype ?? "–")),
      h("div", {}, h("span", { class: "k" }, t("m.col.period")), h("span", { class: "v" }, periodShort(m.period))),
      h("div", {}, h("span", { class: "k" }, t("d.col.templates")), h("span", { class: "v" }, num(m.usage.length))),
      h("div", {}, h("span", { class: "k" }, t("d.col.cells")), h("span", { class: "v" }, num(m.usage.reduce((s, u) => s + u.count, 0)))),
    ),
    usageSection(index, m.usage),
  );
}
