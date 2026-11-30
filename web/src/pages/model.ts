import { cellHref, href, loadTemplate, tcode } from "../data";
import { h } from "../dom";
import type { Header, ReleaseIndex, Source, Template } from "../types";

const SRC_DE: Record<string, string> = { row: "aus der Zeile", col: "aus der Spalte", sheet: "aus dem Blatt", table: "aus dem Bogen", none: "direkt am Datenpunkt" };

function withAncestors(axis: Header[], hdr: Header | undefined): Header[] {
  const byId = new Map(axis.map((x) => [x.id, x]));
  const out: Header[] = [];
  let cur = hdr;
  while (cur && out.length < 50) { out.push(cur); cur = cur.parent !== null ? byId.get(cur.parent) : undefined; }
  return out;
}

/** Live example: how row and column of a real cell combine into its data point. */
function example(rel: string, t: Template, key: string, title: string, text: (Node | string)[]): HTMLElement | null {
  const cell = t.cells[key];
  if (!cell?.dp) return null;
  const [r, c] = key.split("|");
  const row = t.axes.Y.find((x) => x.code === r);
  const col = t.axes.X.find((x) => x.code === c);
  const dp = cell.dp;
  const contrib = (hdrs: Header[]) => {
    // nearest header first: for the same dimension the more specific header wins
    const metric = hdrs.find((x) => x.metric)?.metric ?? null;
    const seen = new Set<string>();
    const adds = hdrs.flatMap((x) => x.adds).filter(([d]) => !seen.has(d) && !!seen.add(d));
    return [
      metric ? h("li", { class: "tok metric" }, "Metrik: ", t.dict.metrics[metric]?.label ?? metric) : null,
      adds.map(([d, m]) => h("li", { class: "tok dims" }, `${t.dict.dims[d] ?? d} = ${t.dict.members[m] ?? m}`)),
      !metric && !adds.length ? h("li", { class: "muted" }, "nichts") : null,
    ];
  };
  const tag = (s: Source) => h("span", { class: `src-tag src-${s ?? "none"}` }, SRC_DE[s ?? "none"]);
  return h("section", { class: "example" },
    h("h3", {}, title),
    h("p", {}, ...text),
    h("div", { class: "compose-grid" },
      h("div", { class: "box src-row-box" },
        h("p", { class: "box-title" }, `Zeile r${r} (inkl. Oberposten)`), h("p", { class: "box-label" }, row?.label ?? ""),
        h("ul", {}, contrib(withAncestors(t.axes.Y, row)))),
      h("div", { class: "op" }, "+"),
      h("div", { class: "box src-col-box" },
        h("p", { class: "box-title" }, `Spalte c${c} (inkl. Oberspalten)`), h("p", { class: "box-label" }, col?.label ?? ""),
        h("ul", {}, contrib(withAncestors(t.axes.X, col)))),
      h("div", { class: "op" }, "="),
      h("div", { class: "box result" },
        h("p", { class: "box-title" }, "Datenpunkt"),
        h("p", { class: "box-label" }, `{${tcode(t.code)}, r${r}, c${c}}`),
        h("ul", {},
          h("li", {}, h("strong", {}, t.dict.metrics[dp.m ?? ""]?.label ?? dp.m), " ", h("code", {}, dp.m ?? ""), " ", tag(dp.mFrom)),
          dp.d.map(([d, m, s]) => h("li", {},
            h("a", { href: href({ release: rel, page: "dim", id: d }) }, t.dict.dims[d] ?? d), " = ", t.dict.members[m] ?? m, " ", tag(s)))),
      ),
    ),
    h("p", {}, h("a", { href: cellHref(rel, t.code, key) }, `→ Zelle im Bogen ${tcode(t.code)} öffnen`)),
  );
}

