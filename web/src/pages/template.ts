import { cellHref, href, loadDescriptions, loadTemplate, tcode, type Route } from "../data";
import { h } from "../dom";
import { refCode, renderRule, ruleCells } from "../rules";
import type { CellInfo, Descriptions, Header, Pair, RefSeg, ReleaseIndex, Rule, Source, Template } from "../types";

// ---------------------------------------------------------------- vocabulary

const SOURCE_DE: Record<string, string> = { row: "Zeile", col: "Spalte", sheet: "Blatt", table: "Bogen" };
const PERIOD_DE: Record<string, string> = { Stock: "Bestand (Stichtag)", Flow: "Bewegung (Zeitraum)" };
const SIGN_DE: Record<string, string> = { positive: "positiv", negative: "negativ", both: "beliebig" };
const AXIS_OF: Record<string, keyof Template["axes"]> = { r: "Y", c: "X", s: "Z" };

const cellKey = (row?: string | null, col?: string | null, sheet?: string | null) => `${row ?? ""}|${col ?? ""}|${sheet ?? ""}`;

function sourceText(src: Source, cell: { row: string; col: string; sheet: string }): string {
  switch (src) {
    case "row": return cell.row ? `Zeile r${cell.row}` : "offene Zeile";
    case "col": return `Spalte c${cell.col}`;
    case "sheet": return cell.sheet ? `Blatt s${cell.sheet}` : "Blatt";
    case "table": return "ganzer Bogen";
    default: return "implizit";
  }
}

// ---------------------------------------------------------------- layout helpers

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
  for (const r of rows) {
    const root = rootOf(r);
    if (root.id !== r.id && pos.get(root.id)! > pos.get(r.id)!) totalAtBottom.add(root.id);
  }
  return new Map(rows.map((r) => {
    const root = rootOf(r);
    return [r.id, totalAtBottom.has(root.id) && r.id !== root.id ? r.depth - 1 : r.depth];
  }));
}

type HeadCell = { hdr: Header; group: boolean; span: number; rowspan: number };

