import { cellHref, href, loadDescriptions, loadDpShard, loadReleases, loadRuleIndex, tcode } from "../data";
import { h } from "../dom";
import { lang, num, t } from "../i18n";
import { noteWidget } from "../notes";
import type { ReleaseIndex } from "../types";

type K = Parameters<typeof t>[0];

export async function datapointPage(index: ReleaseIndex, id: string): Promise<HTMLElement> {
  const rel = index.release;
  const v = Number(id);
  document.title = `${t("dpp.title", { v: id })} · Template Book`;
  const [shard, desc, rules, releases] = await Promise.all([
    loadDpShard(rel, v), loadDescriptions(rel), loadRuleIndex(rel).catch(() => []), loadReleases()]);
  const dp = shard.dps[id];
  if (!Number.isFinite(v) || !dp) {
    return h("main", { class: "page" }, h("h1", {}, t("dpp.title", { v: id })), h("p", { class: "notice info" }, t("dpp.notfound", { v: id, r: rel })));
  }
  const ruleBy = new Map(rules.map((r) => [r.code, r]));
  const byTemplate = new Map<string, string[]>();
  for (const [tpl, key] of dp.cells) byTemplate.set(tpl, [...(byTemplate.get(tpl) ?? []), key]);
  const names = new Map(index.templates.map((x) => [x.code, x.name]));
  const firstTemplate = dp.cells[0]?.[0];

  // history: the same data point id in every built release
  const history = await Promise.all(releases.releases.map(async (r) => {
    try { const s = await loadDpShard(r.code, v); return { r, e: s.dps[id] ?? null }; } catch { return { r, e: null }; }
  }));
  const sig = (e: { m: string | null; d: [string, string][] } | null) => (e ? [e.m, ...e.d.map(([a, b]) => `${a}=${b}`)].join(" ") : "");

  const coord = (name: Node | string, value: Node | string, codes: string, extra?: Node | null) =>
    h("li", { class: "coord-row" }, h("div", { class: "coord-main" },
      h("div", { class: "coord-line" }, h("span", { class: "coord-name" }, name), value ? [h("span", { class: "coord-eq" }, "="), h("span", { class: "coord-val" }, value)] : null),
      h("div", { class: "coord-codes" }, codes), extra ?? null));

  return h("main", { class: "page" },
    h("nav", { class: "crumbs" }, h("a", { href: href({ release: rel, page: "home" }) }, t("nav.templates")), "›", t("t.dp")),
    h("h1", {}, t("dpp.title", { v: id })),
    h("p", { class: "lead" }, t("dpp.lead")),
    noteWidget("dp", id, rel, [dp.m ? shard.dict.metrics[dp.m] ?? dp.m : "", ...dp.d.map(([, m]) => shard.dict.members[m] ?? m)].filter(Boolean).join(" · ")),

    h("section", { class: "coord-section" }, h("h3", {}, t("t.metric")),
      h("ul", { class: "coord-list" }, coord(
        dp.m ? h("a", { class: "quiet", href: href({ release: rel, page: "metric", id: dp.m }) }, shard.dict.metrics[dp.m] ?? dp.m) : "?", "", dp.m ?? "",
        dp.m && desc.metrics[dp.m] ? h("details", { class: "desc" }, h("summary", {}, t("t.definition")), h("p", {}, desc.metrics[dp.m])) : null))),
    h("section", { class: "coord-section" }, h("h3", {}, t("nav.dims"), h("span", { class: "n" }, String(dp.d.length))),
      h("ul", { class: "coord-list" }, dp.d.map(([d, m]) => coord(
        h("a", { class: "quiet", href: href({ release: rel, page: "dim", id: d }) }, shard.dict.dims[d] ?? d), shard.dict.members[m] ?? m, `${d} = ${m}`,
        desc.members[m] ? h("details", { class: "desc" }, h("summary", {}, t("t.definition")), h("p", {}, desc.members[m])) : null)))),

    h("h2", {}, t("dpp.cells", { n: num(byTemplate.size) })),
    h("ul", { class: "tlist" }, [...byTemplate.entries()].map(([tpl, keys]) => h("li", {},
      h("a", { class: "tl", href: href({ release: rel, page: "template", id: tpl }) }, h("span", { class: "tcode" }, tcode(tpl)), h("span", { class: "tname" }, names.get(tpl) ?? "")),
      h("div", { class: "cells" }, keys.map((k) => {
        const [r, c, s] = k.split("|");
        return h("a", { class: "chip mono", href: cellHref(rel, tpl, k) }, `${r ? "r" + r : "r*"} c${c}${s ? " s" + s : ""}`);
      }))))),

    h("h2", {}, t("dpp.rules", { n: num(dp.rules.length) })),
    dp.rules.length ? h("div", { class: "table-scroll" }, h("table", { class: "list" }, h("tbody", {}, dp.rules.map((code) => {
      const r = ruleBy.get(code);
      return h("tr", {},
        h("td", { class: "nowrap" },
          r ? h("span", { class: `sev ${!r.active ? "inactive" : r.severity === "error" ? "error" : "warning"}` }) : null, " ",
          h("a", { class: "mono", href: href({ release: rel, page: "template", id: r?.tables.find((x) => byTemplate.has(x)) ?? firstTemplate, rule: code }) }, code),
          r ? [h("br"), h("span", { class: "hint" }, t((r.type === "precondition" ? "r.kind.precondition" : `r.kind.${r.source}`) as K))] : null),
        h("td", {}, r ? r.plain[lang()] ?? r.plain.de : ""));
    })))) : h("p", { class: "hint" }, t("r.none")),

    h("h2", {}, t("dpp.history")),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, t("release")), h("th", {}, t("dpp.codes")), h("th", { class: "num" }, t("d.col.cells")))),
      h("tbody", {}, history.map(({ r, e }, i) => {
        const prev = history[i - 1]?.e ?? null;
        const changed = i > 0 && e && prev && sig(e) !== sig(prev);
        return h("tr", { class: e ? "" : "unused" },
          h("td", { class: "nowrap" }, e ? h("a", { href: href({ release: r.code, page: "dp", id }) }, r.code) : r.code, r.code === rel ? " ●" : ""),
          h("td", {}, e ? h("code", { class: changed ? "changed-code" : "" }, sig(e)) : t("dpp.absent")),
          h("td", { class: "num" }, e ? num(e.cells.length) : "–"));
      })))),
  );
}
