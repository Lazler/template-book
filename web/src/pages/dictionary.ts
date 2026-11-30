import { cellHref, getJSON, href, loadDescriptions, tcode } from "../data";
import { h } from "../dom";
import type { DimDetail, DimIndexEntry, MetricDetail, MetricIndexEntry, ReleaseIndex, Usage } from "../types";

const PERIOD_DE: Record<string, string> = { Stock: "Bestand", Flow: "Bewegung" };

let listQuery = "";
let listFw = "";

function fwFilter(index: ReleaseIndex, onChange: () => void): HTMLElement {
  return h("select", { "aria-label": "Rahmenwerk", onchange: (e: Event) => { listFw = (e.target as HTMLSelectElement).value; onChange(); } },
    h("option", { value: "" }, "FINREP und COREP"),
    index.frameworks.map((f) => h("option", { value: f, selected: f === listFw }, `nur ${f}`)));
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
      h("td", { class: "num" }, `${d.usedMembers} / ${d.domainSize}`),
      h("td", { class: "num" }, String(d.templates)),
      h("td", { class: "num" }, d.cells.toLocaleString("de-DE")),
      h("td", {}, d.frameworks.join(", ")),
    )));
  };
  render();
  return h("main", { class: "page" },
    h("h1", {}, "Dimensionen"),
    h("p", { class: "lead" }, "Eine Dimension ist eine Frage, die einen Wert genauer bestimmt (z. B. „Counterparty sector“). ",
      "Die möglichen Antworten sind die Member ihrer Domäne. Sortiert nach Anzahl der Zellen, die die Dimension verwenden. ",
      h("a", { href: href({ release: rel, page: "model" }) }, "Mehr zum Datenmodell"), "."),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: "Dimension oder Domäne suchen", value: listQuery, "aria-label": "Dimensionen durchsuchen",
        oninput: (e: Event) => { listQuery = (e.target as HTMLInputElement).value; render(); } }),
      fwFilter(index, render)),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, "Dimension"), h("th", {}, "Domäne"), h("th", { class: "num", title: "verwendete / alle Member der Domäne" }, "Member"),
        h("th", { class: "num" }, "Bögen"), h("th", { class: "num" }, "Zellen"), h("th", {}, "Rahmenwerk"))),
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
      h("td", {}, m.period ? PERIOD_DE[m.period[0].toUpperCase() + m.period.slice(1).toLowerCase()] ?? m.period : "–"),
      h("td", { class: "num" }, String(m.templates)),
      h("td", { class: "num" }, m.cells.toLocaleString("de-DE")),
      h("td", {}, m.frameworks.join(", ")),
    )));
  };
  render();
  return h("main", { class: "page" },
    h("h1", {}, "Metriken"),
    h("p", { class: "lead" }, "Eine Metrik sagt, was gemessen wird – z. B. ein Buchwert oder ein Eigenmittelbetrag – und legt Datentyp und Periode fest. ",
      "Jeder Datenpunkt hat genau eine Metrik."),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: "Metrik suchen", value: listQuery, "aria-label": "Metriken durchsuchen",
        oninput: (e: Event) => { listQuery = (e.target as HTMLInputElement).value; render(); } }),
      fwFilter(index, render)),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, "Metrik"), h("th", {}, "Datentyp"), h("th", {}, "Periode"), h("th", { class: "num" }, "Bögen"), h("th", { class: "num" }, "Zellen"), h("th", {}, "Rahmenwerk"))),
      body)),
  );
}

// ---------------------------------------------------------------- details

