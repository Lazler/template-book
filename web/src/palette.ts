// Command palette (Ctrl/⌘ K or /): one search over templates, row and column labels, dimensions,
// members, metrics and rule codes; a typed cell coordinate opens the cell directly.
import { getJSON, loadDescriptions, loadRuleIndex, tcode, type Route } from "./data";
import { loadCellIndex, searchCells, type CellHit } from "./cellsearch";
import { h } from "./dom";
import { lang, t } from "./i18n";
import type { Descriptions, DimIndexEntry, MetricIndexEntry, ReleaseIndex, RuleIndexEntry } from "./types";

interface SearchIndex { h: [string, "r" | "c" | "s", string, string][]; m: [string, string | null, string][]; r: [string, string[]][] }
interface Result { group: Group; main: string; side?: string; route?: Route; run?: () => void }
export interface Command { label: string; keys?: string; run: () => void }

type Group = "cell" | "templates" | "cellhits" | "headers" | "dims" | "members" | "metrics" | "rules" | "dps" | "defs" | "ruletext" | "commands";
const GROUPS: Group[] = ["cell", "dps", "templates", "cellhits", "headers", "dims", "members", "metrics", "rules", "defs", "ruletext", "commands"];
const groupName = (g: Group) => t(`g.${g}` as Parameters<typeof t>[0]);
const LIMIT = 8;

function norm(s: string): string { return s.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim(); }

/** "F 01.01 r0020 c0010", "{F_01.01, r0020, c0010}", "c 07.00.a r70 c10" */
function parseCoordinate(q: string, index: ReleaseIndex): Route | null {
  const m = q.match(/\b([a-z])[\s_]?(\d{2}\.\d{2}(?:\.[a-z0-9]+)*)\b[\s,]*(?:r\s?(\d{1,4}|\*))?[\s,]*(?:c\s?(\d{1,4}))?[\s,]*(?:s\s?(\d{1,4}))?/i);
  if (!m) return null;
  const code = `${m[1].toUpperCase()}_${m[2]}`;
  const t = index.templates.find((x) => x.code.toLowerCase() === code.toLowerCase());
  if (!t || (!m[3] && !m[4])) return null;
  const pad = (v?: string) => (v && v !== "*" ? v.padStart(v.length <= 3 ? 4 : v.length, "0") : v === "*" ? "" : undefined);
  return { release: index.release, page: "template", id: t.code, row: pad(m[3]), col: pad(m[4]), sheet: pad(m[5]) };
}

/** Part of a long text around the first search term. */
function snippet(text: string, terms: string[], width = 110): string {
  const i = Math.max(0, ...terms.map((t) => text.toLowerCase().indexOf(t)).filter((x) => x >= 0).slice(0, 1));
  const start = Math.max(0, i - 30);
  const out = text.slice(start, start + width).replace(/\s+/g, " ");
  return (start ? "…" : "") + out + (start + width < text.length ? "…" : "");
}

function highlight(text: string, terms: string[]): (Node | string)[] {
  if (!terms.length) return [text];
  const lower = text.toLowerCase();
  const marks: [number, number][] = [];
  for (const t of terms) { const i = lower.indexOf(t); if (i >= 0) marks.push([i, i + t.length]); }
  marks.sort((a, b) => a[0] - b[0]);
  const out: (Node | string)[] = [];
  let pos = 0;
  for (const [a, b] of marks) { if (a < pos) continue; out.push(text.slice(pos, a), h("mark", {}, text.slice(a, b))); pos = b; }
  out.push(text.slice(pos));
  return out;
}

