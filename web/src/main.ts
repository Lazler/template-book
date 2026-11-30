import "./style.css";
import { h } from "./dom";
import { refCode, renderRule, ruleCells } from "./rules";
import type { Header, RefSeg, ReleaseIndex, Rule, Template } from "./types";

// ---------------------------------------------------------------- state & routing
// #/<release>/<template>[/r<row>/c<col>[/s<sheet>]]

interface Route { release?: string; table?: string; row?: string; col?: string; sheet?: string }

const state: {
  releases: string[];
  index?: ReleaseIndex;
  template?: Template;
  route: Route;
  hoverRule: Rule | null;
} = { releases: [], route: {}, hoverRule: null };

const cache = new Map<string, Promise<unknown>>();
function getJSON<T>(path: string): Promise<T> {
  if (!cache.has(path)) cache.set(path, fetch(`data/${path}`).then((r) => {
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  }));
  return cache.get(path) as Promise<T>;
}

function parseRoute(): Route {
  const [release, table, ...rest] = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const r: Route = { release: release || undefined, table: table || undefined };
  for (const p of rest) {
    if (p.startsWith("r")) r.row = p.slice(1);
    else if (p.startsWith("c")) r.col = p.slice(1);
    else if (p.startsWith("s")) r.sheet = p.slice(1);
  }
  return r;
}

function href(r: Route): string {
  const parts = [r.release, r.table].filter(Boolean) as string[];
  if (r.row && r.col) parts.push("r" + r.row, "c" + r.col);
  if (r.sheet) parts.push("s" + r.sheet);
  return "#/" + parts.map(encodeURIComponent).join("/");
}

const go = (r: Route) => { location.hash = href(r); };
const cellKey = (row?: string | null, col?: string | null, sheet?: string | null) => `${row ?? ""}|${col ?? ""}|${sheet ?? ""}`;

// ---------------------------------------------------------------- layout helpers

/** Indentation per row. Hierarchies with the total at the bottom (total is the parent of
 *  everything above it) would otherwise indent the whole template by one level. */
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

