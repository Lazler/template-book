import { cellHref, href, loadTemplate, tcode } from "../data";
import { h } from "../dom";
import { lang, num } from "../i18n";
import type { Header, ReleaseIndex, Source, Template } from "../types";

type N = Node | string | null;

function withAncestors(axis: Header[], hdr: Header | undefined): Header[] {
  const byId = new Map(axis.map((x) => [x.id, x]));
  const out: Header[] = [];
  let cur = hdr;
  while (cur && out.length < 50) { out.push(cur); cur = cur.parent !== null ? byId.get(cur.parent) : undefined; }
  return out;
}

const W = {
  de: { metric: "Metrik", nothing: "nichts", row: "Zeile r{c} (inkl. Oberposten)", col: "Spalte c{c} (inkl. Oberspalten)", dp: "Datenpunkt",
    open: "→ Zelle im Bogen {t} öffnen", src: { row: "aus der Zeile", col: "aus der Spalte", sheet: "aus dem Blatt", table: "aus dem Bogen", none: "direkt am Datenpunkt" } },
  en: { metric: "Metric", nothing: "nothing", row: "Row r{c} (incl. parent rows)", col: "Column c{c} (incl. parent columns)", dp: "Data point",
    open: "→ Open the cell in template {t}", src: { row: "from the row", col: "from the column", sheet: "from the sheet", table: "from the template", none: "on the data point" } },
};

/** Live example: how row and column of a real cell combine into its data point. */
function example(rel: string, tpl: Template, key: string, title: string, text: N[]): HTMLElement | null {
  const w = W[lang()];
  const cell = tpl.cells[key];
  if (!cell?.dp) return null;
  const [r, c] = key.split("|");
  const row = tpl.axes.Y.find((x) => x.code === r);
  const col = tpl.axes.X.find((x) => x.code === c);
  const dp = cell.dp;
  const contrib = (hdrs: Header[]) => {
    // nearest header first: for the same dimension the more specific header wins
    const metric = hdrs.find((x) => x.metric)?.metric ?? null;
    const seen = new Set<string>();
    const adds = hdrs.flatMap((x) => x.adds).filter(([d]) => !seen.has(d) && !!seen.add(d));
    return [
      metric ? h("li", {}, h("strong", {}, `${w.metric}: `), tpl.dict.metrics[metric]?.label ?? metric) : null,
      adds.map(([d, m]) => h("li", {}, `${tpl.dict.dims[d] ?? d} = ${tpl.dict.members[m] ?? m}`)),
      !metric && !adds.length ? h("li", { class: "muted" }, w.nothing) : null,
    ];
  };
  const tag = (s: Source) => {
    const k = s ?? "none";
    return h("span", { class: `pill ${k === "row" || k === "col" || k === "sheet" ? k : "neutral"}` }, w.src[k]);
  };
  return h("section", { class: "example card" },
    h("h3", {}, title),
    h("p", {}, ...text),
    h("div", { class: "compose-grid" },
      h("div", { class: "box row" },
        h("p", { class: "box-title" }, w.row.replace("{c}", r)), h("p", { class: "box-label" }, row?.label ?? ""),
        h("ul", {}, contrib(withAncestors(tpl.axes.Y, row)))),
      h("div", { class: "op" }, "+"),
      h("div", { class: "box col" },
        h("p", { class: "box-title" }, w.col.replace("{c}", c)), h("p", { class: "box-label" }, col?.label ?? ""),
        h("ul", {}, contrib(withAncestors(tpl.axes.X, col)))),
      h("div", { class: "op" }, "="),
      h("div", { class: "box result" },
        h("p", { class: "box-title" }, w.dp),
        h("p", { class: "box-label" }, `{${tcode(tpl.code)}, r${r}, c${c}}`),
        h("ul", {},
          h("li", {}, h("strong", {}, tpl.dict.metrics[dp.m ?? ""]?.label ?? dp.m), " ", h("code", {}, dp.m ?? ""), " ", tag(dp.mFrom)),
          dp.d.map(([d, m, s]) => h("li", {},
            h("a", { class: "quiet", href: href({ release: rel, page: "dim", id: d }) }, tpl.dict.dims[d] ?? d), " = ", tpl.dict.members[m] ?? m, " ", tag(s)))),
      ),
    ),
    h("p", {}, h("a", { href: cellHref(rel, tpl.code, key) }, w.open.replace("{t}", tcode(tpl.code)))),
  );
}

