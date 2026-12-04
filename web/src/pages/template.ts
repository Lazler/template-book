import { href, parseRoute, loadDescriptions, loadTemplate, loadTemplateChanges, tcode, type Route } from "../data";
import { h } from "../dom";
import { num, periodKey, t } from "../i18n";
import { addRecent, copy, hideEmpty, isPinned, panelCollapsed, setHideEmpty, setPanelCollapsed, setTableCompact, tableCompact, toast, togglePin } from "../prefs";
import { noteWidget, notedCells, onNotesChange } from "../notes";
import { addToDesk } from "./desk";
import { downloadXlsx, type XCell, type XSheet } from "../xlsx";
import { openRule, refCode, rulePlain, ruleKind, resetRuleListPaging, ruleCells, ruleList, ruleListKey, type RuleHandlers } from "../rules";
import type { CellInfo, Descriptions, Header, Pair, RefSeg, ReleaseIndex, Rule, Source, Template, TemplateChanges } from "../types";

const AXIS_OF: Record<string, keyof Template["axes"]> = { r: "Y", c: "X", s: "Z" };
const key3 = (row?: string | null, col?: string | null, sheet?: string | null) => `${row ?? ""}|${col ?? ""}|${sheet ?? ""}`;
type At = { row: string; col: string; sheet: string };
type TKey = Parameters<typeof t>[0];

/** Where a coordinate comes from. Color is used for this and nothing else (same colors as in the table). */
function sourcePill(src: Source, at: At): HTMLElement {
  switch (src) {
    case "row": return h("span", { class: "pill row" }, at.row ? t("t.src.row", { c: at.row }) : t("t.src.openrow"));
    case "col": return h("span", { class: "pill col" }, t("t.src.col", { c: at.col }));
    case "sheet": return h("span", { class: "pill sheet" }, at.sheet ? t("t.src.sheet", { c: at.sheet }) : t("t.src.sheet0"));
    case "table": return h("span", { class: "pill neutral" }, t("t.src.table"));
    default: return h("span", { class: "pill neutral", title: t("t.src.none.tip") }, t("t.src.none"));
  }
}

const axisName = (letter: string) => t(letter === "r" ? "t.row" : letter === "c" ? "t.col" : "t.sheet");

