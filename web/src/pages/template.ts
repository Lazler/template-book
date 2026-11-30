import { href, loadDescriptions, loadTemplate, tcode, type Route } from "../data";
import { h } from "../dom";
import { num, periodKey, t } from "../i18n";
import { copy, panelCollapsed, setPanelCollapsed } from "../prefs";
import { openRule, refCode, resetRuleListPaging, ruleCells, ruleList, ruleListKey, type RuleHandlers } from "../rules";
import type { CellInfo, Descriptions, Header, Pair, RefSeg, ReleaseIndex, Rule, Source, Template } from "../types";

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

type PanelTab = "dp" | "rules" | "info";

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
  private toolbarHost = h("div");
  private tabsHost = h("div");

  private constructor(readonly index: ReleaseIndex, readonly t: Template, readonly desc: Descriptions, route: Route, private go: (r: Route, replace?: boolean) => void) {
    this.route = route;
    this.el = h("main", { class: `workspace${panelCollapsed() ? " panel-collapsed" : ""}` },
      h("section", { class: "sheet" }, this.head(), this.toolbarHost, this.tabsHost, this.t.flags.IsAbstract ? null : this.tableHost),
      this.panelHost);
    this.update(route);
  }

  static async create(route: Route, index: ReleaseIndex, go: (r: Route, replace?: boolean) => void): Promise<TemplateView> {
    const [tpl, desc] = await Promise.all([loadTemplate(index.release, route.id!), loadDescriptions(index.release)]);
    return new TemplateView(index, tpl, desc, route, go);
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
    document.title = `${tcode(this.t.code)} · template-book`;
    if (!this.t.flags.IsAbstract && this.sheet() !== this.sheetShown) this.renderTable();
    this.tabsHost.replaceChildren(this.tabs() ?? "");
    const cellKey = this.selected ? key3(this.selected.row, this.selected.col, this.selected.sheet) : null;
    if (cellKey !== prevCell) { this.hover = null; resetRuleListPaging(); }
    if (route.rule) openRule(route.rule);
    if (!route.hdr && !cellKey && this.tab === "dp") this.tab = "info";
    if ((route.hdr || cellKey) && this.tab === "info") this.tab = "dp";
    this.markSelection();
    this.renderToolbar();
    this.renderPanel();
    if (cellKey) this.cellEls.get(cellKey)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  private sheet(): string {
    const tabs = this.t.axes.Z.filter((z) => !z.abstract && !z.key);
    return this.route.sheet ?? tabs[0]?.code ?? "";
  }

  private link(over: Partial<Route>): Route {
    return { release: this.index.release, page: "template", id: this.t.code, sheet: this.route.sheet, rule: this.route.rule, ...over };
  }

  // ------------------------------------------------------------ head, toolbar, tabs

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
        fws.map((f, i) => [i ? "," : "", h("a", { href: href({ release: rel, page: "home", fw: f }) }, f)]), "›",
        [...new Set(inScope.map((m) => m.module))].map((m, i) => [i ? "," : "", h("a", { href: href({ release: rel, page: "home", mod: m }) }, m)]),
        tpl.parent ? ["›", h("a", { href: href({ release: rel, page: "template", id: tpl.parent }) }, tcode(tpl.parent))] : null),
      h("h1", {}, h("span", { class: "tcode" }, tcode(tpl.code)), tpl.name),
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
        h("div", { class: "legend", "aria-label": t("t.legend") },
          h("span", {}, h("span", { class: "num" }, "5"), t("t.l.count")),
          h("span", {}, h("span", { class: "sw sel" }), t("t.l.sel")),
          h("span", {}, h("span", { class: "sw hl" }), t("t.l.hl")),
          h("span", {}, h("span", { class: "sw void" }), t("t.l.void")),
          this.t.axes.X.some((x) => x.key) ? h("span", {}, h("span", { class: "sw key" }), t("t.l.key")) : null,
          h("span", { class: "hint" }, t("t.l.hint"))),
        h("span", { style: "flex:1" }),
        h("button", { type: "button", class: "btn small", onclick: () => this.togglePanel(), "aria-pressed": String(!collapsed) }, collapsed ? t("t.panel.show") : t("t.panel.hide"), h("kbd", {}, "p")),
      ),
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
    setPanelCollapsed(c);
    this.renderToolbar();
    this.renderPanel();
  }

  // ------------------------------------------------------------ table

  private renderTable(): void {
    const tpl = this.t;
    const sheet = this.sheet();
    this.sheetShown = sheet;
    this.cellEls.clear();
    this.grid = [];
    this.marked = { sel: null, hl: new Set(), focus: null };
    const cols = tpl.axes.X.filter((c) => !c.abstract);
    let rows = tpl.axes.Y;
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
      h("tr", {}, h("th", { class: "corner codehead" }, t("t.row")), h("th", { class: "corner" }), cols.map((c) => h("th", { class: "codehead" }, c.code))),
    );

    const tbody = h("tbody", {}, rows.map((r) => {
      const gridRow: string[] = [];
      const tr = h("tr", { class: r.abstract ? "abstract" : r.id === -1 ? "open-row" : "", "data-row": r.code },
        h("th", { class: "code", scope: "row" }, r.id === -1 ? "*" : r.code),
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
    wrap.addEventListener("keydown", (e) => this.onGridKey(e));
    this.tableHost.replaceChildren(wrap);
    this.markSelection();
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
  copyLink(): void { copy(location.href, t("link")); }
  clear(): boolean {
    if (this.route.rule) { this.go(this.link({ rule: undefined, row: this.route.row, col: this.route.col, hdr: this.route.hdr })); return true; }
    if (this.route.hdr || this.selected) { this.go(this.link({ row: undefined, col: undefined, hdr: undefined })); return true; }
    return false;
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
      tabs = [["dp", t("t.tab.dp"), null], ["rules", t("t.tab.rules"), this.activeRules(cell.rules)]];
      if (this.tab === "info") this.tab = "dp";
      body = () => (this.tab === "rules" ? ruleList(rules, this.handlers()) : this.cellBody(cell, sel));
    } else {
      head = h("div", { class: "panel-head" }, h("div", { class: "titles" }, h("p", { class: "coord" }, tcode(tpl.code)), h("h2", {}, t("t.about"))), collapse);
      tabs = [["info", t("t.tab.info"), null], ["rules", t("t.tab.allrules"), tpl.rules.filter((r) => r.active).length]];
      if (this.tab === "dp") this.tab = "info";
      body = () => (this.tab === "rules" ? ruleList(tpl.rules, this.handlers()) : this.infoBody());
    }

    const tabBar = tabs.length > 1 ? h("div", { class: "panel-tabs", role: "tablist" }, tabs.map(([id, label, n]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(this.tab === id), onclick: () => this.setTab(id) },
        label, n !== null ? h("span", { class: "n" }, num(n)) : null, h("kbd", { style: "margin-left:.35rem" }, id === "rules" ? "r" : "d")))) : null;
    const infoOnly = !route.hdr && !cell;
    this.panelHost.replaceChildren(h("aside", { class: `panel${infoOnly ? " info-only" : ""}`, "aria-label": t("t.details") }, head, tabBar, h("div", { class: "panel-body" }, body())));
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
      h("div", { class: "src-legend", "aria-hidden": "true" }, h("span", { class: "pill row" }, t("t.row")), h("span", { class: "pill col" }, t("t.col")),
        tpl.axes.Z.length ? h("span", { class: "pill sheet" }, t("t.sheet")) : null),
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
        [t("t.dpid"), String(dp.v)],
        [t("t.rules"), cell.rules.length ? h("button", { type: "button", class: "ghost", onclick: () => this.setTab("rules") },
          t("t.rulesActive", { a: active }) + (active !== cell.rules.length ? t("t.rulesTotal", { n: cell.rules.length }) : "") + " →") : t("t.none")],
      ]),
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