function usageSection(index: ReleaseIndex, usage: Usage[], memberLabel?: (code: string) => string | null): HTMLElement {
  const rel = index.release;
  return h("section", {},
    h("h2", {}, `Verwendung in ${usage.length} Bögen`),
    index.frameworks.map((fw) => {
      const list = usage.filter((u) => u.frameworks.includes(fw));
      if (!list.length) return null;
      return h("details", { class: "usage", open: list.length <= 15 },
        h("summary", {}, `${fw}: ${list.length} Bögen, ${list.reduce((s, u) => s + u.count, 0).toLocaleString("de-DE")} Zellen`),
        h("ul", { class: "tlist" }, list.map((u) => h("li", {},
          h("a", { class: "tl", href: href({ release: rel, page: "template", id: u.template }) }, h("span", { class: "tcode" }, tcode(u.template)), h("span", { class: "tname" }, u.name ?? "")),
          h("span", { class: "meta" }, `${u.count} Zellen`),
          h("div", { class: "cells" },
            u.cells.map(([key, mem]) => {
              const [r, c, s] = key.split("|");
              const label = `${r ? "r" + r : "r*"} ${"c" + c}${s ? " s" + s : ""}`;
              return h("a", { class: "chip mono", href: cellHref(rel, u.template, key), title: mem ? memberLabel?.(mem) ?? mem : "" }, label);
            }),
            u.count > u.cells.length ? h("span", { class: "muted" }, ` … und ${u.count - u.cells.length} weitere`) : null),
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
      h("td", {}, m.label ?? "–", desc.members[m.code] ? h("details", { class: "desc" }, h("summary", {}, "Definition"), h("p", {}, desc.members[m.code])) : null),
      h("td", {}, h("code", {}, m.code)),
      h("td", { class: "num" }, m.used ? m.used.toLocaleString("de-DE") : "–"),
    )));
  renderMembers();
  const used = d.members.filter((m) => m.used > 0).length;

  return h("main", { class: "page" },
    h("nav", { class: "crumbs" }, h("a", { href: href({ release: rel, page: "dims" }) }, "Dimensionen"), " › ", d.code),
    h("h1", {}, d.label ?? d.code, " ", h("code", {}, d.code)),
    h("p", { class: "lead" }, "Dimension: eine Frage, die den Wert einer Zelle näher bestimmt. Jede Zelle, die diese Dimension trägt, beantwortet sie mit genau einem Member."),
    d.description ? h("blockquote", {}, d.description) : null,
    h("div", { class: "facts" },
      h("div", {}, h("span", { class: "k" }, "Domäne"), h("span", { class: "v" }, d.domain.label ?? "–", " ", h("code", {}, d.domain.code ?? ""))),
      h("div", {}, h("span", { class: "k" }, "Member verwendet"), h("span", { class: "v" }, `${used} von ${d.members.length}`)),
      h("div", {}, h("span", { class: "k" }, "Bögen"), h("span", { class: "v" }, String(d.usage.length))),
      h("div", {}, h("span", { class: "k" }, "Zellen"), h("span", { class: "v" }, d.usage.reduce((s, u) => s + u.count, 0).toLocaleString("de-DE"))),
    ),
    d.domain.description ? h("p", {}, h("span", { class: "muted" }, "Domäne: "), d.domain.description) : null,
    h("section", {},
      h("h2", {}, "Member (mögliche Ausprägungen)"),
      h("div", { class: "filters" },
        h("input", { type: "search", placeholder: "Member suchen", "aria-label": "Member durchsuchen", oninput: (e: Event) => { q = (e.target as HTMLInputElement).value.toLowerCase(); renderMembers(); } }),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: onlyUsed, onchange: (e: Event) => { onlyUsed = (e.target as HTMLInputElement).checked; renderMembers(); } }),
          " nur in FINREP/COREP verwendete")),
      h("div", { class: "table-scroll" }, h("table", { class: "list" },
        h("thead", {}, h("tr", {}, h("th", {}, "Member"), h("th", {}, "Code"), h("th", { class: "num" }, "Zellen"))), memberBody)),
    ),
    usageSection(index, d.usage, (c) => labelOf.get(c) ?? null),
  );
}

export async function metricPage(index: ReleaseIndex, code: string): Promise<HTMLElement> {
  const rel = index.release;
  const m = await getJSON<MetricDetail>(`${rel}/dictionary/metric/${code}.json`);
  document.title = `${m.label ?? code} · template-book`;
  return h("main", { class: "page" },
    h("nav", { class: "crumbs" }, h("a", { href: href({ release: rel, page: "metrics" }) }, "Metriken"), " › ", m.code),
    h("h1", {}, m.label ?? m.code, " ", h("code", {}, m.code)),
    h("p", { class: "lead" }, "Metrik: was gemessen wird. Sie legt Datentyp und Periode fest; die Dimensionen der Zelle sagen, wovon."),
    m.description ? h("blockquote", {}, m.description) : null,
    h("div", { class: "facts" },
      h("div", {}, h("span", { class: "k" }, "Datentyp"), h("span", { class: "v" }, m.datatype ?? "–")),
      h("div", {}, h("span", { class: "k" }, "Periode"), h("span", { class: "v" }, m.period ? PERIOD_DE[m.period[0].toUpperCase() + m.period.slice(1).toLowerCase()] ?? m.period : "–")),
      h("div", {}, h("span", { class: "k" }, "Bögen"), h("span", { class: "v" }, String(m.usage.length))),
      h("div", {}, h("span", { class: "k" }, "Zellen"), h("span", { class: "v" }, m.usage.reduce((s, u) => s + u.count, 0).toLocaleString("de-DE"))),
    ),
    usageSection(index, m.usage),
  );
}