/** Column header rows: abstract ancestors become grouping rows with colspan. */
function columnGroups(cols: Header[], all: Header[]): { label: string; span: number }[][] {
  const byId = new Map(all.map((c) => [c.id, c]));
  const chains = cols.map((c) => {
    const chain: Header[] = [];
    let p = c.parent !== null ? byId.get(c.parent) : undefined;
    while (p) { if (p.abstract) chain.unshift(p); p = p.parent !== null ? byId.get(p.parent) : undefined; }
    return chain;
  });
  const levels = Math.max(0, ...chains.map((c) => c.length));
  const rows: { label: string; span: number }[][] = [];
  for (let lvl = 0; lvl < levels; lvl++) {
    const row: { label: string; span: number; id?: number }[] = [];
    chains.forEach((chain) => {
      const g = chain[lvl];
      const last = row[row.length - 1];
      if (last && g && last.id === g.id) last.span++;
      else row.push({ label: g ? g.label : "", span: 1, id: g?.id });
    });
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- rendering

const app = document.getElementById("app")!;

function renderShell(): HTMLElement {
  const idx = state.index;
  const t = state.template;
  const releaseSel = h("select", { "aria-label": "Release", onchange: (e: Event) => go({ release: (e.target as HTMLSelectElement).value, table: state.route.table }) },
    state.releases.map((r) => h("option", { value: r, selected: r === idx?.release }, `Release ${r}`)));
  const tableSel = h("select", { "aria-label": "Meldebogen", onchange: (e: Event) => go({ release: idx?.release, table: (e.target as HTMLSelectElement).value }) },
    (idx?.templates ?? []).map((x) => h("option", { value: x.code, selected: x.code === t?.code }, `${x.code.replace("_", " ")} – ${x.name}`)));
  return h("header", { class: "top" },
    h("a", { class: "brand", href: "#/" }, "template-book"),
    releaseSel,
    idx && idx.status !== "released" ? h("span", { class: "badge warning", title: `Status laut EBA: ${idx.status}` }, idx.status) : null,
    tableSel,
  );
}

function renderTable(t: Template): HTMLElement {
  const sheet = state.route.sheet ?? (t.axes.Z.find((z) => !z.abstract)?.code ?? "");
  const cols = t.axes.X.filter((c) => !c.abstract);
  const rows = t.axes.Y;
  const indent = rowIndent(rows);
  const selected = state.route.row && state.route.col ? cellKey(state.route.row, state.route.col, sheet) : null;

  const highlight = new Set<string>();
  if (state.hoverRule) {
    for (const k of ruleCells(state.hoverRule, t.code)) {
      const [r, c, z] = k.split("|");
      for (const row of r === "*" ? rows.map((x) => x.code) : [r])
        for (const col of c === "*" ? cols.map((x) => x.code) : [c]) highlight.add(cellKey(row, col, z || sheet));
    }
  }

  const groupRows = columnGroups(cols, t.axes.X);
  const thead = h("thead", {},
    groupRows.map((gr) => h("tr", {}, h("th", { colspan: 2, class: "corner" }), gr.map((g) => h("th", { colspan: g.span, class: g.label ? "group" : "corner" }, g.label)))),
    h("tr", {}, h("th", { colspan: 2, class: "corner" }), cols.map((c) => h("th", { class: "col-label", scope: "col" }, c.label))),
    h("tr", {}, h("th", { colspan: 2, class: "corner" }), cols.map((c) => h("th", { class: "code" }, c.code))),
  );

  const tbody = h("tbody", {}, rows.map((r) => h("tr", { class: r.abstract ? "abstract" : "" },
    h("th", { class: "code", scope: "row" }, r.code),
    h("th", { class: "row-label", scope: "row", style: `padding-left:${0.5 + (indent.get(r.id) ?? 0) * 1.1}rem` }, r.label),
    cols.map((c) => {
      const key = cellKey(r.code, c.code, sheet);
      const cell = t.cells[key];
      if (!cell || r.abstract) return h("td", { class: "na", title: "Keine Meldezelle" });
      const cls = ["cell", cell.void || cell.excluded ? "void" : "", key === selected ? "selected" : "", highlight.has(key) ? "hl" : ""].join(" ");
      return h("td", { class: cls },
        h("button", { type: "button", "aria-label": `Zeile ${r.code}, Spalte ${c.code}`, onclick: () => { revealPanel = true; go({ ...state.route, row: r.code, col: c.code }); } },
          cell.rules.length ? h("span", { class: "rule-count", title: `${cell.rules.length} Regeln` }, String(cell.rules.length)) : null));
    }),
  )));

  return h("div", { class: "table-wrap" }, h("table", { class: "template" }, thead, tbody));
}

function dl(items: [string, Node | string | null | undefined][]): HTMLElement {
  return h("dl", {}, items.filter(([, v]) => v).map(([k, v]) => [h("dt", {}, k), h("dd", {}, v!)]));
}

const PERIOD_DE: Record<string, string> = { Stock: "Bestand (Stichtag)", Flow: "Bewegung (Zeitraum)" };
const SIGN_DE: Record<string, string> = { positive: "positiv", negative: "negativ", both: "beliebig" };

function onRef(ref: RefSeg): void {
  const t = state.template!;
  if (ref.table === t.code) {
    if (ref.row && ref.col) go({ ...state.route, row: ref.row, col: ref.col, sheet: ref.sheet ?? undefined });
    return;
  }
  if (state.index?.templates.some((x) => x.code === ref.table))
    go({ release: state.index.release, table: ref.table, row: ref.row ?? undefined, col: ref.col ?? undefined });
}

function renderPanel(t: Template): HTMLElement {
  const handlers = {
    currentTable: t.code,
    onRef,
    onHover: (rule: Rule | null) => { state.hoverRule = rule; refreshTable(); },
  };
  const { row, col } = state.route;
  const sheet = state.route.sheet ?? (t.axes.Z.find((z) => !z.abstract)?.code ?? "");
  const cell = row && col ? t.cells[cellKey(row, col, sheet)] : undefined;

  if (!cell) {
    const fw = [...new Set(t.modules.map((m) => m.framework_name))].join(", ");
    return h("aside", { class: "panel" },
      h("h2", {}, t.code.replace("_", " ")),
      h("p", {}, t.name),
      dl([
        ["Rahmenwerk", fw],
        ["Module", t.modules.map((m) => `${m.module} ${m.version}${m.from ? ` (ab ${m.from})` : ""}`).join(", ")],
        ["Zellen", String(Object.keys(t.cells).length)],
        ["Regeln", `${t.rules.length} Regeln berühren diesen Bogen`],
      ]),
      Object.entries(t.flags).some(([k, v]) => v && k.startsWith("HasOpen"))
        ? h("p", { class: "notice" }, "Dieser Bogen hat offene Achsen; deren Darstellung folgt noch.") : null,
      h("p", { class: "hint" }, "Klicke auf eine Zelle, um Datenpunkt und Validierungsregeln zu sehen."),
    );
  }

  const rowH = t.axes.Y.find((r) => r.code === row);
  const colH = t.axes.X.find((c) => c.code === col);
  const rules = cell.rules.map((code) => t.rules.find((r) => r.code === code)!).filter(Boolean)
    .sort((a, b) => Number(b.active) - Number(a.active) || (a.severity === "error" ? -1 : 0) - (b.severity === "error" ? -1 : 0) || a.code.localeCompare(b.code));
  const active = rules.filter((r) => r.active);
  const inactive = rules.filter((r) => !r.active);
  const dp = cell.dp;

  return h("aside", { class: "panel" },
    h("p", { class: "cell-code" }, "{" + refCode({ table: t.code, row: row!, col: col!, sheet: sheet || null }) + "}"),
    h("h2", {}, rowH?.label ?? ""),
    h("p", { class: "muted" }, colH?.label ?? ""),
    h("button", { type: "button", class: "link", onclick: () => go({ release: state.route.release, table: t.code }) }, "Auswahl aufheben"),

    h("section", {},
      h("h3", {}, "Datenpunkt"),
      dp ? [
        dl([
          ["Metrik", h("span", {}, dp.metric.label ?? "?", " ", h("code", {}, dp.metric.code ?? ""))],
          ["Datentyp", dp.metric.datatype],
          ["Periode", dp.metric.period ? (PERIOD_DE[dp.metric.period] ?? dp.metric.period) : null],
          ["Vorzeichen", cell.sign ? (SIGN_DE[cell.sign] ?? cell.sign) : null],
          ["Variable", String(dp.variable)],
        ]),
        h("table", { class: "dims" },
          h("thead", {}, h("tr", {}, h("th", {}, "Dimension"), h("th", {}, "Member"))),
          h("tbody", {}, dp.dims.map((d) => h("tr", {},
            h("td", {}, d.label, h("br"), h("code", {}, d.code)),
            h("td", {}, d.memberLabel, h("br"), h("code", { title: d.domainLabel ?? "" }, d.member)),
          ))),
        ),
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

let tableHost: HTMLElement | null = null;
let revealPanel = false; // narrow screens: the panel sits below the table
function refreshTable(): void {
  if (!tableHost || !state.template) return;
  const scroll = [tableHost.firstElementChild?.scrollLeft ?? 0, tableHost.firstElementChild?.scrollTop ?? 0];
  tableHost.replaceChildren(renderTable(state.template));
  const wrap = tableHost.firstElementChild as HTMLElement;
  wrap.scrollLeft = scroll[0]; wrap.scrollTop = scroll[1];
}

function render(): void {
  const t = state.template;
  tableHost = t ? h("div", { class: "table-host" }) : null;
  app.replaceChildren(
    renderShell(),
    t ? h("main", {},
      h("section", { class: "sheet" },
        h("h1", {}, h("span", { class: "tcode" }, t.code.replace("_", " ")), " ", t.name),
        t.axes.Z.length ? h("nav", { class: "tabs" }, t.axes.Z.filter((z) => !z.abstract).map((z) =>
          h("a", { href: href({ release: state.route.release, table: t.code, sheet: z.code }), class: z.code === state.route.sheet ? "active" : "" }, `${z.code} ${z.label}`))) : null,
        tableHost,
      ),
      renderPanel(t),
    ) : h("main", {}, h("p", { class: "hint" }, "Lade …")),
  );
  refreshTable();
  if (revealPanel && window.matchMedia("(max-width: 960px)").matches) app.querySelector(".panel")?.scrollIntoView({ behavior: "smooth" });
  revealPanel = false;
}

async function onRoute(): Promise<void> {
  state.route = parseRoute();
  state.hoverRule = null;
  try {
    if (!state.releases.length) {
      const r = await getJSON<{ current: string; releases: string[] }>("releases.json");
      state.releases = r.releases;
      if (!state.route.release) state.route.release = r.current;
    }
    const release = state.route.release && state.releases.includes(state.route.release) ? state.route.release : state.releases[state.releases.length - 1];
    state.index = await getJSON<ReleaseIndex>(`${release}/index.json`);
    const table = state.route.table && state.index.templates.some((x) => x.code === state.route.table) ? state.route.table : state.index.templates[0]?.code;
    if (release !== state.route.release || table !== state.route.table) {
      location.replace(href({ release, table }));
      return;
    }
    state.template = await getJSON<Template>(`${release}/templates/${table}.json`);
    document.title = `${table.replace("_", " ")} · template-book`;
    render();
  } catch (e) {
    app.replaceChildren(h("main", {}, h("p", { class: "notice" }, `Daten konnten nicht geladen werden: ${(e as Error).message}`)));
  }
}

window.addEventListener("hashchange", onRoute);
onRoute();