/** Indentation per row; hierarchies with the total at the bottom would otherwise indent everything. */
function rowIndent(rows: Header[]): Map<number, number> {
  const pos = new Map(rows.map((r, i) => [r.id, i]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rootOf = (r: Header): Header => {
    let cur = r;
    for (let i = 0; i < 50 && cur.parent !== null && byId.has(cur.parent); i++) cur = byId.get(cur.parent)!;
    return cur;
  };
  const totalAtBottom = new Set<number>();
  for (const r of rows) { const root = rootOf(r); if (root.id !== r.id && pos.get(root.id)! > pos.get(r.id)!) totalAtBottom.add(root.id); }
  return new Map(rows.map((r) => { const root = rootOf(r); return [r.id, totalAtBottom.has(root.id) && r.id !== root.id ? r.depth - 1 : r.depth]; }));
}

type HeadCell = { hdr: Header; group: boolean; span: number; rowspan: number };
/** Column header rows: abstract ancestors become grouping cells; a label without groups above reaches up (rowspan). */
function headerRows(cols: Header[], all: Header[]): HeadCell[][] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const chains = cols.map((c) => {
    const chain: Header[] = [];
    let p = c.parent !== null ? byId.get(c.parent) : undefined;
    while (p) { if (p.abstract) chain.unshift(p); p = p.parent !== null ? byId.get(p.parent) : undefined; }
    return chain;
  });
  const levels = Math.max(0, ...chains.map((c) => c.length));
  const rows: HeadCell[][] = [];
  for (let lvl = 0; lvl <= levels; lvl++) {
    const row: HeadCell[] = [];
    let prev = -2;
    cols.forEach((col, i) => {
      const chain = chains[i];
      if (lvl < chain.length) {
        const last = row[row.length - 1];
        if (last?.group && last.hdr.id === chain[lvl].id && prev === i - 1) last.span++;
        else row.push({ hdr: chain[lvl], group: true, span: 1, rowspan: 1 });
        prev = i;
      } else if (lvl === chain.length) row.push({ hdr: col, group: false, span: 1, rowspan: levels - lvl + 1 });
    });
    rows.push(row);
  }
  return rows;
}

function ancestors(axis: Header[], hdr: Header): Header[] {
  const byId = new Map(axis.map((x) => [x.id, x]));
  const out: Header[] = [];
  let p = hdr.parent !== null ? byId.get(hdr.parent) : undefined;
  while (p && out.length < 50) { out.push(p); p = p.parent !== null ? byId.get(p.parent) : undefined; }
  return out;
}

const dl = (items: [string, Node | string | null | undefined][]) =>
  h("dl", { class: "kv" }, items.filter(([, v]) => v).map(([k, v]) => [h("dt", {}, k), h("dd", {}, v!)]));

// ---------------------------------------------------------------- the view

type PanelTab = "dp" | "rules" | "info" | "changes";

export class TemplateView {
  readonly el: HTMLElement;
  private route: Route;
  private hover: Rule | null = null;
  private tab: PanelTab = "dp";
  private cellEls = new Map<string, HTMLTableCellElement>();
  private grid: string[][] = [];   // row index -> column index -> cell key ("" if no data cell)
  private sheetShown: string | null = null;  // null: table not rendered yet
  private marked: { sel: string | null; hl: Set<string>; focus: string | null } = { sel: null, hl: new Set(), focus: null };
  private tableHost = h("div", { class: "table-host" });
  private panelHost = h("div", { class: "panel-host" });
  /** marked rows and columns ("r0150", "c0060"), shown as tinted bands across the table */
  private bands = new Set<string>();
  private sheetExpanded = false;  // mobile bottom sheet: half or full height
  private unsubNotes: () => void = onNotesChange(() => { if (this.el.isConnected) this.markNotes(); else this.unsubNotes(); });
  private toolbarHost = h("div");
  private tabsHost = h("div");
  /** release comparison (?vs=): loaded changes, and which release they belong to */
  private changes: TemplateChanges | null = null;
  private changesFor: string | null = null;

  private constructor(readonly index: ReleaseIndex, readonly t: Template, readonly desc: Descriptions, route: Route,
    private go: (r: Route, replace?: boolean) => void, readonly compare: string[], readonly embedded = false) {
    this.route = route;
    // embedded: inside a window on the desk – navigation stays in the window, no page title, panel starts closed
    this.el = h(embedded ? "div" : "main", { class: `workspace${embedded ? " embedded" : ""}${(embedded || panelCollapsed()) ? " panel-collapsed" : ""}` },
      h("section", { class: "sheet" }, embedded ? this.notices() : this.head(), this.toolbarHost, this.tabsHost, this.t.flags.IsAbstract ? null : this.tableHost),
      this.panelHost);
    this.paintPin();
    if (embedded) {
      // links inside the window (cells, headers, sheets, rule references) are handled by the window
      this.el.addEventListener("click", (e) => {
        const a = (e.target as HTMLElement).closest("a");
        const target = a?.getAttribute("href");
        if (!a || !target?.startsWith("#/") || e.ctrlKey || e.metaKey || e.shiftKey || a.target) return;
        e.preventDefault();
        const { lang: _l, ...r } = parseRoute(target);
        this.go(r);
      });
    }
    this.update(route);
  }

  static async create(route: Route, index: ReleaseIndex, go: (r: Route, replace?: boolean) => void, compare: string[] = [], embedded = false): Promise<TemplateView> {
    const [tpl, desc] = await Promise.all([loadTemplate(index.release, route.id!), loadDescriptions(index.release)]);
    addRecent(tpl.code);
    return new TemplateView(index, tpl, desc, route, go, compare, embedded);
  }

  /** Current route of this view (cell, sheet, rule), e.g. to remember a window's state. */
  get state(): Route { return this.route; }

  private pinButton = h("button", { type: "button", class: "pin", onclick: () => this.togglePinned() });
  private paintPin(): void {
    const on = isPinned(this.t.code);
    this.pinButton.textContent = on ? "★" : "☆";
    this.pinButton.classList.toggle("on", on);
    this.pinButton.setAttribute("aria-pressed", String(on));
    this.pinButton.title = `${on ? t("t.unpin2") : t("t.pin")} (s)`;
    this.pinButton.setAttribute("aria-label", t("t.pin.tip"));
  }
  /** Pin / unpin this template on the home page (key s). */
  togglePinned(): void { togglePin(this.t.code); this.paintPin(); }

  /** Comparison release in effect (only releases a diff was built for). */
  private vs(): string | null { return this.route.vs && this.compare.includes(this.route.vs) ? this.route.vs : null; }

  /** Turn the comparison with the previous release on or off (key v). */
  toggleCompare(): void {
    const prev = this.compare[this.compare.length - 1];
    if (!prev) return;
    this.go(this.link({ vs: this.vs() ? undefined : prev, row: this.route.row, col: this.route.col, hdr: this.route.hdr }));
  }

  private async syncChanges(): Promise<void> {
    const vs = this.vs();
    if (vs === this.changesFor) return;
    this.changesFor = vs;
    this.changes = null;
    if (vs) {
      try { this.changes = await loadTemplateChanges(this.index.release, vs, this.t.code); } catch { this.changes = null; }
      if (this.changesFor !== vs) return;  // superseded meanwhile
    }
    this.markChanges();
    this.renderToolbar();
    this.renderPanel();
  }

  /** Mark or unmark a whole row ("r0150") or column ("c0060"). */
  toggleBand(id: string): void {
    if (this.bands.has(id)) this.bands.delete(id); else this.bands.add(id);
    this.markBands();
    this.renderToolbar();
  }

  /** Keys ⇧R / ⇧C: mark the row or column of the selected cell. */
  bandOfSelection(axis: "r" | "c"): boolean {
    const sel = this.selected;
    if (!sel || (axis === "r" && !sel.row)) return false;
    this.toggleBand(axis + (axis === "r" ? sel.row : sel.col));
    return true;
  }

  clearBands(): boolean {
    if (!this.bands.size) return false;
    this.bands.clear();
    this.markBands();
    this.renderToolbar();
    return true;
  }

  private markBands(): void {
    const b = this.bands;
    for (const [key, td] of this.cellEls) {
      const [r, c] = key.split("|");
      td.classList.toggle("band", b.has("r" + r) || b.has("c" + c));
    }
    this.tableHost.querySelectorAll<HTMLElement>("tr[data-row]").forEach((tr) => {
      const on = b.has("r" + tr.dataset.row);
      tr.classList.toggle("band-row", on);
      tr.querySelector(".band-btn")?.setAttribute("aria-pressed", String(on));
    });
    this.tableHost.querySelectorAll<HTMLElement>("th[data-colcode]").forEach((th) => {
      const on = b.has("c" + th.dataset.colcode);
      th.classList.toggle("band-col", on);
      th.querySelector(".band-btn")?.setAttribute("aria-pressed", String(on));
    });
  }

  /** Small mark on cells that are on the bookmark list. */
  private markNotes(): void {
    const noted = notedCells(this.t.code);
    for (const [key, td] of this.cellEls) td.classList.toggle("noted", noted.has(key));
  }

  /** Markers for new / redefined / (un)blocked cells and changed labels; independent of the source colors. */
  private markChanges(): void {
    this.tableHost.querySelectorAll(".chg-added, .chg-dp, .chg-void, .chg-unvoid, .chg-hdr").forEach((e) => e.classList.remove("chg-added", "chg-dp", "chg-void", "chg-unvoid", "chg-hdr"));
    const ch = this.changes;
    if (!ch || ch.status !== "changed") return;
    for (const [key, c] of Object.entries(ch.cells ?? {})) this.cellEls.get(key)?.classList.add(`chg-${c.s}`);
    for (const hd of ch.headers ?? []) if (hd.s !== "removed") this.tableHost.querySelector(`[data-hdr="${CSS.escape(hd.axis + hd.code)}"]`)?.classList.add("chg-hdr");
  }

  matches(r: Route): boolean { return r.page === "template" && r.release === this.index.release && r.id === this.t.code; }

  get selected(): At | null {
    const r = this.route;
    return r.row !== undefined && r.col !== undefined ? { row: r.row, col: r.col, sheet: this.sheet() } : null;
  }

  /** Apply a new route of the same template without rebuilding the page. */
  update(route: Route): void {
    const prevCell = this.selected ? key3(this.selected.row, this.selected.col, this.selected.sheet) : null;
    this.route = route;
    if (!this.embedded) document.title = `${tcode(this.t.code)} · Template Book`;
    if (!this.t.flags.IsAbstract && this.sheet() !== this.sheetShown) this.renderTable();
    this.tabsHost.replaceChildren(this.tabs() ?? "");
    const cellKey = this.selected ? key3(this.selected.row, this.selected.col, this.selected.sheet) : null;
    if (cellKey !== prevCell) { this.hover = null; resetRuleListPaging(); }
    if (route.rule) openRule(route.rule);
    if (!route.hdr && !cellKey && this.tab === "dp") this.tab = "info";
    if ((route.hdr || cellKey) && this.tab === "info") this.tab = "dp";
    if (!this.vs() && this.tab === "changes") this.tab = cellKey || route.hdr ? "dp" : "info";
    this.markSelection();
    this.renderToolbar();
    this.renderPanel();
    if (cellKey) this.cellEls.get(cellKey)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    void this.syncChanges();
  }

  private sheet(): string {
    const tabs = this.t.axes.Z.filter((z) => !z.abstract && !z.key);
    return this.route.sheet ?? tabs[0]?.code ?? "";
  }

  private link(over: Partial<Route>): Route {
    return { release: this.index.release, page: "template", id: this.t.code, sheet: this.route.sheet, rule: this.route.rule, vs: this.route.vs, ...over };
  }

  // ------------------------------------------------------------ head, toolbar, tabs

  /** Hints for open rows / sheets (also shown in windows, which have no page head). */
  private notices(): HTMLElement {
    const tpl = this.t;
    const keyCols = tpl.axes.X.filter((x) => x.key);
    const keySheets = tpl.axes.Z.filter((z) => z.key);
    return h("div", { class: "notices" },
      tpl.flags.IsAbstract ? h("div", { class: "notice info" }, h("p", {}, t("t.abstract")),
        h("ul", {}, tpl.children.map((c) => h("li", {}, h("a", { href: href({ release: this.index.release, page: "template", id: c.code }),
          onclick: (e: Event) => { e.preventDefault(); this.go({ release: this.index.release, page: "template", id: c.code }); } }, tcode(c.code)), " – ", c.name)))) : null,
      keyCols.length && tpl.flags.HasOpenRows ? h("p", { class: "notice info" }, t("t.openrows1"),
        keyCols.map((k, i) => [i ? t("and") : "", `“${k.label}” (c${k.code})`]), t("t.openrows2")) : null,
      keySheets.length ? h("p", { class: "notice info" }, t("t.opensheets1"), keySheets.map((k, i) => [i ? t("and") : "", `“${k.label}”`]), t("t.opensheets2")) : null);
  }

  private head(): HTMLElement {
    const { index } = this;
    const tpl = this.t;
    const rel = index.release;
    const inScope = tpl.modules.filter((m) => index.frameworks.includes(m.framework));
    const fws = [...new Set(inScope.map((m) => m.framework))];
    const keyCols = tpl.axes.X.filter((x) => x.key);
    const keySheets = tpl.axes.Z.filter((z) => z.key);
    return h("header", { class: "sheet-head" },
      h("nav", { class: "crumbs", "aria-label": t("t.path") },
        h("a", { href: href({ release: rel, page: "home" }) }, t("t.templates")), "›",
        h("span", {}, fws.map((f, i) => [i ? ", " : "", h("a", { href: href({ release: rel, page: "home", fw: f }) }, f)])), "›",
        h("span", {}, [...new Set(inScope.map((m) => m.module))].map((m, i) => [i ? ", " : "", h("a", { href: href({ release: rel, page: "home", mod: m }) }, m)])),
        tpl.parent ? ["›", h("a", { href: href({ release: rel, page: "template", id: tpl.parent }) }, tcode(tpl.parent))] : null),
      h("h1", {}, this.pinButton, h("span", { class: "tcode" }, tcode(tpl.code)), tpl.name),
      tpl.description ? h("p", { class: "muted" }, tpl.description) : null,
      tpl.flags.IsAbstract ? h("div", { class: "notice info" },
        h("p", {}, t("t.abstract")),
        h("ul", {}, tpl.children.map((c) => h("li", {}, h("a", { href: href({ release: rel, page: "template", id: c.code }) }, tcode(c.code)), " – ", c.name)))) : null,
      keyCols.length && tpl.flags.HasOpenRows ? h("p", { class: "notice info" }, t("t.openrows1"),
        keyCols.map((k, i) => [i ? t("and") : "", h("a", { href: href(this.link({ hdr: "c" + k.code })) }, `“${k.label}” (c${k.code})`)]), t("t.openrows2")) : null,
      keySheets.length ? h("p", { class: "notice info" }, t("t.opensheets1"),
        keySheets.map((k, i) => [i ? t("and") : "", h("a", { href: href(this.link({ hdr: "s" + k.code })) }, `“${k.label}”`)]), t("t.opensheets2")) : null,
    );
  }

  private renderToolbar(): void {
    if (this.t.flags.IsAbstract) { this.toolbarHost.replaceChildren(); return; }
    const pinned = this.route.rule ? this.t.rules.find((r) => r.code === this.route.rule || r.aliases.includes(this.route.rule!)) : undefined;
    const n = pinned ? this.highlightKeys(pinned).size : 0;
    const collapsed = this.el.classList.contains("panel-collapsed");
    this.toolbarHost.replaceChildren(
      pinned ? h("div", { class: "pinned-bar", role: "status" },
        t("t.pinned", { c: pinned.code, n, cells: n === 1 ? t("t.cell1") : t("t.celln") }),
        h("button", { type: "button", class: "btn small", onclick: () => this.go(this.link({ rule: undefined, row: this.route.row, col: this.route.col })) }, t("t.unpin"), h("kbd", {}, "Esc"))) : "",
      h("div", { class: "toolbar" },
        h("form", { class: "goto", onsubmit: (e: Event) => { e.preventDefault(); const inp = (e.currentTarget as HTMLElement).querySelector("input")!; if (this.goto(inp.value)) inp.value = ""; } },
          h("input", { type: "text", class: "goto-input", placeholder: t("t.goto.ph"), "aria-label": t("t.goto"), title: `${t("t.goto")} (f)`, size: 14 })),
        h("button", { type: "button", class: `btn small${tableCompact() ? " on" : ""}`, "aria-pressed": String(tableCompact()), title: `${t("t.compact.tip")} (x)`, onclick: () => this.toggleCompact() }, t("t.compact"), h("kbd", {}, "x")),
        h("button", { type: "button", class: `btn small${hideEmpty() ? " on" : ""}`, "aria-pressed": String(hideEmpty()), title: `${t("t.hideEmpty.tip")} (e)`, onclick: () => this.toggleHideEmpty() }, t("t.hideEmpty"), h("kbd", {}, "e")),
        h("button", { type: "button", class: "btn small", title: t("t.xlsx.tip"), onclick: () => this.exportXlsx() }, "⤓ ", t("t.xlsx")),
        this.embedded ? null : h("button", { type: "button", class: "btn small", title: `${t("t.desk.tip")} (w)`,
          onclick: () => { addToDesk(this.t.code, { row: this.route.row, col: this.route.col, sheet: this.route.sheet }); this.go({ release: this.index.release, page: "desk" }); } }, "⧉ ", t("t.desk")),
        this.bands.size ? h("span", { class: "band-chip" }, t("t.band.n", { n: this.bands.size }),
          h("button", { type: "button", class: "ghost", onclick: () => this.clearBands(), title: "Esc" }, t("t.band.clear"))) : null,
        h("span", { style: "flex:1" }),
        this.compare.length ? h("label", { class: "check" }, t("t.vs.label"), " ",
          h("select", { "aria-label": t("t.vs.label"), title: `${t("t.vs.label")} (v)`,
            onchange: (e: Event) => this.go(this.link({ vs: (e.target as HTMLSelectElement).value || undefined, row: this.route.row, col: this.route.col, hdr: this.route.hdr })) },
            h("option", { value: "" }, t("t.vs.none")),
            [...this.compare].reverse().map((c) => h("option", { value: c, selected: c === this.vs() }, t("t.vs", { r: c }))))) : null,
        h("button", { type: "button", class: "btn small panel-btn", onclick: () => this.togglePanel(), "aria-pressed": String(!collapsed) }, collapsed ? t("t.panel.show") : t("t.panel.hide"), h("kbd", {}, "p")),
      ),
      h("div", { class: "legend", "aria-label": t("t.legend") },
        h("span", {}, h("span", { class: "num" }, "5"), t("t.l.count")),
        h("span", {}, h("span", { class: "sw sel" }), t("t.l.sel")),
        h("span", {}, h("span", { class: "sw hl" }), t("t.l.hl")),
        h("span", {}, h("span", { class: "sw void" }), t("t.l.void")),
        this.t.axes.X.some((x) => x.key) ? h("span", {}, h("span", { class: "sw key" }), t("t.l.key")) : null,
        this.vs() ? [
          h("span", {}, h("span", { class: "sw chg-added" }), t("t.l.new")),
          h("span", {}, h("span", { class: "sw chg-dp" }), t("t.l.dpchg")),
          h("span", {}, h("span", { class: "sw chg-void" }), t("t.l.voidchg")),
          h("span", {}, h("span", { class: "sw chg-hdr" }), t("t.l.hdrchg"))] : null,
        h("span", { class: "hint" }, t("t.l.hint"))),
    );
  }

  private tabs(): HTMLElement | null {
    const tabs = this.t.axes.Z.filter((z) => !z.abstract && !z.key);
    if (!tabs.length) return null;
    const cur = this.sheet();
    return h("nav", { class: "tabs", "aria-label": t("t.sheets") }, tabs.map((z) =>
      h("a", { href: href(this.link({ sheet: z.code, row: undefined, col: undefined, hdr: undefined })), class: z.code === cur ? "active" : "", "aria-current": z.code === cur ? "page" : null }, `s${z.code} ${z.label}`)));
  }

  togglePanel(): void {
    const c = !this.el.classList.contains("panel-collapsed");
    this.el.classList.toggle("panel-collapsed", c);
    if (!this.embedded) setPanelCollapsed(c);
    this.renderToolbar();
    this.renderPanel();
  }

  toggleCompact(): void {
    setTableCompact(!tableCompact());
    this.tableHost.classList.toggle("compact", tableCompact());
    this.renderToolbar();
  }

  toggleHideEmpty(): void {
    setHideEmpty(!hideEmpty());
    this.renderTable();
    this.markChanges();
    this.renderToolbar();
  }

  /** Annotated template as .xlsx (issue #8): layout with data point codes per cell, data points, rules. */
  exportXlsx(): void {
    const tpl = this.t;
    const rel = this.index.release;
    const sheets = tpl.axes.Z.filter((z) => !z.abstract && !z.key);
    const sheetCodes = sheets.length ? sheets.slice(0, 40).map((z) => z.code) : [""];
    const cols = tpl.axes.X.filter((c) => !c.abstract);
    const rows = tpl.axes.Y;
    const openRows = Object.keys(tpl.cells).some((k) => k.startsWith("|"));
    const indent = rowIndent(rows);
    const colPath = (c: Header) => [...ancestors(tpl.axes.X, c).reverse().map((a) => a.label), c.label].filter(Boolean).join(" › ");
    const dpText = (cell: CellInfo) => {
      const dp = cell.dp;
      if (!dp) return "";
      return [`dp ${dp.v}`, dp.m ? `${dp.m} ${tpl.dict.metrics[dp.m]?.label ?? ""}`.trim() : "", ...dp.d.map(([d, m]) => `${d} = ${m}`)].filter(Boolean).join("\n");
    };
    const title = `${tcode(tpl.code)} – ${tpl.name}`;
    const meta = t("t.xlsx.meta", { r: rel, d: new Date().toISOString().slice(0, 10) });

    const layout = (z: string): XSheet => {
      const out: XCell[][] = [[{ v: title, s: "title" }], [meta], []];
      out.push([{ v: t("t.row"), s: "head" }, { v: "", s: "head" }, ...cols.map((c) => ({ v: colPath(c), s: "head" as const }))]);
      out.push([{ v: "", s: "head" }, { v: "", s: "head" }, ...cols.map((c) => ({ v: c.code, s: "head" as const }))]);
      const allRows = openRows ? [...rows, { ...rows[0], id: -1, code: "", label: t("t.everyrow"), parent: null, depth: 0, abstract: false }] : rows;
      for (const r of allRows) {
        out.push([{ v: r.id === -1 ? "*" : r.code, s: "code" }, { v: "   ".repeat(indent.get(r.id) ?? 0) + (r.label ?? ""), s: "label" },
          ...cols.map((c): XCell => {
            const cell = tpl.cells[key3(r.code, c.code, z)];
            if (!cell || r.abstract) return { v: "", s: "void" };
            if (cell.void || cell.excluded) return { v: t("t.void"), s: "void" };
            return { v: dpText(cell), s: "wrap" };
          })]);
      }
      return { name: z ? `s${z}` : tcode(tpl.code), rows: out, widths: [8, 48, ...cols.map(() => 26)], freeze: { row: 5, col: 2 } };
    };

    const dps: XCell[][] = [[t("t.row"), t("t.col"), t("t.sheet"), t("t.xlsx.rowLabel"), t("t.xlsx.colLabel"), t("t.dp"), t("t.metric"), t("t.xlsx.metricLabel"),
      t("t.xlsx.dims"), t("t.xlsx.members"), t("t.void"), t("t.tab.rules")].map((v) => ({ v, s: "head" as const }))];
    const rowLabel = new Map(rows.map((r) => [r.code, r.label]));
    const colLabel = new Map(cols.map((c) => [c.code, c.label]));
    for (const [key, cell] of Object.entries(tpl.cells)) {
      const [r, c, z] = key.split("|");
      const dp = cell.dp;
      dps.push([r || "*", c, z, rowLabel.get(r) ?? "", colLabel.get(c) ?? "", dp?.v ?? null, dp?.m ?? "", dp?.m ? tpl.dict.metrics[dp.m]?.label ?? "" : "",
        dp ? dp.d.map(([d, m]) => `${d}=${m}`).join("; ") : "", dp ? dp.d.map(([d, m]) => `${tpl.dict.dims[d] ?? d}: ${tpl.dict.members[m] ?? m}`).join("; ") : "",
        cell.void || cell.excluded ? "x" : "", cell.rules.join(", ")]);
    }
    const rules: XCell[][] = [[t("rx.col.rule"), t("t.xlsx.severity"), t("t.xlsx.active"), t("t.xlsx.kind"), t("rx.col.text"), t("t.xlsx.expr"), t("t.xlsx.pre")].map((v) => ({ v, s: "head" as const }))];
    for (const r of tpl.rules) rules.push([r.code, r.severity ?? "", r.active ? "x" : "", ruleKind(r), rulePlain(r), r.expression, r.precondition?.expression ?? ""]);

    downloadXlsx(`${tpl.code}_${rel}.xlsx`, [
      ...sheetCodes.map(layout),
      { name: t("t.xlsx.dpSheet"), rows: dps, widths: [7, 7, 7, 40, 30, 10, 10, 30, 50, 60, 8, 30], freeze: { row: 1, col: 0 } },
      { name: t("tab.rules.sheet"), rows: rules, widths: [12, 10, 7, 18, 90, 60, 30], freeze: { row: 1, col: 0 } },
    ]);
    if (sheets.length > 40) toast(t("t.xlsx.many", { n: sheets.length }));
  }

  focusGoto(): void { this.toolbarHost.querySelector<HTMLInputElement>(".goto-input")?.focus(); }

  /** "r0150 c0060", "c60", "0150" (a row): select that cell, or the first cell of that row/column. */
  goto(text: string): boolean {
    const q = text.trim().toLowerCase();
    const num4 = (x: string) => x.padStart(4, "0");
    let row: string | undefined, col: string | undefined;
    for (const m of q.matchAll(/([rcs]?)\s*(\d{1,4})/g)) {
      if (m[1] === "c") col = num4(m[2]);
      else if (m[1] === "r" || (!m[1] && row === undefined)) row = num4(m[2]);
    }
    const sheet = this.sheet();
    const keys = Object.keys(this.t.cells).filter((k) => { const [r, c, z] = k.split("|"); return z === sheet && (row === undefined || r === row) && (col === undefined || c === col); });
    const pick = (row !== undefined && col !== undefined ? keys : keys.filter((k) => !this.t.cells[k].void))[0] ?? keys[0];
    if (!pick || (row === undefined && col === undefined)) { toast(t("t.goto.none", { q: text })); return false; }
    const [r, c] = pick.split("|");
    this.go(this.link({ row: r, col: c }));
    requestAnimationFrame(() => this.cellEls.get(pick)?.scrollIntoView({ block: "nearest", inline: "center" }));
    return true;
  }

  // ------------------------------------------------------------ table

  private renderTable(): void {
    const tpl = this.t;
    const sheet = this.sheet();
    this.sheetShown = sheet;
    this.cellEls.clear();
    this.grid = [];
    this.marked = { sel: null, hl: new Set(), focus: null };
    const reportable = (k: string) => { const c = tpl.cells[k]; return !!c && !c.void && !c.excluded; };
    const keysOf = Object.keys(tpl.cells).filter((k) => k.endsWith("|" + sheet));
    const usedRows = new Set(keysOf.filter(reportable).map((k) => k.split("|")[0]));
    const usedCols = new Set(keysOf.filter(reportable).map((k) => k.split("|")[1]));
    const hide = hideEmpty();
    const cols = tpl.axes.X.filter((c) => !c.abstract && (!hide || c.key || usedCols.has(c.code)));
    let rows = hide ? tpl.axes.Y.filter((r) => r.abstract || usedRows.has(r.code)) : tpl.axes.Y;
    if (Object.keys(tpl.cells).some((k) => k.startsWith("|")))
      rows = [...rows, { id: -1, code: "", label: t("t.everyrow"), parent: null, depth: 0, abstract: false, key: false, adds: [], metric: null }];
    const indent = rowIndent(tpl.axes.Y);
    const hdrHref = (axis: string, code: string) => href(this.link({ hdr: axis + code, row: undefined, col: undefined }));
    const head = headerRows(cols, tpl.axes.X);
    const colLabel = new Map(cols.map((c) => [c.code, c.label]));

    const thead = h("thead", {},
      head.map((cells, i) => h("tr", {},
        i === 0 ? h("th", { colspan: 2, rowspan: head.length, class: "corner" }) : null,
        cells.map((hc) => hc.group
          ? h("th", { colspan: hc.span, class: "group", "data-hdr": "c" + hc.hdr.code }, h("a", { href: hdrHref("c", hc.hdr.code), class: "hdr", title: t("t.hdr.group") }, hc.hdr.label))
          : h("th", { rowspan: hc.rowspan, class: `col-label${hc.hdr.key ? " key" : ""}`, scope: "col", "data-col": hc.hdr.code, "data-hdr": "c" + hc.hdr.code },
              h("a", { href: hdrHref("c", hc.hdr.code), class: "hdr", title: t("t.hdr.col") }, hc.hdr.label),
              hc.hdr.key ? h("span", { class: "key-mark" }, t("t.key")) : null)))),
      h("tr", {}, h("th", { class: "corner codehead" }, t("t.row")), h("th", { class: "corner" }), cols.map((c) => h("th", { class: "codehead", "data-colcode": c.code },
        h("button", { type: "button", class: "band-btn", title: t("t.band.col", { c: c.code }), "aria-pressed": String(this.bands.has("c" + c.code)), onclick: () => this.toggleBand("c" + c.code) }, c.code)))),
    );

    const tbody = h("tbody", {}, rows.map((r) => {
      const gridRow: string[] = [];
      const tr = h("tr", { class: r.abstract ? "abstract" : r.id === -1 ? "open-row" : "", "data-row": r.code },
        h("th", { class: "code", scope: "row" }, r.id === -1 || r.abstract ? (r.id === -1 ? "*" : r.code) :
          h("button", { type: "button", class: "band-btn", title: t("t.band.row", { c: r.code }), "aria-pressed": String(this.bands.has("r" + r.code)), onclick: () => this.toggleBand("r" + r.code) }, r.code)),
        h("th", { class: "row-label", scope: "row", style: `padding-left:${0.5 + (indent.get(r.id) ?? 0) * 1.1}rem`, "data-hdr": r.id === -1 ? null : "r" + r.code },
          r.id === -1 ? h("em", {}, r.label) : h("a", { href: hdrHref("r", r.code), class: "hdr", title: t("t.hdr.row") }, r.label)),
        cols.map((c) => {
          const key = key3(r.code, c.code, sheet);
          const cell = tpl.cells[key];
          if (c.key && r.id === -1) { gridRow.push(""); return h("td", { class: "keycell", title: t("t.keytip") }, t("t.key")); }
          if (!cell || r.abstract) { gridRow.push(""); return h("td", { class: "na", title: t("t.na") }); }
          gridRow.push(key);
          const n = cell.rules.length;
          const nText = n === 1 ? t("t.rule.1") : t("t.rules.n", { n });
          const td = h("td", { class: `cell${cell.void || cell.excluded ? " void" : ""}` },
            h("a", { href: href(this.link({ row: r.code, col: c.code, hdr: undefined })), tabindex: "-1",
              "aria-label": `${r.id === -1 ? t("t.openrow") : r.label}, ${colLabel.get(c.code) ?? c.code}${n ? `, ${nText}` : ""}${cell.void ? `, ${t("t.void")}` : ""}`,
              title: n ? nText : "" },
              n ? h("span", { class: "rule-count", "aria-hidden": "true" }, String(n)) : null));
          this.cellEls.set(key, td);
          return td;
        }));
      this.grid.push(gridRow);
      return tr;
    }));

    const table = h("table", { class: "template", "aria-label": `${tcode(tpl.code)} ${tpl.name}` }, thead, tbody);
    const wrap = h("div", { class: "table-wrap" }, table);
    this.tableHost.classList.toggle("compact", tableCompact());
    wrap.addEventListener("keydown", (e) => this.onGridKey(e));
    this.tableHost.replaceChildren(wrap);
    this.markSelection();
    this.markNotes();
    this.markBands();
  }

  /** Arrow-key navigation: the grid has a single tab stop (roving tabindex). */
  private onGridKey(e: KeyboardEvent): void {
    const sel = this.selected;
    const start = this.gridPos(sel ? key3(sel.row, sel.col, sel.sheet) : null);
    if (!start) return;
    let [ri, ci] = start;
    const rows = this.grid.length;
    const step = (dr: number, dc: number) => {
      for (let i = 0; i < 500; i++) {
        ri += dr; ci += dc;
        if (ri < 0 || ri >= rows || ci < 0 || ci >= (this.grid[ri]?.length ?? 0)) return false;
        if (this.grid[ri][ci]) return true;
      }
      return false;
    };
    let moved = false;
    switch (e.key) {
      case "ArrowDown": moved = step(1, 0); break;
      case "ArrowUp": moved = step(-1, 0); break;
      case "ArrowRight": moved = step(0, 1); break;
      case "ArrowLeft": moved = step(0, -1); break;
      case "PageDown": for (let i = 0; i < 10; i++) moved = step(1, 0) || moved; break;
      case "PageUp": for (let i = 0; i < 10; i++) moved = step(-1, 0) || moved; break;
      case "Home": ci = -1; moved = step(0, 1); break;
      case "End": ci = this.grid[ri].length; moved = step(0, -1); break;
      default: return;
    }
    e.preventDefault();
    if (!moved) [ri, ci] = start;
    const [row, col] = this.grid[ri][ci].split("|");
    this.go(this.link({ row, col, hdr: undefined }), true);
    this.cellEls.get(this.grid[ri][ci])?.querySelector("a")?.focus();
  }

  private gridPos(key: string | null): [number, number] | null {
    if (key) for (let r = 0; r < this.grid.length; r++) { const c = this.grid[r].indexOf(key); if (c >= 0) return [r, c]; }
    for (let r = 0; r < this.grid.length; r++) { const c = this.grid[r].findIndex(Boolean); if (c >= 0) return [r, c]; }
    return null;
  }

  /** Focus the selected (or first) cell: entry point for keyboard users. */
  focusGrid(): void {
    const sel = this.selected;
    const pos = this.gridPos(sel ? key3(sel.row, sel.col, sel.sheet) : null);
    if (!pos) return;
    const key = this.grid[pos[0]][pos[1]];
    if (!sel) { const [row, col] = key.split("|"); this.go(this.link({ row, col, hdr: undefined }), true); }
    this.cellEls.get(key)?.querySelector("a")?.focus();
  }

  private highlightKeys(rule: Rule): Set<string> {
    const sheet = this.sheet();
    const out = new Set<string>();
    for (const k of ruleCells(rule, this.t.code)) {
      const [r, c, z] = k.split("|");
      if (r !== "*" && c !== "*") {  // exact cell: no scan needed
        const key = key3(r, c, z || sheet);
        if (this.cellEls.has(key)) out.add(key);
        continue;
      }
      for (const key of this.cellEls.keys()) {
        const [kr, kc, kz] = key.split("|");
        if ((r === "*" || r === kr) && (c === "*" || c === kc) && (z || sheet) === kz) out.add(key);
      }
    }
    return out;
  }

  private markSelection(): void {
    const sel = this.selected;
    const selKey = sel ? key3(sel.row, sel.col, sel.sheet) : null;
    const active = this.hover ?? (this.route.rule ? this.t.rules.find((r) => r.code === this.route.rule || r.aliases.includes(this.route.rule!)) ?? null : null);
    const hl = active ? this.highlightKeys(active) : new Set<string>();
    const focusKey = selKey ?? this.grid.find((r) => r.some(Boolean))?.find(Boolean) ?? null;
    // only touch cells whose state changes (large templates have thousands of cells)
    const prev = this.marked;
    const set = (k: string | null, cls: string, on: boolean) => { if (k) this.cellEls.get(k)?.classList.toggle(cls, on); };
    if (prev.sel !== selKey) { set(prev.sel, "selected", false); set(selKey, "selected", true); }
    for (const k of prev.hl) if (!hl.has(k)) set(k, "hl", false);
    for (const k of hl) if (!prev.hl.has(k)) set(k, "hl", true);
    if (prev.focus !== focusKey) {
      if (prev.focus) this.cellEls.get(prev.focus)?.querySelector("a")?.setAttribute("tabindex", "-1");
      if (focusKey) this.cellEls.get(focusKey)?.querySelector("a")?.setAttribute("tabindex", "0");
    }
    this.marked = { sel: selKey, hl, focus: focusKey };
    this.tableHost.querySelectorAll(".src-row, .src-col").forEach((e) => e.classList.remove("src-row", "src-col"));
    this.tableHost.querySelectorAll("a.hdr.sel").forEach((e) => e.classList.remove("sel"));
    if (sel) {
      this.tableHost.querySelectorAll(`tr[data-row="${CSS.escape(sel.row)}"] th`).forEach((e) => e.classList.add("src-row"));
      this.tableHost.querySelector(`th[data-col="${CSS.escape(sel.col)}"]`)?.classList.add("src-col");
    }
    if (this.route.hdr) this.tableHost.querySelector(`[data-hdr="${CSS.escape(this.route.hdr)}"] a.hdr`)?.classList.add("sel");
  }

  // ------------------------------------------------------------ panel

  private handlers(): RuleHandlers {
    return {
      release: this.index.release, currentTable: this.t.code, pinned: this.route.rule,
      onRef: (ref: RefSeg) => this.onRef(ref),
      onHover: (rule: Rule | null) => { this.hover = rule; this.markSelection(); },
      onPin: (rule: Rule) => this.go(this.link({ rule: this.route.rule === rule.code ? undefined : rule.code, row: this.route.row, col: this.route.col, hdr: this.route.hdr })),
      onCopyLink: (rule: Rule) => copy(location.href.split("#")[0] + href(this.link({ rule: rule.code, row: this.route.row, col: this.route.col })), t("link")),
    };
  }

  private onRef(ref: RefSeg): void {
    if (ref.table === this.t.code) {
      if (ref.row && ref.col) this.go(this.link({ row: ref.row, col: ref.col, sheet: ref.sheet ?? this.route.sheet, hdr: undefined }));
      return;
    }
    if (this.index.templates.some((x) => x.code === ref.table))
      this.go({ release: this.index.release, page: "template", id: ref.table, row: ref.row ?? undefined, col: ref.col ?? undefined, rule: this.route.rule });
  }

  setTab(tab: PanelTab): void { this.tab = tab; this.renderPanel(); }
  ruleKey(k: "next" | "prev" | "toggle" | "pin"): boolean {
    if (this.tab !== "rules") { this.tab = "rules"; this.renderPanel(); }
    return ruleListKey(k, this.handlers());
  }
  copyCell(): void {
    const s = this.selected;
    if (s) copy(`{${refCode({ table: this.t.code, row: s.row || "*", col: s.col, sheet: s.sheet || null })}}`, t("coord"));
  }
  copyLink(): void { copy(location.href.split("#")[0] + href(this.link({ row: this.route.row, col: this.route.col, hdr: this.route.hdr })), t("link")); }
  clear(): boolean {
    if (this.route.rule) { this.go(this.link({ rule: undefined, row: this.route.row, col: this.route.col, hdr: this.route.hdr })); return true; }
    if (this.route.hdr || this.selected) { this.go(this.link({ row: undefined, col: undefined, hdr: undefined })); return true; }
    return this.clearBands();
  }
  nextSheet(d: number): void {
    const tabs = this.t.axes.Z.filter((z) => !z.abstract && !z.key);
    if (tabs.length < 2) return;
    const i = Math.max(0, tabs.findIndex((z) => z.code === this.sheet()));
    this.go(this.link({ sheet: tabs[(i + d + tabs.length) % tabs.length].code, row: undefined, col: undefined, hdr: undefined }));
  }

  private activeRules(codes: string[]): number {
    return codes.filter((c) => this.t.rules.find((r) => r.code === c)?.active).length;
  }

  private renderPanel(): void {
    if (this.el.classList.contains("panel-collapsed")) { this.panelHost.replaceChildren(); return; }
    const { route } = this;
    const tpl = this.t;
    const sel = this.selected;
    const cell = sel ? tpl.cells[key3(sel.row, sel.col, sel.sheet)] : undefined;
    let head: HTMLElement;
    let tabs: [PanelTab, string, number | null][];
    let body: () => Node;
    const close = h("button", { type: "button", class: "icon-btn", title: t("t.close"), "aria-label": t("t.deselect"), onclick: () => this.go(this.link({ row: undefined, col: undefined, hdr: undefined })) }, "✕");
    const collapse = h("button", { type: "button", class: "icon-btn", title: t("t.collapse"), "aria-label": t("t.panel.hide"), onclick: () => this.togglePanel() }, "⇥");

    if (route.hdr) {
      const axis = tpl.axes[AXIS_OF[route.hdr[0]]] ?? [];
      const hdr = axis.find((x) => x.code === route.hdr!.slice(1));
      const what = axisName(route.hdr[0]);
      head = h("div", { class: "panel-head" }, h("div", { class: "titles" }, h("p", { class: "coord" }, `${what} ${route.hdr}`), h("h2", {}, hdr?.label ?? "")), collapse, close);
      tabs = [["dp", t("t.tab.fixes"), null]];
      this.tab = "dp";
      body = () => (hdr ? this.headerBody(hdr, axis, what, route.hdr![0]) : h("p", {}, t("t.unknownhdr")));
    } else if (cell && sel) {
      const rowH = tpl.axes.Y.find((r) => r.code === sel.row);
      const colH = tpl.axes.X.find((c) => c.code === sel.col);
      const rules = cell.rules.map((c) => tpl.rules.find((r) => r.code === c)!).filter(Boolean);
      head = h("div", { class: "panel-head" },
        h("div", { class: "titles" },
          h("p", { class: "coord" }, "{" + refCode({ table: tpl.code, row: sel.row || "*", col: sel.col, sheet: sel.sheet || null }) + "}"),
          h("h2", {}, rowH?.label ?? (sel.row === "" ? t("t.openrow") : "")),
          h("p", { class: "sub" }, colH?.label ?? "")),
        h("button", { type: "button", class: "icon-btn", title: t("t.copycoord"), "aria-label": t("h.copycell"), onclick: () => this.copyCell() }, "⧉"),
        collapse, close);
      const k = key3(sel.row, sel.col, sel.sheet);
      head.append(h("div", { class: "head-note" }, noteWidget("cell", `${tpl.code}|${k}`, this.index.release,
        `{${refCode({ table: tpl.code, row: sel.row || "*", col: sel.col, sheet: sel.sheet || null })}} ${[rowH?.label, colH?.label].filter(Boolean).join(" · ")}`)));
      tabs = [["dp", t("t.tab.dp"), null], ["rules", t("t.tab.rules"), this.activeRules(cell.rules)]];
      if (this.tab === "info") this.tab = "dp";
      body = () => (this.tab === "rules" ? ruleList(rules, this.handlers()) : this.cellBody(cell, sel));
    } else {
      head = h("div", { class: "panel-head" }, h("div", { class: "titles" }, h("p", { class: "coord" }, tcode(tpl.code)), h("h2", {}, t("t.about"))), collapse);
      tabs = [["info", t("t.tab.info"), null], ["rules", t("t.tab.allrules"), tpl.rules.filter((r) => r.active).length]];
      if (this.vs()) tabs.push(["changes", t("t.tab.changes"), null]);
      if (this.tab === "dp") this.tab = "info";
      body = () => (this.tab === "rules" ? ruleList(tpl.rules, this.handlers()) : this.tab === "changes" ? this.changesBody() : this.infoBody());
    }

    const tabBar = tabs.length > 1 ? h("div", { class: "panel-tabs", role: "tablist" }, tabs.map(([id, label, n]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(this.tab === id), onclick: () => this.setTab(id) },
        label, n !== null ? h("span", { class: "n" }, num(n)) : null, id === "changes" ? null : h("kbd", { style: "margin-left:.35rem" }, id === "rules" ? "r" : "d")))) : null;
    const infoOnly = !route.hdr && !cell;
    const grow = h("button", { type: "button", class: "sheet-grow", "aria-label": t("t.sheet.grow"),
      onclick: (e: Event) => { this.sheetExpanded = !this.sheetExpanded; (e.currentTarget as HTMLElement).closest(".panel")!.classList.toggle("expanded", this.sheetExpanded); } });
    head.prepend(grow);
    this.panelHost.replaceChildren(h("aside", { class: `panel${infoOnly ? " info-only" : ""}${this.sheetExpanded ? " expanded" : ""}`, "aria-label": t("t.details") }, head, tabBar, h("div", { class: "panel-body" }, body())));
  }

  /** One coordinate as a calm row: "Dimension = Member", codes below, source on the right. */
  private coordRow(name: Node | string, value: Node | string, codes: string, src: HTMLElement | null, extra?: Node | null): HTMLElement {
    return h("li", { class: "coord-row" },
      h("div", { class: "coord-main" },
        h("div", { class: "coord-line" }, h("span", { class: "coord-name" }, name), h("span", { class: "coord-eq" }, "="), h("span", { class: "coord-val" }, value)),
        codes ? h("div", { class: "coord-codes" }, codes) : null,
        extra ?? null),
      src ? h("div", { class: "coord-src" }, src) : null);
  }

  private pairItem([dim, mem]: Pair, src: HTMLElement | null): HTMLElement {
    const { desc, index } = this;
    const tpl = this.t;
    const memDesc = desc.members[mem];
    return this.coordRow(
      h("a", { class: "quiet", href: href({ release: index.release, page: "dim", id: dim }) }, tpl.dict.dims[dim] ?? dim),
      tpl.dict.members[mem] ?? mem,
      `${dim} = ${mem}`, src,
      memDesc ? h("details", { class: "desc" }, h("summary", {}, t("t.definition")), h("p", {}, memDesc)) : null);
  }

  private section(title: string, count: number | null, items: Node[]): Node {
    return h("section", { class: "coord-section" },
      h("h3", {}, title, count !== null ? h("span", { class: "n" }, String(count)) : null),
      h("ul", { class: "coord-list" }, items));
  }

  private cellBody(cell: CellInfo, at: At): Node {
    const { index, desc } = this;
    const tpl = this.t;
    const dp = cell.dp;
    if (!dp) return h("p", { class: "hint" }, t("t.nodp"));
    const metric = dp.m ? tpl.dict.metrics[dp.m] : undefined;
    const metricDesc = dp.m ? desc.metrics[dp.m] : undefined;
    const keys = [...tpl.axes.Z.filter((z) => z.key && z.keyProp).map((z) => ["s", z] as const),
      ...(at.row === "" ? tpl.axes.X.filter((x) => x.key && x.keyProp).map((x) => ["c", x] as const) : [])];
    const period = metric?.period ? t(`period.${periodKey(metric.period)}` as TKey) : null;
    const sign = cell.sign ? t(`sign.${cell.sign}` as TKey) : null;
    const active = this.activeRules(cell.rules);
    return h("div", {},
      this.cellChange(at),
      h("div", { class: "src-legend", "aria-hidden": "true" }, h("span", {}, t("t.src.legend")),
        h("span", { class: "dot row" }, t("t.row")), h("span", { class: "dot col" }, t("t.col")),
        tpl.axes.Z.length ? h("span", { class: "dot sheet" }, t("t.sheet")) : null),
      this.section(t("t.metric"), null, [h("li", { class: "coord-row" },
        h("div", { class: "coord-main" },
          h("div", { class: "coord-line" }, h("span", { class: "coord-name" },
            dp.m ? h("a", { class: "quiet", href: href({ release: index.release, page: "metric", id: dp.m }) }, metric?.label ?? dp.m) : "?")),
          h("div", { class: "coord-codes" }, dp.m ?? ""),
          metricDesc ? h("details", { class: "desc" }, h("summary", {}, t("t.definition")), h("p", {}, metricDesc)) : null),
        h("div", { class: "coord-src" }, sourcePill(dp.mFrom, at)))]),
      this.section(t("nav.dims"), dp.d.length, dp.d.map(([dim, mem, src]) => this.pairItem([dim, mem], sourcePill(src, at)))),
      keys.length ? this.section(t("t.keyhead"), keys.length, keys.map(([axis, k]) => this.coordRow(
        k.keyProp!.label ?? k.label,
        h("em", {}, axis === "s" ? t("t.perSheet") : t("t.perRow")),
        k.keyProp!.code, h("span", { class: "pill neutral" }, axis === "s" ? t("t.openSheet") : t("t.keyCol")),
        k.keyProp!.values.length ? h("a", { href: href(this.link({ hdr: axis + k.code, row: undefined, col: undefined })) }, t("t.allowed", { n: k.keyProp!.values.length })) : null))) : null,
      h("section", { class: "coord-section" }, h("h3", {}, t("t.props"))),
      dl([
        [t("t.datatype"), metric?.datatype],
        [t("t.period"), period],
        [t("t.sign"), sign],
        [t("t.dpid"), h("a", { href: href({ release: index.release, page: "dp", id: String(dp.v) }), title: t("dpp.open") }, String(dp.v))],
        [t("t.rules"), cell.rules.length ? h("button", { type: "button", class: "ghost", onclick: () => this.setTab("rules") },
          t("t.rulesActive", { a: active }) + (active !== cell.rules.length ? t("t.rulesTotal", { n: cell.rules.length }) : "") + " →") : t("t.none")],
      ]),
    );
  }

  /** "Compared with release X" note for the selected cell (only while a comparison is on). */
  private cellChange(at: At): Node | null {
    const vs = this.vs();
    if (!vs || !this.changes) return null;
    const ch = this.changes;
    const c = ch.cells?.[key3(at.row, at.col, at.sheet)];
    const dpLink = (v: number | null | undefined, rel: string) => (v ? h("a", { href: href({ release: rel, page: "dp", id: String(v) }) }, t("t.chg.dpLink", { v })) : "–");
    let body: Node | string;
    if (ch.status === "added") body = t("t.chg.new", { r: this.index.release });
    else if (!c) body = t("t.chg.none");
    else if (c.s === "added") body = t("t.chg.added", { r: this.index.release });
    else if (c.s === "dp") {
      body = h("span", {}, t("t.chg.dp", { a: String(c.from ?? "–"), b: String(c.to ?? "–") }), " ", dpLink(c.from, vs), " · ", dpLink(c.to, this.index.release));
    } else body = t(c.s === "void" ? "t.chg.void" : "t.chg.unvoid");
    return h("div", { class: `chg-note${c ? " on" : ""}` }, h("strong", {}, t("t.chg", { r: vs })), " ", body);
  }

  /** Template-level changes: removed cells, labels and rules compared with the chosen release. */
  private changesBody(): Node {
    const vs = this.vs()!;
    const ch = this.changes;
    if (!ch) return h("p", { class: "hint" }, t("loading"));
    if (ch.status === "added") return h("p", {}, t("t.chg.new", { r: this.index.release }));
    if (ch.status === "same") return h("p", {}, t("t.chg.nothing", { r: vs }));
    const ruleLink = (code: string) => h("a", { class: "chip mono", href: href(this.link({ rule: code, row: this.route.row, col: this.route.col })) }, code);
    const sec = (title: string, n: number, content: Node) => (n ? h("section", { class: "coord-section" }, h("h3", {}, title, h("span", { class: "n" }, num(n))), content) : null);
    const r = ch.rules ?? { added: [], removed: [], changed: [], severity: [], activation: [] };
    const hdrWord = (a: string) => t(a === "r" ? "t.row" : a === "c" ? "t.col" : "t.sheet");
    return h("div", {},
      sec(t("t.chg.removedCells"), ch.removedCells?.length ?? 0, h("ul", { class: "coord-list" }, (ch.removedCells ?? []).map((c) => {
        const [rr, cc] = c.key.split("|");
        return h("li", { class: "coord-row" }, h("div", { class: "coord-main" },
          h("div", { class: "coord-line" }, h("span", { class: "coord-name mono" }, `r${rr || "*"} c${cc}`), h("span", {}, c.label)),
          c.v ? h("div", { class: "coord-codes" }, h("a", { href: href({ release: vs, page: "dp", id: String(c.v) }) }, t("t.chg.dpLink", { v: c.v }))) : null));
      }))),
      sec(t("t.chg.headers"), ch.headers?.length ?? 0, h("ul", { class: "coord-list" }, (ch.headers ?? []).map((hd) => h("li", { class: "coord-row" }, h("div", { class: "coord-main" },
        h("div", { class: "coord-line" }, h("span", { class: "coord-name" }, `${hdrWord(hd.axis)} ${hd.axis}${hd.code}`),
          h("span", { class: "pill neutral" }, hd.s === "added" ? t("t.chg.hAdded") : hd.s === "removed" ? t("t.chg.hRemoved") : t("ch.s.changed"))),
        hd.new ? h("div", {}, hd.new) : null,
        hd.old && hd.s !== "added" ? h("div", { class: "coord-codes" }, t("t.chg.was", { x: hd.old })) : null))))),
      sec(t("t.chg.rAdded"), r.added.length, h("div", { class: "chips" }, r.added.map(ruleLink))),
      sec(t("t.chg.rChanged"), r.changed.length, h("ul", { class: "coord-list" }, r.changed.map((code) => h("li", { class: "coord-row" }, h("div", { class: "coord-main" },
        ruleLink(code),
        h("div", { class: "coord-codes" }, t("t.chg.was", { x: ch.oldRules?.[code]?.expression ?? "" }))))))),
      sec(t("t.chg.rSeverity"), r.severity.length, h("div", { class: "chips" }, r.severity.map((code) => h("span", {}, ruleLink(code),
        h("span", { class: "hint" }, ` ${ch.oldRules?.[code]?.severity ?? "–"} → ${this.t.rules.find((x) => x.code === code)?.severity ?? "–"}`))))),
      sec(t("t.chg.rActivation"), r.activation.length, h("div", { class: "chips" }, r.activation.map(ruleLink))),
      sec(t("t.chg.rRemoved"), r.removed.length, h("ul", { class: "coord-list" }, (ch.removedRules ?? []).map((x) => h("li", { class: "coord-row" }, h("div", { class: "coord-main" },
        h("strong", { class: "mono" }, x.code), h("div", { class: "coord-codes" }, x.expression)))))),
    );
  }

  private headerBody(hdr: Header, axis: Header[], what: string, letter: string): Node {
    const { index } = this;
    const tpl = this.t;
    const inherited = ancestors(axis, hdr).filter((a) => a.adds.length || a.metric);
    const kp = hdr.keyProp;
    const pairs = (ps: Pair[]) => h("ul", { class: "coord-list" }, ps.map((p) => this.pairItem(p, null)));
    const metricRow = (m: string) => h("ul", { class: "coord-list" }, this.coordRow(t("t.metric"),
      h("a", { class: "quiet", href: href({ release: index.release, page: "metric", id: m }) }, tpl.dict.metrics[m]?.label ?? m), m, null));
    return h("div", {},
      kp ? [h("h3", {}, t("t.keyhead")),
        h("p", {}, t("t.keytext1", { w: what }), letter === "s" ? t("t.keytext.s") : t("t.keytext.r")),
        dl([[t("t.property"), h("span", {}, kp.label ?? "?", " ", h("code", {}, kp.code))], [t("t.datatype"), kp.datatype], [t("t.domain"), kp.domain]]),
        kp.values.length ? [h("p", { class: "hint" }, t("t.allowedlist", { n: kp.values.length })),
          h("ul", { class: "values" }, kp.values.map((v) => h("li", {}, v.label ?? "", v.code ? [" ", h("code", {}, v.code)] : null)))] : null] : null,
      h("h3", {}, t("t.fixes", { w: what })),
      hdr.metric ? metricRow(hdr.metric) : null,
      hdr.adds.length ? pairs(hdr.adds) : !hdr.metric && !kp ? h("p", { class: "hint" }, hdr.abstract ? t("t.nothing.group") : t("t.nothing")) : null,
      inherited.length ? [h("h3", {}, t("t.inherited")),
        h("p", { class: "hint" }, t("t.inherited.hint")),
        inherited.map((a) => h("div", { class: "inherited" },
          h("p", {}, h("code", {}, `${letter}${a.code}`), " ", a.label),
          a.metric ? metricRow(a.metric) : null,
          a.adds.length ? pairs(a.adds) : null))] : null,
    );
  }

  private infoBody(): Node {
    const tpl = this.t;
    const active = tpl.rules.filter((r) => r.active).length;
    return h("div", {},
      h("p", {}, tpl.name),
      dl([
        [t("t.fw"), [...new Set(tpl.modules.map((m) => m.framework_name))].join(", ")],
        [t("t.modules"), tpl.modules.map((m) => `${m.module} ${m.version}${m.from ? ` (${t("t.from", { d: m.from })})` : ""}`).join(", ")],
        [t("t.cells"), num(Object.keys(tpl.cells).length)],
        [t("t.rules"), h("button", { type: "button", class: "ghost", onclick: () => this.setTab("rules") }, t("t.rulesInfo", { a: num(active), n: num(tpl.rules.length) }))],
      ]),
      h("h3", {}, t("t.howto")),
      h("ul", { class: "notes" },
        h("li", {}, t("t.how1a"), h("kbd", {}, "g"), t("t.how1b")),
        h("li", {}, t("t.how2")),
        h("li", {}, t("t.how3")),
        h("li", {}, t("t.how4a"), h("kbd", {}, "?"), t("t.how4b"), h("a", { href: href({ release: this.index.release, page: "model" }) }, t("nav.model")), ".")),
      tpl.tableContext.metric || tpl.tableContext.adds.length ? [
        h("h3", {}, t("t.wholeTemplate")),
        tpl.tableContext.metric ? h("ul", { class: "coord-list" }, this.coordRow(t("t.metric"), tpl.dict.metrics[tpl.tableContext.metric]?.label ?? tpl.tableContext.metric, tpl.tableContext.metric, null)) : null,
        tpl.tableContext.adds.length ? h("ul", { class: "coord-list" }, tpl.tableContext.adds.map((p) => this.pairItem(p, null))) : null,
      ] : null,
    );
  }
}
