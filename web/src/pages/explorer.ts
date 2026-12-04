import { href, loadRuleIndex, tcode, type Route } from "../data";
import { h } from "../dom";
import { lang, num, t } from "../i18n";
import type { ReleaseIndex, RuleIndexEntry } from "../types";

type K = Parameters<typeof t>[0];
const KINDS = ["user_defined", "hierarchy", "sign", "existence", "precondition"];
const kindOf = (r: RuleIndexEntry) => (r.type === "precondition" ? "precondition" : r.source);
const PAGE = 100;

const state = { q: "", kind: "", sev: "all" as "all" | "error" | "warning", inactive: false, partner: "", shown: PAGE };

export async function explorerPage(index: ReleaseIndex, route: Route, go: (r: Route) => void): Promise<HTMLElement> {
  const rel = index.release;
  const all = await loadRuleIndex(rel);
  document.title = `${t("rx.title")} · Template Book`;
  const tpl = route.tpl && index.templates.some((x) => x.code === route.tpl) ? route.tpl : "";
  if (!tpl) state.partner = "";
  if (route.id) state.q = route.id;  // #/<lang>/<rel>/rules/<rule code or text>
  const names = new Map(index.templates.map((x) => [x.code, x.name]));
  const listHost = h("div");
  const connHost = h("div");
  const countEl = h("span", { class: "hint" });

  const base = () => all.filter((r) => (state.inactive || r.active) && (!tpl || r.tables.includes(tpl)));

  const renderConnections = () => {
    if (!tpl) { connHost.replaceChildren(); return; }
    const counts = new Map<string, number>();
    for (const r of base()) for (const x of r.tables) if (x !== tpl) counts.set(x, (counts.get(x) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const max = top[0]?.[1] ?? 1;
    connHost.replaceChildren(h("section", { class: "card conn" },
      h("h3", {}, t("rx.conn", { t: tcode(tpl) })),
      h("p", { class: "hint" }, t("rx.connHint", { t: tcode(tpl) })),
      top.length ? h("ul", { class: "conn-list" }, top.slice(0, 40).map(([code, n]) => h("li", {},
        h("button", { type: "button", class: `conn-item${state.partner === code ? " on" : ""}`, "aria-pressed": String(state.partner === code), title: names.get(code) ?? "",
          onclick: () => { state.partner = state.partner === code ? "" : code; state.shown = PAGE; renderConnections(); renderList(); } },
          h("span", { class: "tcode" }, tcode(code)),
          h("span", { class: "bar" }, h("span", { style: `width:${Math.max(4, (100 * n) / max)}%` })),
          h("span", { class: "n" }, num(n)))))) : h("p", { class: "hint" }, "–")));
  };

  const renderList = () => {
    const q = state.q.trim().toLowerCase();
    const rows = base().filter((r) => (!state.kind || kindOf(r) === state.kind)
      && (state.sev === "all" || (r.active && (r.severity ?? "warning") === state.sev))
      && (!state.partner || r.tables.includes(state.partner))
      && (!q || r.code.toLowerCase().includes(q) || r.aliases.some((a) => a.toLowerCase().includes(q)) || (r.plain[lang()] ?? "").toLowerCase().includes(q)));
    countEl.textContent = t("rx.count", { n: num(rows.length) });
    listHost.replaceChildren(
      state.partner ? h("p", { class: "pinned-bar" }, t("rx.between", { a: tcode(tpl), b: tcode(state.partner) }),
        h("button", { type: "button", class: "btn small", onclick: () => { state.partner = ""; renderConnections(); renderList(); } }, t("rx.clear"))) : "",
      h("div", { class: "table-scroll" }, h("table", { class: "list rules-table" },
        h("thead", {}, h("tr", {}, h("th", {}, t("rx.col.rule")), h("th", {}, t("rx.col.templates")), h("th", {}, t("rx.col.text")))),
        h("tbody", {}, rows.slice(0, state.shown).map((r) => h("tr", {},
          h("td", { class: "nowrap" },
            h("span", { class: `sev ${!r.active ? "inactive" : r.severity === "error" ? "error" : "warning"}`, title: !r.active ? t("r.inactive") : r.severity === "error" ? t("r.error") : t("r.warning") }),
            " ", h("strong", { class: "mono" }, r.code), r.aliases.length ? h("span", { class: "hint" }, ` +${r.aliases.length}`) : null,
            h("br"), h("span", { class: "hint" }, t(`r.kind.${kindOf(r)}` as K)), r.modules.length ? h("span", { class: "hint" }, ` · ${r.modules.join(", ")}`) : null),
          h("td", {}, h("div", { class: "chips" }, r.tables.map((x) =>
            h("a", { class: `chip mono${x === tpl ? " local" : ""}`, href: href({ release: rel, page: "template", id: x, rule: r.code }), title: names.get(x) ?? "" }, tcode(x))))),
          h("td", {}, r.plain[lang()] ?? r.plain.de ?? ""),
        ))))),
      rows.length > state.shown ? h("button", { type: "button", class: "btn small more", onclick: () => { state.shown += PAGE * 3; renderList(); } }, t("r.more", { n: num(rows.length - state.shown) })) : "",
    );
  };

  const kindSel = h("select", { "aria-label": t("rx.kindLabel"), onchange: (e: Event) => { state.kind = (e.target as HTMLSelectElement).value; state.shown = PAGE; renderList(); } },
    h("option", { value: "" }, t("rx.allKinds")), KINDS.map((k) => h("option", { value: k, selected: k === state.kind }, t(`r.kind.${k}` as K))));
  const tplInput = h("select", { "aria-label": t("rx.tplLabel"), onchange: (e: Event) => go({ release: rel, page: "rules", tpl: (e.target as HTMLSelectElement).value || undefined }) },
    h("option", { value: "" }, t("rx.allTemplates")), index.templates.filter((x) => !x.abstract).map((x) => h("option", { value: x.code, selected: x.code === tpl }, `${tcode(x.code)} – ${x.name}`)));
  const sevSeg = h("div", { class: "seg", role: "group", "aria-label": t("r.sev") }, (["all", "error", "warning"] as const).map((v) =>
    h("button", { type: "button", "aria-pressed": String(state.sev === v), onclick: (e: Event) => {
      state.sev = v; state.shown = PAGE;
      (e.currentTarget as HTMLElement).parentElement!.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(["all", "error", "warning"][i] === v)));
      renderList();
    } }, v === "all" ? t("r.all") : v === "error" ? t("r.error") : t("r.warning"))));

  renderConnections();
  renderList();
  return h("main", { class: "page wide" },
    h("h1", {}, t("rx.title")),
    h("p", { class: "lead" }, t("rx.lead")),
    h("div", { class: "filters" },
      h("input", { type: "search", placeholder: t("rx.search"), value: state.q, "aria-label": t("rx.search"),
        oninput: (e: Event) => { state.q = (e.target as HTMLInputElement).value; state.shown = PAGE; renderList(); } }),
      tplInput, kindSel, sevSeg,
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: state.inactive, onchange: (e: Event) => { state.inactive = (e.target as HTMLInputElement).checked; renderConnections(); renderList(); } }), ` ${t("r.inactive")}`),
      countEl),
    connHost,
    listHost,
  );
}