export async function openPalette(index: ReleaseIndex, go: (r: Route) => void, commands: Command[]): Promise<void> {
  if (document.querySelector(".overlay")) return;
  const rel = index.release;
  const restore = document.activeElement as HTMLElement | null;
  const input = h("input", { type: "text", placeholder: t("pal.placeholder"), "aria-label": t("search"), autocomplete: "off", spellcheck: "false" });
  const list = h("div", { class: "dialog-body", role: "listbox", id: "pal-list" });
  const status = h("span", { class: "hint" }, "");
  const overlay = h("div", { class: "overlay", role: "dialog", "aria-modal": "true", "aria-label": t("pal.label"),
    onclick: (e: Event) => { if (e.target === overlay) close(); } },
    h("div", { class: "dialog" },
      h("div", { class: "dialog-head" }, h("span", { "aria-hidden": "true" }, "⌕"), input, h("kbd", {}, "Esc")),
      list,
      h("div", { class: "dialog-foot" }, h("span", {}, h("kbd", {}, "↑"), " ", h("kbd", {}, "↓"), " ", t("pal.select")), h("span", {}, h("kbd", {}, "↵"), " ", t("pal.open")), status)));
  document.body.appendChild(overlay);
  input.focus();

  let data: { s: SearchIndex; dims: DimIndexEntry[]; mets: MetricIndexEntry[] } | null = null;
  let cells: CellHit[] | null = null;
  let full: { desc: Descriptions; rules: RuleIndexEntry[]; memberDim: Map<string, [string | null, string]> } | null = null;
  let results: Result[] = [];
  let active = 0;
  const close = () => { overlay.remove(); restore?.focus?.(); };

  const run = (r: Result | undefined) => {
    if (!r) return;
    close();
    if (r.route) go(r.route);
    else r.run?.();
  };

  const render = () => {
    const q = norm(input.value);
    const terms = q.split(" ").filter(Boolean);
    const hit = (s: string) => { const n = norm(s); return terms.every((t) => n.includes(t)); };
    results = [];
    const coord = parseCoordinate(input.value, index);
    // a number (optionally "dp 123") opens the data point with that id
    const dpm = input.value.trim().match(/^(?:dp\s*)?(\d{2,8})$/i);
    if (dpm) results.push({ group: "dps", main: t("pal.dp", { v: dpm[1] }), route: { release: rel, page: "dp", id: dpm[1] } });
    if (coord) results.push({ group: "cell", main: t("pal.cell", { c: `{${tcode(coord.id!)}${coord.row !== undefined ? `, r${coord.row || "*"}` : ""}${coord.col ? `, c${coord.col}` : ""}}` }), route: coord });
    const push = (_group: Group, items: Result[]) => results.push(...items.slice(0, q ? LIMIT : 4));
    if (terms.length) {
      // cells by business terms (all words somewhere in metric, members, row or column label)
      if (cells && terms.length >= 2 && !coord && !dpm) {
        const hits = searchCells(cells, q);
        results.push(...hits.slice(0, 6).map((c) => ({
          group: "cellhits" as Group, main: [c.rowLabel, c.colLabel].filter(Boolean).join(" · ") || c.members.join(" · "),
          side: `${tcode(c.template)} r${c.row || "*"} c${c.col}`,
          route: { release: rel, page: "template", id: c.template, row: c.row, col: c.col } as Route })));
        if (hits.length > 6) results.push({ group: "cellhits", main: t("pal.allcells", { n: hits.length }), side: "↵",
          route: { release: rel, page: "search", id: input.value.trim() } as Route });
      }
      push("templates", index.templates.filter((t) => hit(`${t.code} ${t.name}`))
        .sort((a, b) => Number(!norm(a.code).startsWith(terms[0])) - Number(!norm(b.code).startsWith(terms[0])))
        .map((t) => ({ group: "templates", main: `${tcode(t.code)} ${t.name}`, side: t.frameworks.join(", "), route: { release: rel, page: "template", id: t.code } })));
      if (data) {
        push("headers", data.s.h.filter(([, , , label]) => hit(label)).map(([t, ax, code, label]) => ({
          group: "headers", main: label, side: `${tcode(t)} ${ax}${code}`, route: { release: rel, page: "template", id: t, hdr: ax + code } })));
        push("dims", data.dims.filter((d) => hit(`${d.code} ${d.label ?? ""}`)).map((d) => ({
          group: "dims", main: d.label ?? d.code, side: d.code, route: { release: rel, page: "dim", id: d.code } })));
        push("members", data.s.m.filter(([code, label]) => hit(`${code} ${label ?? ""}`)).map(([code, label, dim]) => ({
          group: "members", main: label ?? code, side: `${code} · ${dim}`, route: { release: rel, page: "dim", id: dim } })));
        push("metrics", data.mets.filter((m) => hit(`${m.code} ${m.label ?? ""}`)).map((m) => ({
          group: "metrics", main: m.label ?? m.code, side: m.code, route: { release: rel, page: "metric", id: m.code } })));
        push("rules", data.s.r.filter(([code]) => norm(code).includes(q.replace(/ /g, ""))).flatMap(([code, tables]) => tables.slice(0, 3).map((tb) => ({
          group: "rules", main: code, side: t("pal.in", { t: tcode(tb) }), route: { release: rel, page: "template", id: tb, rule: code } as Route }))));
      }
    }
    // full text: EBA definitions and rule texts (words of 3+ letters, only when nothing more specific matched)
    if (full && terms.some((x) => x.length >= 3) && !coord && !dpm) {
      const words = terms.filter((x) => x.length >= 2);
      const has = (txt: string | null | undefined) => !!txt && words.every((w) => txt.toLowerCase().includes(w));
      const defs: Result[] = [];
      const dimLabel = new Map(data?.dims.map((d) => [d.code, d.label]) ?? []);
      const metLabel = new Map(data?.mets.map((m) => [m.code, m.label]) ?? []);
      for (const [code, d] of Object.entries(full.desc.metrics)) if (has(d)) defs.push({ group: "defs", main: snippet(d, words), side: `${metLabel.get(code) ?? code} · ${t("g.metrics")}`, route: { release: rel, page: "metric", id: code } });
      for (const [code, d] of Object.entries(full.desc.dims)) if (has(d)) defs.push({ group: "defs", main: snippet(d, words), side: `${dimLabel.get(code) ?? code} · ${t("g.dims")}`, route: { release: rel, page: "dim", id: code } });
      for (const [code, d] of Object.entries(full.desc.members)) {
        const md = full.memberDim.get(code);
        if (md && has(d)) defs.push({ group: "defs", main: snippet(d, words), side: `${md[0] ?? code} · ${t("g.members")}`, route: { release: rel, page: "dim", id: md[1] } });
      }
      push("defs", defs);
      push("ruletext", full.rules.filter((r) => has(r.plain[lang()] ?? r.plain.de) || has(r.desc)).map((r) => ({
        group: "ruletext", main: snippet(has(r.desc) ? r.desc! : r.plain[lang()] ?? r.plain.de, words), side: r.code,
        route: r.tables[0] ? { release: rel, page: "template", id: r.tables[0], rule: r.code } as Route : { release: rel, page: "rules" } as Route })));
    }
    push("commands", commands.filter((c) => !terms.length || hit(c.label)).map((c) => ({ group: "commands", main: c.label, side: c.keys, run: c.run })));
    active = Math.min(active, Math.max(0, results.length - 1));
    status.textContent = data || !terms.length ? t("pal.hits", { n: results.length }) : t("pal.loading");
    list.replaceChildren(...GROUPS.flatMap((g) => {
      const items = results.map((r, i) => [r, i] as const).filter(([r]) => r.group === g);
      if (!items.length) return [];
      return [h("div", { class: "res-group" }, groupName(g)), ...items.map(([r, i]) =>
        h("div", { class: `res${i === active ? " active" : ""}`, role: "option", id: `pal-${i}`, "aria-selected": String(i === active),
          onmousemove: () => { if (active !== i) { active = i; render(); } }, onclick: () => run(r) },
          h("span", { class: "main" }, ...highlight(r.main, terms)), r.side ? h("span", { class: "side" }, r.side) : null))];
    }));
    input.setAttribute("aria-activedescendant", `pal-${active}`);
    list.querySelector(".res.active")?.scrollIntoView({ block: "nearest" });
  };

  input.addEventListener("input", () => { active = 0; render(); });
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(results.length - 1, active + 1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); render(); }
    else if (e.key === "Enter") { e.preventDefault(); run(results[active]); }
  });
  render();
  try {
    const [s, dims, mets] = await Promise.all([
      getJSON<SearchIndex>(`${rel}/search.json`), getJSON<DimIndexEntry[]>(`${rel}/dictionary/dimensions.json`), getJSON<MetricIndexEntry[]>(`${rel}/dictionary/metrics.json`)]);
    data = { s, dims, mets };
    Promise.all([loadDescriptions(rel), loadRuleIndex(rel)]).then(([desc, rules]) => {
      full = { desc, rules, memberDim: new Map(s.m.map(([code, label, dim]) => [code, [label, dim]])) };
      if (document.body.contains(overlay)) render();
    }).catch(() => { /* optional */ });
    loadCellIndex(rel).then((c) => { cells = c; if (document.body.contains(overlay)) render(); }).catch(() => { /* optional */ });
    if (document.body.contains(overlay)) render();
  } catch {
    status.textContent = t("pal.noindex");
  }
}