export async function modelPage(index: ReleaseIndex): Promise<HTMLElement> {
  const rel = index.release;
  const have = new Set(index.templates.map((t) => t.code));
  const load = (c: string) => (have.has(c) ? loadTemplate(rel, c).catch(() => null) : Promise.resolve(null));
  const [f0101, c0100, f2304] = await Promise.all([load("F_01.01"), load("C_01.00"), load("F_23.04")]);
  const tl = (code: string, extra = "") => have.has(code) ? h("a", { href: href({ release: rel, page: "template", id: code }) }, tcode(code) + extra) : tcode(code) + extra;
  const dl = (code: string, label: string) => h("a", { href: href({ release: rel, page: "dim", id: code }) }, label);
  document.title = "Datenmodell · template-book";

  return h("main", { class: "page model" },
    h("h1", {}, "Das Datenmodell (DPM) verstehen"),
    h("p", { class: "lead" },
      "Das Data Point Model der EBA beschreibt nicht Tabellen, sondern ", h("strong", {}, "Datenpunkte"), ". ",
      "Ein Meldebogen ist nur eine Sicht darauf – ein Formular über einem vieldimensionalen Würfel. ",
      "Jede Zelle eines Bogens ist ein Datenpunkt, und jeder Datenpunkt ist eindeutig beschrieben durch:"),
    h("p", { class: "big-formula" },
      h("span", { class: "tok metric" }, "Metrik"), " + { ",
      h("span", { class: "tok dims" }, "Dimension = Member"), ", ",
      h("span", { class: "tok dims" }, "Dimension = Member"), ", … }"),
    h("p", {}, "Zeilen- und Spaltentexte sind dabei nur Beschriftungen. Die eigentliche Bedeutung steckt in diesen Koordinaten – sie sind es, die in einer XBRL-Meldung übertragen und von Validierungsregeln geprüft werden."),

    h("h2", {}, "Die Bausteine"),
    h("div", { class: "cards" },
      h("div", { class: "card" }, h("h3", {}, "Metrik"),
        h("p", {}, h("em", {}, "Was"), " wird gemessen? Legt Datentyp (Betrag, Prozent, Text …) und Periode fest: Bestand zum Stichtag oder Bewegung im Zeitraum."),
        h("p", { class: "ex" }, "z. B. „Carrying amount“, „Amount of regulatory capital“"),
        h("a", { href: href({ release: rel, page: "metrics" }) }, `Alle ${index.metrics} Metriken →`)),
      h("div", { class: "card" }, h("h3", {}, "Dimension"),
        h("p", {}, h("em", {}, "Welche Frage"), " bestimmt den Wert näher? Jede Dimension wird pro Datenpunkt mit genau einem Member beantwortet."),
        h("p", { class: "ex" }, "z. B. ", dl("qBBF", "„Counterparty sector“"), ", ", dl("qBFB", "„Performing status“")),
        h("a", { href: href({ release: rel, page: "dims" }) }, `Alle ${index.dimensions} Dimensionen →`)),
      h("div", { class: "card" }, h("h3", {}, "Domäne"),
        h("p", {}, "Der ", h("em", {}, "Antwortkatalog"), ": die Menge aller möglichen Member. Mehrere Dimensionen können dieselbe Domäne nutzen."),
        h("p", { class: "ex" }, "z. B. „Financial Instruments“ (qFI) mit über 300 Membern")),
      h("div", { class: "card" }, h("h3", {}, "Member (Ausprägung)"),
        h("p", {}, "Eine ", h("em", {}, "Antwort"), " aus der Domäne. Viele Member haben eine Definition der EBA, die im Zellen-Panel unter „Definition“ steht."),
        h("p", { class: "ex" }, "z. B. „Non-financial corporations“, „Cash on hand“")),
      h("div", { class: "card" }, h("h3", {}, "Kontext & Datenpunkt"),
        h("p", {}, "Der Kontext ist die Kombination aller Dimension=Member-Paare. Metrik + Kontext = ", h("em", {}, "Variable"), " = Datenpunkt. Derselbe Datenpunkt kann in mehreren Bögen vorkommen.")),
      h("div", { class: "card" }, h("h3", {}, "Subkategorie"),
        h("p", {}, "Eine Teilmenge oder Hierarchie von Membern einer Domäne – etwa die erlaubten Werte einer offenen Achse oder die Summenhierarchien für Validierungen.")),
    ),
    h("p", {}, h("strong", {}, "Codes lesen: "), h("code", {}, "eba_qAI:qx2017"), " heißt „Domäne ", h("code", {}, "qAI"), ", Member ", h("code", {}, "qx2017"), "“. ",
      "Dimensionen und Metriken haben kurze Codes wie ", h("code", {}, "qAFF"), " oder ", h("code", {}, "qCCB"), ". Die ",
      h("code", {}, "q"), "-Codes gibt es seit Release 4.0. Bis 3.5 hießen dieselben Konzepte anders (z. B. Metrik ", h("code", {}, "mi53"),
      " statt ", h("code", {}, "qCCB"), "). Über Releases hinweg stabil ist die ", h("em", {}, "Variable"), " (Datenpunkt-ID) – wähle oben ein anderes Release, um es zu vergleichen."),

    h("h2", {}, "Wie eine Zelle ihre Bedeutung bekommt"),
    h("p", {}, "Jede Zeile, jede Spalte und ggf. jedes Blatt eines Bogens trägt einen Teil der Koordinate. Die Zelle ist die Vereinigung davon. ",
      "Wo die Metrik sitzt, hängt vom Bogen ab – das zeigen die folgenden Beispiele, live aus den Daten."),

    f0101 ? example(rel, f0101, "0020|0010|", "FINREP: Metrik aus der Spalte", [
      tl("F_01.01"), " ist die Bilanz (Aktiva). Die Spalte „Carrying amount“ liefert die Metrik, die Zeile sagt, ", h("em", {}, "welcher"), " Bilanzposten gemeint ist."]) : null,
    c0100 ? example(rel, c0100, "0020|0010|", "COREP: Metrik aus der Zeile", [
      tl("C_01.00"), " (Own funds) hat nur eine Spalte „Amount“, die nichts beiträgt. Hier liefert die ", h("em", {}, "Zeile"), " Metrik und Dimensionen."]) : null,
    f2304 ? example(rel, f2304, "0200|0090|", "FINREP: viele Dimensionen hinter knappen Beschriftungen", [
      "In ", tl("F_23.04"), " stehen nur zwei „of which“-Beschriftungen an der Zelle – tatsächlich hat der Datenpunkt elf Dimensionen. ",
      "Viele davon stammen aus übergeordneten Zeilen und Spalten: Eine Überschrift erbt alles, was ihre Oberposten festlegen; ",
      "legen zwei Ebenen dieselbe Dimension fest, gilt die nähere."]) : null,
    h("p", { class: "hint" }, "Im Bogen selbst kannst du jede Zeilen- und Spaltenbeschriftung anklicken – dann zeigt das Panel, was sie festlegt. Beim Klick auf eine Zelle steht bei jeder Koordinate, woher sie kommt."),

    h("h2", {}, "Besondere Bogenformen"),
    h("dl", { class: "glossary" },
      h("dt", {}, "Teilbögen"), h("dd", {}, "Ein Oberbogen wie ", tl("C_07.00"), " oder ", tl("F_18.00"), " hat selbst keine Zellen, sondern besteht aus Teilbögen (",
        tl("C_07.00.a"), ", ", tl("C_07.00.b"), ", …)."),
      h("dt", {}, "Blätter (Z-Achse)"), h("dd", {}, "Ein Bogen kann mehrfach ausgefüllt werden, z. B. je Land oder Währung. Bei geschlossenen Blättern sind die Werte vorgegeben (Reiter über der Tabelle)."),
      h("dt", {}, "Offene Blätter"), h("dd", {}, tl("C_07.00.a"), " wird je „Exposure class“ ausgefüllt. Der Wert ist eine ", h("em", {}, "Schlüssel-Dimension"),
        ": Er wird vom Melder angegeben und ist Teil jeder Zelle. Die erlaubten Werte stehen in einer Subkategorie."),
      h("dt", {}, "Offene Zeilen"), h("dd", {}, tl("C_27.00"), " (Gegenparteien) hat keine vorgegebenen Zeilen. Jede gemeldete Zeile wird durch ", h("em", {}, "Schlüsselspalten"),
        " wie den Code der Gegenpartei identifiziert; die übrigen Spalten beschreiben sie."),
      h("dt", {}, "Data-Point-Bögen (.dp)"), h("dd", {}, "Varianten wie ", tl("F_01.01.dp"), " enthalten dieselben Datenpunkte für das Modul FINREP9DP."),
    ),

    h("h2", {}, "Validierungsregeln"),
    h("p", {}, "Regeln sind in DPM-XL formuliert und beziehen sich auf Zellen, im Kern aber auf Datenpunkte – deshalb funktionieren sie auch bogenübergreifend (z. B. ",
      tl("F_01.01"), " gegen ", tl("F_32.01"), "). Die Datenbank enthält jede Regel zusätzlich als Baum; daraus erzeugt dieses Tool den Klartext. ",
      "Eine Regel gilt nur, wenn ihr Modul im Release aktiv ist, und oft nur unter einer Vorbedingung („nur prüfen, wenn F 01.01 gemeldet wird“). ",
      "Filter wie „soweit Exposure class einer der Werte … ist“ wählen Datenpunkte über ihre Dimensionen aus."),

    h("h2", {}, "Für Technikinteressierte: Begriffe und Tabellen"),
    h("div", { class: "table-scroll" }, h("table", { class: "list" },
      h("thead", {}, h("tr", {}, h("th", {}, "Begriff"), h("th", {}, "Tabellen der DPM-2.0-Datenbank"))),
      h("tbody", {}, ([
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
      ] as const).map(([a, b]) => h("tr", {}, h("td", {}, a), h("td", {}, h("code", {}, b))))),
    )),
    h("p", { class: "hint" }, "Gültigkeit: Fast alles ist versioniert über StartReleaseID / EndReleaseID. Alle Releases seit 3.4 stecken in einer Datenbank."),
  );
}