export async function modelPage(index: ReleaseIndex): Promise<HTMLElement> {
  const rel = index.release;
  const have = new Set(index.templates.map((x) => x.code));
  const load = (c: string) => (have.has(c) ? loadTemplate(rel, c).catch(() => null) : Promise.resolve(null));
  const [f0101, c0100, f2304] = await Promise.all([load("F_01.01"), load("C_01.00"), load("F_23.04")]);
  const tl = (code: string) => (have.has(code) ? h("a", { href: href({ release: rel, page: "template", id: code }) }, tcode(code)) : tcode(code));
  const dimLink = (code: string, label: string) => h("a", { href: href({ release: rel, page: "dim", id: code }) }, label);
  const code = (s: string) => h("code", {}, s);
  const em = (s: string) => h("em", {}, s);
  const de = lang() === "de";
  document.title = `${de ? "Datenmodell" : "Data model"} · Template Book`;

  const tables: [string, string][] = de ? [
    ["Rahmenwerk, Modul", "Framework, Module, ModuleVersion, ModuleVersionComposition"],
    ["Bogen", "Table, TableVersion (AbstractTableID = Oberbogen)"],
    ["Zeile / Spalte / Blatt", "Header (Direction Y/X/Z, IsKey), HeaderVersion (PropertyID, ContextID, SubCategoryVID), TableVersionHeader"],
    ["Zelle", "Cell (RowID/ColumnID/SheetID), TableVersionCell (VariableVID, IsVoid, Sign)"],
    ["Datenpunkt", "Variable, VariableVersion (PropertyID = Metrik, ContextID)"],
    ["Kontext", "Context, ContextComposition (PropertyID = Dimension, ItemID = Member)"],
    ["Metrik, Dimension", "Property (IsMetric, DataTypeID, PeriodType), Item (Name, Description)"],
    ["Domäne, Member", "Category, ItemCategory (Code, Signature), Item"],
    ["Subkategorie", "SubCategory, SubCategoryVersion, SubCategoryItem"],
    ["Regel", "Operation, OperationVersion (Expression), OperationNode (Baum), OperandReference(+Location), OperationScope"],
  ] : [
    ["Framework, module", "Framework, Module, ModuleVersion, ModuleVersionComposition"],
    ["Template", "Table, TableVersion (AbstractTableID = parent template)"],
    ["Row / column / sheet", "Header (Direction Y/X/Z, IsKey), HeaderVersion (PropertyID, ContextID, SubCategoryVID), TableVersionHeader"],
    ["Cell", "Cell (RowID/ColumnID/SheetID), TableVersionCell (VariableVID, IsVoid, Sign)"],
    ["Data point", "Variable, VariableVersion (PropertyID = metric, ContextID)"],
    ["Context", "Context, ContextComposition (PropertyID = dimension, ItemID = member)"],
    ["Metric, dimension", "Property (IsMetric, DataTypeID, PeriodType), Item (Name, Description)"],
    ["Domain, member", "Category, ItemCategory (Code, Signature), Item"],
    ["Subcategory", "SubCategory, SubCategoryVersion, SubCategoryItem"],
    ["Rule", "Operation, OperationVersion (Expression), OperationNode (tree), OperandReference(+Location), OperationScope"],
  ];

  const card = (title: string, body: N[], ex?: N[], link?: Node) =>
    h("div", { class: "card" }, h("h3", {}, title), h("p", {}, ...body), ex ? h("p", { class: "ex" }, ...ex) : null, link ?? null);

  return h("main", { class: "page model" },
    h("h1", {}, de ? "Das Datenmodell (DPM) verstehen" : "Understanding the data model (DPM)"),
    h("p", { class: "lead" }, ...(de
      ? ["Das Data Point Model der EBA beschreibt nicht Tabellen, sondern ", h("strong", {}, "Datenpunkte"), ". Ein Meldebogen ist nur eine Sicht darauf – ein Formular über einem vieldimensionalen Würfel. Jede Zelle eines Bogens ist ein Datenpunkt, und jeder Datenpunkt ist eindeutig beschrieben durch:"]
      : ["The EBA’s Data Point Model does not describe tables but ", h("strong", {}, "data points"), ". A reporting template is only a view on them – a form on top of a multi-dimensional cube. Every cell of a template is a data point, and every data point is uniquely described by:"])),
    h("p", { class: "big-formula" },
      h("span", { class: "pill neutral" }, de ? "Metrik" : "Metric"), "+ {",
      h("span", { class: "pill neutral" }, "Dimension = Member"), ",", h("span", { class: "pill neutral" }, "Dimension = Member"), ", … }"),
    h("p", {}, de
      ? "Zeilen- und Spaltentexte sind dabei nur Beschriftungen. Die eigentliche Bedeutung steckt in diesen Koordinaten – sie sind es, die in einer XBRL-Meldung übertragen und von Validierungsregeln geprüft werden."
      : "Row and column texts are just labels. The actual meaning lies in these coordinates – they are what an XBRL report transmits and what validation rules check."),

    h("h2", {}, de ? "Die Bausteine" : "The building blocks"),
    h("div", { class: "cards" },
      card(de ? "Metrik" : "Metric",
        de ? [em("Was"), " wird gemessen? Legt Datentyp (Betrag, Prozent, Text …) und Periode fest: Bestand zum Stichtag oder Bewegung im Zeitraum."]
          : [em("What"), " is measured? Fixes the data type (amount, percentage, text …) and the period: stock at the reference date or flow over a period."],
        [de ? "z. B. „Carrying amount“, „Amount of regulatory capital“" : "e.g. “Carrying amount”, “Amount of regulatory capital”"],
        h("a", { href: href({ release: rel, page: "metrics" }) }, de ? `Alle ${num(index.metrics)} Metriken →` : `All ${num(index.metrics)} metrics →`)),
      card("Dimension",
        de ? [em("Welche Frage"), " bestimmt den Wert näher? Jede Dimension wird pro Datenpunkt mit genau einem Member beantwortet."]
          : [em("Which question"), " qualifies the value? Each dimension is answered with exactly one member per data point."],
        [de ? "z. B. " : "e.g. ", dimLink("qBBF", "“Counterparty sector”"), ", ", dimLink("qBFB", "“Performing status”")],
        h("a", { href: href({ release: rel, page: "dims" }) }, de ? `Alle ${num(index.dimensions)} Dimensionen →` : `All ${num(index.dimensions)} dimensions →`)),
      card(de ? "Domäne" : "Domain",
        de ? ["Der ", em("Antwortkatalog"), ": die Menge aller möglichen Member. Mehrere Dimensionen können dieselbe Domäne nutzen."]
          : ["The ", em("catalogue of answers"), ": the set of all possible members. Several dimensions can share one domain."],
        [de ? "z. B. „Financial Instruments“ (qFI) mit über 300 Membern" : "e.g. “Financial Instruments” (qFI) with more than 300 members"]),
      card(de ? "Member (Ausprägung)" : "Member",
        de ? ["Eine ", em("Antwort"), " aus der Domäne. Viele Member haben eine Definition der EBA, die im Zellen-Panel unter „Definition“ steht."]
          : ["An ", em("answer"), " from the domain. Many members have an EBA definition, shown under “Definition” in the cell panel."],
        [de ? "z. B. „Non-financial corporations“, „Cash on hand“" : "e.g. “Non-financial corporations”, “Cash on hand”"]),
      card(de ? "Kontext & Datenpunkt" : "Context & data point",
        de ? ["Der Kontext ist die Kombination aller Dimension=Member-Paare. Metrik + Kontext = ", em("Variable"), " = Datenpunkt. Derselbe Datenpunkt kann in mehreren Bögen vorkommen."]
          : ["The context is the combination of all dimension=member pairs. Metric + context = ", em("variable"), " = data point. The same data point can appear in several templates."]),
      card(de ? "Subkategorie" : "Subcategory",
        [de ? "Eine Teilmenge oder Hierarchie von Membern einer Domäne – etwa die erlaubten Werte einer offenen Achse oder die Summenhierarchien für Validierungen."
          : "A subset or hierarchy of a domain’s members – e.g. the allowed values of an open axis or the sum hierarchies used by validations."]),
    ),
    h("p", {}, ...(de
      ? [h("strong", {}, "Codes lesen: "), code("eba_qAI:qx2017"), " heißt „Domäne ", code("qAI"), ", Member ", code("qx2017"), "“. Dimensionen und Metriken haben kurze Codes wie ", code("qAFF"), " oder ", code("qCCB"),
        ". Die ", code("q"), "-Codes gibt es seit Release 4.0. Bis 3.5 hießen dieselben Konzepte anders (z. B. Metrik ", code("mi53"), " statt ", code("qCCB"),
        "). Über Releases hinweg stabil ist die ", em("Variable"), " (Datenpunkt-ID) – wähle oben ein anderes Release, um es zu vergleichen."]
      : [h("strong", {}, "Reading codes: "), code("eba_qAI:qx2017"), " means “domain ", code("qAI"), ", member ", code("qx2017"), "”. Dimensions and metrics have short codes such as ", code("qAFF"), " or ", code("qCCB"),
        ". The ", code("q"), " codes exist since release 4.0; up to 3.5 the same concepts had other codes (e.g. metric ", code("mi53"), " instead of ", code("qCCB"),
        "). What stays stable across releases is the ", em("variable"), " (data point ID) – pick another release at the top to compare."])),

    h("h2", {}, de ? "Wie eine Zelle ihre Bedeutung bekommt" : "How a cell gets its meaning"),
    h("p", {}, de
      ? "Jede Zeile, jede Spalte und ggf. jedes Blatt eines Bogens trägt einen Teil der Koordinate. Die Zelle ist die Vereinigung davon. Wo die Metrik sitzt, hängt vom Bogen ab – das zeigen die folgenden Beispiele, live aus den Daten."
      : "Every row, every column and possibly every sheet of a template carries part of the coordinate. The cell is the union of these parts. Where the metric sits depends on the template – the following examples, generated live from the data, show this."),
    h("p", { class: "src-legend" }, h("span", { class: "pill row" }, de ? "Zeile" : "Row"), h("span", { class: "pill col" }, de ? "Spalte" : "Column"),
      h("span", { class: "pill sheet" }, de ? "Blatt" : "Sheet"), h("span", { class: "hint" }, de ? "Farben zeigen immer, woher eine Koordinate kommt – im Bogen wie im Panel." : "Colors always show where a coordinate comes from – in the template and in the panel.")),

    f0101 ? example(rel, f0101, "0020|0010|", de ? "FINREP: Metrik aus der Spalte" : "FINREP: metric from the column", de
      ? [tl("F_01.01"), " ist die Bilanz (Aktiva). Die Spalte „Carrying amount“ liefert die Metrik, die Zeile sagt, ", em("welcher"), " Bilanzposten gemeint ist."]
      : [tl("F_01.01"), " is the balance sheet (assets). The column “Carrying amount” supplies the metric, the row says ", em("which"), " balance sheet item is meant."]) : null,
    c0100 ? example(rel, c0100, "0020|0010|", de ? "COREP: Metrik aus der Zeile" : "COREP: metric from the row", de
      ? [tl("C_01.00"), " (Own funds) hat nur eine Spalte „Amount“, die nichts beiträgt. Hier liefert die ", em("Zeile"), " Metrik und Dimensionen."]
      : [tl("C_01.00"), " (own funds) has a single column “Amount” that adds nothing. Here the ", em("row"), " supplies metric and dimensions."]) : null,
    f2304 ? example(rel, f2304, "0200|0090|", de ? "FINREP: viele Dimensionen hinter knappen Beschriftungen" : "FINREP: many dimensions behind short labels", de
      ? ["In ", tl("F_23.04"), " stehen nur zwei „of which“-Beschriftungen an der Zelle – tatsächlich hat der Datenpunkt elf Dimensionen. Viele davon stammen aus übergeordneten Zeilen und Spalten: Eine Überschrift erbt alles, was ihre Oberposten festlegen; legen zwei Ebenen dieselbe Dimension fest, gilt die nähere."]
      : ["In ", tl("F_23.04"), " the cell only carries two “of which” labels – the data point actually has eleven dimensions. Many come from parent rows and columns: a header inherits everything its parents define; if two levels set the same dimension, the closer one wins."]) : null,
    h("p", { class: "hint" }, de
      ? "Im Bogen selbst kannst du jede Zeilen- und Spaltenbeschriftung anklicken – dann zeigt das Panel, was sie festlegt. Beim Klick auf eine Zelle steht bei jeder Koordinate, woher sie kommt."
      : "In a template you can click any row or column label to see what it defines. When you click a cell, every coordinate shows where it comes from."),

    h("h2", {}, de ? "Besondere Bogenformen" : "Special template layouts"),
    h("dl", { class: "glossary" }, ...(de ? [
      h("dt", {}, "Teilbögen"), h("dd", {}, "Ein Oberbogen wie ", tl("C_07.00"), " oder ", tl("F_18.00"), " hat selbst keine Zellen, sondern besteht aus Teilbögen (", tl("C_07.00.a"), ", ", tl("C_07.00.b"), ", …)."),
      h("dt", {}, "Blätter (Z-Achse)"), h("dd", {}, "Ein Bogen kann mehrfach ausgefüllt werden, z. B. je Land oder Währung. Bei geschlossenen Blättern sind die Werte vorgegeben (Reiter über der Tabelle)."),
      h("dt", {}, "Offene Blätter"), h("dd", {}, tl("C_07.00.a"), " wird je „Exposure class“ ausgefüllt. Der Wert ist eine ", em("Schlüssel-Dimension"), ": Er wird vom Melder angegeben und ist Teil jeder Zelle. Die erlaubten Werte stehen in einer Subkategorie."),
      h("dt", {}, "Offene Zeilen"), h("dd", {}, tl("C_27.00"), " (Gegenparteien) hat keine vorgegebenen Zeilen. Jede gemeldete Zeile wird durch ", em("Schlüsselspalten"), " wie den Code der Gegenpartei identifiziert; die übrigen Spalten beschreiben sie."),
      h("dt", {}, "Data-Point-Bögen (.dp)"), h("dd", {}, "Varianten wie ", tl("F_01.01.dp"), " enthalten dieselben Datenpunkte für das Modul FINREP9DP."),
    ] : [
      h("dt", {}, "Sub-templates"), h("dd", {}, "A parent template such as ", tl("C_07.00"), " or ", tl("F_18.00"), " has no cells of its own but consists of sub-templates (", tl("C_07.00.a"), ", ", tl("C_07.00.b"), ", …)."),
      h("dt", {}, "Sheets (z axis)"), h("dd", {}, "A template can be filled in several times, e.g. per country or currency. With closed sheets the values are predefined (tabs above the table)."),
      h("dt", {}, "Open sheets"), h("dd", {}, tl("C_07.00.a"), " is filled in per “Exposure class”. The value is a ", em("key dimension"), ": supplied by the reporting entity and part of every cell. The allowed values are a subcategory."),
      h("dt", {}, "Open rows"), h("dd", {}, tl("C_27.00"), " (counterparties) has no predefined rows. Each reported row is identified by ", em("key columns"), " such as the counterparty code; the other columns describe it."),
      h("dt", {}, "Data point templates (.dp)"), h("dd", {}, "Variants such as ", tl("F_01.01.dp"), " contain the same data points for the module FINREP9DP."),
    ])),

    h("h2", {}, de ? "Validierungsregeln" : "Validation rules"),
    h("p", {}, ...(de
      ? ["Regeln sind in DPM-XL formuliert und beziehen sich auf Zellen, im Kern aber auf Datenpunkte – deshalb funktionieren sie auch bogenübergreifend (z. B. ", tl("F_01.01"), " gegen ", tl("F_32.01"),
        "). Die Datenbank enthält jede Regel zusätzlich als Baum; daraus erzeugt dieses Tool den Klartext. Eine Regel gilt nur, wenn ihr Modul im Release aktiv ist, und oft nur unter einer Vorbedingung („nur prüfen, wenn F 01.01 gemeldet wird“). Filter wie „soweit Exposure class einer der Werte … ist“ wählen Datenpunkte über ihre Dimensionen aus."]
      : ["Rules are written in DPM-XL and refer to cells, but at their core to data points – which is why they also work across templates (e.g. ", tl("F_01.01"), " against ", tl("F_32.01"),
        "). The database also stores every rule as a tree; this tool generates the plain-language text from it. A rule only applies if its module is active in the release, and often only under a precondition (“only checked if F 01.01 is reported”). Filters such as “where Exposure class is one of …” select data points via their dimensions."])),

    h("h2", {}, de ? "Für Technikinteressierte: Begriffe und Tabellen" : "For the technically minded: terms and tables"),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, de ? "Begriff" : "Term"), h("th", {}, de ? "Tabellen der DPM-2.0-Datenbank" : "Tables of the DPM 2.0 database"))),
      h("tbody", {}, tables.map(([a, b]) => h("tr", {}, h("td", {}, a), h("td", {}, h("code", {}, b))))))),
    h("p", { class: "hint" }, de
      ? "Gültigkeit: Fast alles ist versioniert über StartReleaseID / EndReleaseID. Alle Releases seit 3.4 stecken in einer Datenbank."
      : "Validity: almost everything is versioned via StartReleaseID / EndReleaseID. All releases since 3.4 are in one database."),
  );
}