// ---------------------------------------------------------------- help

type K = Parameters<typeof t>[0];
function shortcuts(): [string, [string, string[]][]][] {
  const L = (k: K) => t(k);
  return [
    [L("h.everywhere"), [
      [L("h.search"), [`${L("k.ctrl")}/⌘`, "K"]], [L("h.search2"), ["/"]], [L("h.help"), ["?"]],
      [L("h.nav6"), ["1", "…", "8"]], [L("h.theme"), ["⇧", "D"]], [L("h.lang"), ["⇧", "L"]],
      [L("h.release"), [",", "."]], [L("h.esc"), ["Esc"]],
    ]],
    [L("h.template"), [
      [L("h.grid"), ["g"]], [L("h.move"), ["←", "↑", "→", "↓"]], [L("h.page"), [L("k.pgup"), L("k.pgdn")]], [L("h.homeend"), [L("k.home"), L("k.end")]],
      [L("h.sheet"), ["[", "]"]], [L("h.panel"), ["p"]], [L("h.vs"), ["v"]], [L("h.pinTpl"), ["s"]], [L("h.goto"), ["f"]], [L("h.compact"), ["x"]], [L("h.hideEmpty"), ["e"]], [L("h.band"), ["⇧", "R", "/", "C"]], [L("h.desk"), ["w"]], [L("h.tabs"), ["d", "r"]], [L("h.copycell"), ["c"]], [L("h.copylink"), ["l"]],
    ]],
    [L("h.rules"), [[L("h.next"), ["j", "k"]], [L("h.toggle"), ["o"]], [L("h.pin"), ["m"]]]],
  ];
}

export function openHelp(): void {
  if (document.querySelector(".overlay")) return;
  const restore = document.activeElement as HTMLElement | null;
  const closeBtn = h("button", { type: "button", class: "icon-btn", "aria-label": t("close") }, "✕");
  const overlay = h("div", { class: "overlay", role: "dialog", "aria-modal": "true", "aria-label": t("shortcuts") },
    h("div", { class: "dialog" },
      h("div", { class: "dialog-head" }, h("strong", { style: "flex:1" }, t("shortcuts")), closeBtn),
      h("div", { class: "dialog-body" }, h("div", { class: "help-grid" },
        shortcuts().map(([group, items]) => [h("h4", {}, group),
          items.map(([what, keys]) => [h("span", {}, what), h("span", { class: "keys" }, keys.map((k) => h("kbd", {}, k)))])])))));
  const close = () => { overlay.remove(); restore?.focus?.(); };
  closeBtn.addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "?") { e.preventDefault(); close(); } });
  document.body.appendChild(overlay);
  closeBtn.focus();
}