/** Column header rows: abstract ancestors become grouping cells with colspan; a column label
 *  without groups above it reaches up through the empty levels (rowspan), as in the EBA templates. */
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
    let prevGroupCol = -2;
    cols.forEach((col, i) => {
      const chain = chains[i];
      if (lvl < chain.length) {
        const g = chain[lvl];
        const last = row[row.length - 1];
        if (last && last.group && last.hdr.id === g.id && prevGroupCol === i - 1) last.span++;
        else row.push({ hdr: g, group: true, span: 1, rowspan: 1 });
        prevGroupCol = i;
      } else if (lvl === chain.length) {
        row.push({ hdr: col, group: false, span: 1, rowspan: levels - lvl + 1 });
      }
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

// ---------------------------------------------------------------- page state

interface Ctx {
  route: Route;
  index: ReleaseIndex;
  t: Template;
  desc: Descriptions;
  hoverRule: Rule | null;
  go: (r: Route) => void;
}

let tableHost: HTMLElement | null = null;
let ctxRef: Ctx | null = null;

export async function templatePage(route: Route, index: ReleaseIndex, go: (r: Route) => void): Promise<HTMLElement> {
  const [t, desc] = await Promise.all([loadTemplate(index.release, route.id!), loadDescriptions(index.release)]);
  const ctx: Ctx = { route, index, t, desc, hoverRule: null, go };
  ctxRef = ctx;
  document.title = `${tcode(t.code)} · template-book`;
  tableHost = h("div", { class: "table-host" });
  const page = h("main", { class: "with-panel" },
    h("section", { class: "sheet" }, renderHead(ctx), t.flags.IsAbstract ? null : renderTabs(ctx), t.flags.IsAbstract ? null : tableHost),
    renderPanel(ctx),
  );
  refreshTable();
  return page;
}

// scroll position of the table, kept while navigating between cells of the same template
const lastScroll = { code: "", left: 0, top: 0 };

function refreshTable(): void {
  if (!tableHost || !ctxRef || ctxRef.t.flags.IsAbstract) return;
  const code = ctxRef.t.code;
  const wrap = renderTable(ctxRef);
  wrap.addEventListener("scroll", () => Object.assign(lastScroll, { code, left: wrap.scrollLeft, top: wrap.scrollTop }));
  tableHost.replaceChildren(wrap);
  if (lastScroll.code === code) {
    // after the element is in the DOM
    requestAnimationFrame(() => { wrap.scrollLeft = lastScroll.left; wrap.scrollTop = lastScroll.top; });
  } else Object.assign(lastScroll, { code, left: 0, top: 0 });
}

// ---------------------------------------------------------------- head

function renderHead(ctx: Ctx): HTMLElement {
  const { t, index } = ctx;
  const rel = index.release;
  const fws = [...new Set(t.modules.map((m) => m.framework))];
  const keyCols = t.axes.X.filter((x) => x.key);
  const keySheets = t.axes.Z.filter((z) => z.key);
  return h("header", { class: "sheet-head" },
    h("nav", { class: "crumbs" },
      h("a", { href: href({ release: rel, page: "home" }) }, "Bögen"), " › ",
      fws.join(", "), " › ",
      [...new Set(t.modules.map((m) => m.module))].join(", "),
      t.parent ? [" › ", h("a", { href: href({ release: rel, page: "template", id: t.parent }) }, tcode(t.parent))] : null,
    ),
    h("h1", {}, h("span", { class: "tcode" }, tcode(t.code)), " ", t.name),
    t.description ? h("p", { class: "muted" }, t.description) : null,
    t.flags.IsAbstract ? h("div", { class: "notice info" },
      h("p", {}, "Dieser Bogen ist ein Oberbogen: Er besteht aus Teilbögen, die jeweils eigene Zellen haben."),
      h("ul", {}, t.children.map((c) => h("li", {}, h("a", { href: href({ release: rel, page: "template", id: c.code }) }, tcode(c.code)), " – ", c.name)))) : null,
    keyCols.length && t.flags.HasOpenRows ? h("p", { class: "notice info" },
      "Offene Zeilen: Die Anzahl der Zeilen ist nicht vorgegeben. Jede gemeldete Zeile wird durch ",
      keyCols.map((k, i) => [i ? " und " : "", h("a", { href: href({ ...ctx.route, row: undefined, col: undefined, hdr: "c" + k.code }) }, `„${k.label}“ (c${k.code})`)]),
      " identifiziert.") : null,
    keySheets.length ? h("p", { class: "notice info" },
      "Offene Blätter: Der Bogen wird je ",
      keySheets.map((k, i) => [i ? " und " : "", h("a", { href: href({ ...ctx.route, row: undefined, col: undefined, hdr: "s" + k.code }) }, `„${k.label}“`)]),
      " einmal ausgefüllt; der Wert ist Teil jeder Zelle.") : null,
  );
}

function renderTabs(ctx: Ctx): HTMLElement | null {
  const tabs = ctx.t.axes.Z.filter((z) => !z.abstract && !z.key);
  if (!tabs.length) return null;
  const current = currentSheet(ctx);
  return h("nav", { class: "tabs" }, tabs.map((z) =>
    h("a", { href: href({ release: ctx.index.release, page: "template", id: ctx.t.code, sheet: z.code }), class: z.code === current ? "active" : "" }, `s${z.code} ${z.label}`)));
}

function currentSheet(ctx: Ctx): string {
  const tabs = ctx.t.axes.Z.filter((z) => !z.abstract && !z.key);
  return ctx.route.sheet ?? tabs[0]?.code ?? "";
}

// ---------------------------------------------------------------- table

function renderTable(ctx: Ctx): HTMLElement {
  const { t, route } = ctx;
  const sheet = currentSheet(ctx);
  const cols = t.axes.X.filter((c) => !c.abstract);
  let rows = t.axes.Y;
  const openRow = Object.keys(t.cells).some((k) => k.startsWith("|"));
  if (openRow) rows = [...rows, { id: -1, code: "", label: "jede gemeldete Zeile", parent: null, depth: 0, abstract: false, key: false, adds: [], metric: null }];
  const indent = rowIndent(t.axes.Y);
  const selected = route.row !== undefined && route.col !== undefined ? cellKey(route.row, route.col, sheet) : null;
  const selHdr = route.hdr;

  const highlight = new Set<string>();
  if (ctx.hoverRule) {
    for (const k of ruleCells(ctx.hoverRule, t.code)) {
      const [r, c, z] = k.split("|");
      for (const row of r === "*" ? rows.map((x) => x.code) : [r])
        for (const col of c === "*" ? cols.map((x) => x.code) : [c]) highlight.add(cellKey(row, col, z || sheet));
    }
  }
  const hdrLink = (axis: string, code: string) => href({ release: ctx.index.release, page: "template", id: t.code, sheet: route.sheet, hdr: axis + code });
  const isSelRow = (code: string) => selected !== null && route.row === code;
  const isSelCol = (code: string) => selected !== null && route.col === code;

  const head = headerRows(cols, t.axes.X);
  const thead = h("thead", {},
    head.map((cellsInRow, i) => h("tr", {},
      i === 0 ? h("th", { colspan: 2, rowspan: head.length, class: "corner" }) : null,
      cellsInRow.map((hc) => hc.group
        ? h("th", { colspan: hc.span, class: "group" },
            h("a", { href: hdrLink("c", hc.hdr.code), class: selHdr === "c" + hc.hdr.code ? "hdr sel" : "hdr" }, hc.hdr.label))
        : h("th", { rowspan: hc.rowspan, class: `col-label${hc.hdr.key ? " key" : ""}${isSelCol(hc.hdr.code) ? " src-col" : ""}`, scope: "col" },
            h("a", { href: hdrLink("c", hc.hdr.code), class: selHdr === "c" + hc.hdr.code ? "hdr sel" : "hdr", title: "Was diese Spalte festlegt" }, hc.hdr.label),
            hc.hdr.key ? h("span", { class: "key-mark", title: "Schlüsselspalte" }, "Schlüssel") : null)))),
    h("tr", {}, h("th", { class: "corner" }, h("span", { class: "muted" }, "Zeile")), h("th", { class: "corner" }), cols.map((c) => h("th", { class: "code" }, c.code))),
  );

  const tbody = h("tbody", {}, rows.map((r) => h("tr", { class: r.abstract ? "abstract" : r.id === -1 ? "open-row" : "" },
    h("th", { class: `code${isSelRow(r.code) ? " src-row" : ""}`, scope: "row" }, r.id === -1 ? "*" : r.code),
    h("th", { class: `row-label${isSelRow(r.code) ? " src-row" : ""}`, scope: "row", style: `padding-left:${0.5 + (indent.get(r.id) ?? 0) * 1.1}rem` },
      r.id === -1 ? h("em", {}, r.label) : h("a", { href: hdrLink("r", r.code), class: selHdr === "r" + r.code ? "hdr sel" : "hdr", title: "Was diese Zeile festlegt" }, r.label)),
    cols.map((c) => {
      const key = cellKey(r.code, c.code, sheet);
      const cell = t.cells[key];
      if (c.key && r.id === -1) return h("td", { class: "keycell", title: "Wert wird vom Melder angegeben" }, "Schlüssel");
      if (!cell || r.abstract) return h("td", { class: "na", title: "Keine Meldezelle" });
      const cls = ["cell", cell.void || cell.excluded ? "void" : "", key === selected ? "selected" : "", highlight.has(key) ? "hl" : ""].join(" ");
      return h("td", { class: cls },
        h("a", { href: href({ release: ctx.index.release, page: "template", id: t.code, row: r.code, col: c.code, sheet: route.sheet }), "aria-label": `Zeile ${r.code || "*"}, Spalte ${c.code}`, onclick: () => { revealPanel = true; } },
          cell.rules.length ? h("span", { class: "rule-count", title: `${cell.rules.length} Regeln` }, String(cell.rules.length)) : null));
    }),
  )));
  return h("div", { class: "table-wrap" }, h("table", { class: "template" }, thead, tbody));
}

export let revealPanel = false;
export function consumeReveal(): boolean { const r = revealPanel; revealPanel = false; return r; }

// ---------------------------------------------------------------- panel

function dl(items: [string, Node | string | null | undefined][]): HTMLElement {
  return h("dl", {}, items.filter(([, v]) => v).map(([k, v]) => [h("dt", {}, k), h("dd", {}, v!)]));
}

function pairRow(ctx: Ctx, [dim, mem]: Pair, src?: string): HTMLElement {
  const { t, desc, index } = ctx;
  const memDesc = desc.members[mem];
  return h("tr", {},
    h("td", {}, h("a", { href: href({ release: index.release, page: "dim", id: dim }) }, t.dict.dims[dim] ?? dim), h("br"), h("code", {}, dim)),
    h("td", {}, t.dict.members[mem] ?? mem, h("br"), h("code", {}, mem),
      memDesc ? h("details", { class: "desc" }, h("summary", {}, "Definition"), h("p", {}, memDesc)) : null),
    src !== undefined ? h("td", { class: "src" }, src) : null,
  );
}

function onRef(ctx: Ctx, ref: RefSeg): void {
  const { t, index } = ctx;
  if (ref.table === t.code) {
    if (ref.row && ref.col) ctx.go({ ...ctx.route, row: ref.row, col: ref.col, sheet: ref.sheet ?? ctx.route.sheet, hdr: undefined });
    return;
  }
  if (index.templates.some((x) => x.code === ref.table))
    ctx.go({ release: index.release, page: "template", id: ref.table, row: ref.row ?? undefined, col: ref.col ?? undefined });
}

function renderPanel(ctx: Ctx): HTMLElement {
  const { route, t } = ctx;
  if (route.hdr) return renderHeaderPanel(ctx, route.hdr);
  const sheet = currentSheet(ctx);
  const cell = route.row !== undefined && route.col !== undefined ? t.cells[cellKey(route.row, route.col, sheet)] : undefined;
  if (cell) return renderCellPanel(ctx, cell, { row: route.row!, col: route.col!, sheet });
  return renderTemplateInfo(ctx);
}

function renderTemplateInfo(ctx: Ctx): HTMLElement {
  const { t } = ctx;
  const active = t.rules.filter((r) => r.active).length;
  return h("aside", { class: "panel" },
    h("h2", {}, tcode(t.code)),
    h("p", {}, t.name),
    dl([
      ["Rahmenwerk", [...new Set(t.modules.map((m) => m.framework_name))].join(", ")],
      ["Module", t.modules.map((m) => `${m.module} ${m.version}${m.from ? ` (ab ${m.from})` : ""}`).join(", ")],
      ["Zellen", String(Object.keys(t.cells).length)],
      ["Regeln", `${t.rules.length} Regeln berühren diesen Bogen, davon ${active} in einem Modul aktiv`],
    ]),
    h("h3", {}, "So liest du diesen Bogen"),
    h("ul", { class: "hint-list" },
      h("li", {}, "Klick auf eine ", h("strong", {}, "Zelle"), ": Datenpunkt, Herkunft jeder Koordinate und Validierungsregeln."),
      h("li", {}, "Klick auf eine ", h("strong", {}, "Zeilen- oder Spaltenbeschriftung"), ": welche Dimensionen und Member sie festlegt."),
      h("li", {}, "Mehr zum Aufbau: ", h("a", { href: href({ release: ctx.index.release, page: "model" }) }, "Das Datenmodell erklärt"), "."),
    ),
    t.tableContext.metric || t.tableContext.adds.length ? [
      h("h3", {}, "Gilt für den ganzen Bogen"),
      t.tableContext.metric ? h("p", {}, "Metrik: ", t.dict.metrics[t.tableContext.metric]?.label ?? t.tableContext.metric) : null,
      t.tableContext.adds.length ? h("table", { class: "dims" }, h("tbody", {}, t.tableContext.adds.map((p) => pairRow(ctx, p)))) : null,
    ] : null,
  );
}

function renderHeaderPanel(ctx: Ctx, hdrKey: string): HTMLElement {
  const { t, index } = ctx;
  const axisName = AXIS_OF[hdrKey[0]];
  const axis = t.axes[axisName] ?? [];
  const hdr = axis.find((x) => x.code === hdrKey.slice(1));
  const what = { r: "Zeile", c: "Spalte", s: "Blatt" }[hdrKey[0]] ?? "Achse";
  if (!hdr) return renderTemplateInfo(ctx);
  const inherited = ancestors(axis, hdr).filter((a) => a.adds.length || a.metric);
  const kp = hdr.keyProp;
  return h("aside", { class: "panel" },
    h("p", { class: "cell-code" }, `${what} ${hdrKey[0]}${hdr.code}`),
    h("h2", {}, hdr.label),
    h("a", { class: "link", href: href({ release: index.release, page: "template", id: t.code, sheet: ctx.route.sheet }) }, "Auswahl aufheben"),
    kp ? h("section", {},
      h("h3", {}, "Schlüssel (offene Achse)"),
      h("p", {}, `Diese ${what} ist kein fester Wert, sondern wird vom Melder ausgefüllt. Sie identifiziert, `,
        hdrKey[0] === "s" ? "für welchen Wert ein Blatt gilt." : "welche Zeile gemeint ist."),
      dl([["Eigenschaft", h("span", {}, kp.label ?? "?", " ", h("code", {}, kp.code))], ["Datentyp", kp.datatype], ["Domäne", kp.domain]]),
      kp.values.length ? [h("p", { class: "muted" }, `Erlaubte Werte (${kp.values.length}):`),
        h("ul", { class: "values" }, kp.values.map((v) => h("li", {}, v.label ?? "", v.code ? [" ", h("code", {}, v.code)] : null)))] : null,
    ) : null,
    h("section", {},
      h("h3", {}, `Was diese ${what} festlegt`),
      hdr.metric ? h("p", {}, "Metrik: ", h("a", { href: href({ release: index.release, page: "metric", id: hdr.metric }) }, t.dict.metrics[hdr.metric]?.label ?? hdr.metric), " ", h("code", {}, hdr.metric)) : null,
      hdr.adds.length ? h("table", { class: "dims" },
        h("thead", {}, h("tr", {}, h("th", {}, "Dimension"), h("th", {}, "Member"))),
        h("tbody", {}, hdr.adds.map((p) => pairRow(ctx, p))))
        : !hdr.metric && !kp ? h("p", { class: "muted" }, hdr.abstract ? "Nichts – das ist nur eine Gruppenüberschrift." : "Keine eigenen Dimensionen; die Bedeutung kommt aus übergeordneten Überschriften oder den Spalten.") : null,
      inherited.length ? [h("h3", {}, "Von übergeordneten Überschriften"),
        h("p", { class: "hint" }, "Diese Festlegungen gelten mit, außer die nähere Überschrift legt dieselbe Dimension anders fest."),
        inherited.map((a) => h("div", { class: "inherited" },
          h("p", {}, h("code", {}, `${hdrKey[0]}${a.code}`), " ", a.label),
          a.metric ? h("p", { class: "muted" }, "Metrik: ", t.dict.metrics[a.metric]?.label ?? a.metric) : null,
          a.adds.length ? h("table", { class: "dims" }, h("tbody", {}, a.adds.map((p) => pairRow(ctx, p)))) : null))] : null,
    ),
  );
}

function renderCellPanel(ctx: Ctx, cell: CellInfo, at: { row: string; col: string; sheet: string }): HTMLElement {
  const { t, index, desc } = ctx;
  const rowH = t.axes.Y.find((r) => r.code === at.row);
  const colH = t.axes.X.find((c) => c.code === at.col);
  const handlers = {
    release: index.release, currentTable: t.code,
    onRef: (r: RefSeg) => onRef(ctx, r),
    onHover: (rule: Rule | null) => { ctx.hoverRule = rule; refreshTable(); },
  };
  const rules = cell.rules.map((code) => t.rules.find((r) => r.code === code)!).filter(Boolean)
    .sort((a, b) => (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1) || a.code.localeCompare(b.code));
  const active = rules.filter((r) => r.active);
  const inactive = rules.filter((r) => !r.active);
  const dp = cell.dp;
  const metric = dp?.m ? t.dict.metrics[dp.m] : undefined;
  const metricDesc = dp?.m ? desc.metrics[dp.m] : undefined;

  return h("aside", { class: "panel" },
    h("p", { class: "cell-code" }, "{" + refCode({ table: t.code, row: at.row || "*", col: at.col, sheet: at.sheet || null }) + "}"),
    h("h2", {}, rowH?.label ?? (at.row === "" ? "Offene Zeile" : "")),
    h("p", { class: "muted" }, colH?.label ?? ""),
    h("a", { class: "link", href: href({ release: index.release, page: "template", id: t.code, sheet: ctx.route.sheet }) }, "Auswahl aufheben"),

    h("section", {},
      h("h3", {}, "Datenpunkt"),
      dp ? [
        h("p", { class: "formula" }, "Datenpunkt = ", h("span", { class: "tok metric" }, "Metrik"), " + ",
          dp.d.length ? h("span", { class: "tok dims" }, `${dp.d.length} Dimension${dp.d.length > 1 ? "en" : ""}`) : "keine Dimensionen",
          t.axes.Z.some((z) => z.key) || at.row === "" ? [" + ", h("span", { class: "tok key" }, "Schlüssel")] : null),
        h("table", { class: "dims compose" },
          h("thead", {}, h("tr", {}, h("th", {}, "Koordinate"), h("th", {}, "Wert"), h("th", {}, "kommt aus"))),
          h("tbody", {},
            h("tr", { class: "metric-row" },
              h("td", {}, h("strong", {}, "Metrik")),
              h("td", {}, dp.m ? h("a", { href: href({ release: index.release, page: "metric", id: dp.m }) }, metric?.label ?? dp.m) : "?", h("br"), h("code", {}, dp.m ?? ""),
                metricDesc ? h("details", { class: "desc" }, h("summary", {}, "Definition"), h("p", {}, metricDesc)) : null),
              h("td", { class: `src src-${dp.mFrom ?? "none"}` }, sourceText(dp.mFrom, at))),
            dp.d.map(([dim, mem, src]) => {
              const row = pairRow(ctx, [dim, mem]);
              row.appendChild(h("td", { class: `src src-${src ?? "none"}` }, sourceText(src, at)));
              return row;
            }),
            // open axes: the reporter supplies these values, so they are not in the stored context
            [...t.axes.Z.filter((z) => z.key && z.keyProp).map((z) => ["sheet", z] as const),
             ...(at.row === "" ? t.axes.X.filter((x) => x.key && x.keyProp).map((x) => ["row", x] as const) : [])].map(([where, k]) =>
              h("tr", { class: "key-row" },
                h("td", {}, k.keyProp!.label ?? k.label, h("br"), h("code", {}, k.keyProp!.code)),
                h("td", {}, h("em", {}, where === "sheet" ? "je Blatt vom Melder angegeben" : "je Zeile vom Melder angegeben"),
                  k.keyProp!.values.length ? [h("br"), h("a", { href: href({ release: index.release, page: "template", id: t.code, sheet: ctx.route.sheet, hdr: (where === "sheet" ? "s" : "c") + k.code }) }, `${k.keyProp!.values.length} erlaubte Werte`)] : null),
                h("td", { class: "src src-sheet" }, where === "sheet" ? "offenes Blatt" : "Schlüsselspalte"))),
          ),
        ),
        dl([
          ["Datentyp", metric?.datatype],
          ["Periode", metric?.period ? (PERIOD_DE[metric.period] ?? metric.period) : null],
          ["Vorzeichen", cell.sign ? (SIGN_DE[cell.sign] ?? cell.sign) : null],
          ["Variable", String(dp.v)],
        ]),
        dp.d.some(([, , s]) => s === null) || dp.mFrom === null
          ? h("p", { class: "hint" }, "„implizit“: Die Koordinate steht an keiner Überschrift, sondern ist direkt am Datenpunkt hinterlegt.") : null,
      ] : h("p", { class: "muted" }, "Dieser Zelle ist kein Datenpunkt zugeordnet."),
    ),

    h("section", {},
      h("h3", {}, `Validierungsregeln (${rules.length})`),
      rules.length ? h("p", { class: "hint" }, "Fahre über eine Regel, um ihre Zellen im Bogen zu markieren.") : h("p", { class: "muted" }, "Keine Regeln."),
      active.map((r) => renderRule(r, handlers)),
      inactive.length ? h("details", { class: "inactive-rules" },
        h("summary", {}, `${inactive.length} weitere Regel${inactive.length > 1 ? "n" : ""} ohne aktives Modul in diesem Release`),
        inactive.map((r) => renderRule(r, handlers))) : null,
    ),
  );
}

export { cellHref, SOURCE_DE };
