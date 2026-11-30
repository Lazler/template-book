// UI language: German and English. EBA content (labels, definitions) is only available in English
// and is shown as-is in both languages, like in the original templates.

export type Lang = "de" | "en";
export const LANGS: Lang[] = ["de", "en"];

function read(): string | null { try { return localStorage.getItem("tb-lang"); } catch { return null; } }
function write(v: string): void { try { localStorage.setItem("tb-lang", v); } catch { /* ignore */ } }

/** Preferred language when the URL does not say: stored choice, else the browser language. */
export function preferredLang(): Lang {
  const s = read();
  if (s === "de" || s === "en") return s;
  return (navigator.language || "en").toLowerCase().startsWith("de") ? "de" : "en";
}

let current: Lang = preferredLang();
export const lang = (): Lang => current;
export function setLang(l: Lang, remember = true): void {
  current = l;
  document.documentElement.lang = l;
  if (remember) write(l);
}

const de = {
  // shell
  "nav.templates": "Bögen", "nav.model": "Datenmodell", "nav.dims": "Dimensionen", "nav.metrics": "Metriken",
  "nav.main": "Hauptnavigation", "release": "Release", "release.switch": "Release wechseln (, und .)",
  "release.from": "ab {d}", "status.released": "final", "status.validation": "in Abnahme",
  "status.validation.tip": "Die EBA hat dieses Release noch nicht final veröffentlicht (Status „validation“). Inhalte können sich bis zur finalen Fassung ändern.",
  "search": "Suchen …", "search.open": "Suche öffnen", "settings": "Einstellungen", "settings.design": "Design", "settings.language": "Sprache",
  "settings.help": "Hilfe", "shortcuts": "Tastaturkürzel", "theme.system": "System", "theme.light": "Hell", "theme.dark": "Dunkel",
  "theme.toast": "Design: {t}", "lang.toast": "Sprache: Deutsch", "loading": "Lade …", "loading.t": "Lade {t} …",
  "error.load": "Daten konnten nicht geladen werden: {e}", "to.overview": "Zur Übersicht",
  "missing.template": "Den Bogen {t} gibt es in Release {r} nicht.", "missing.dim": "Die Dimension {t} wird in Release {r} nicht verwendet.",
  "missing.metric": "Die Metrik {t} wird in Release {r} nicht verwendet.",
  "copied": "{w} kopiert", "copy.fail": "Kopieren nicht möglich", "link": "Link", "coord": "Zellkoordinate",
  // commands
  "cmd.home": "Zur Übersicht der Bögen", "cmd.model": "Datenmodell erklärt", "cmd.dims": "Alle Dimensionen", "cmd.metrics": "Alle Metriken",
  "cmd.theme": "Design: {t}", "cmd.lang": "Sprache: {l}", "cmd.help": "Tastaturkürzel anzeigen", "cmd.release": "Wechseln zu {r}",
  // palette
  "pal.placeholder": "Bogen, Zeile, Dimension, Member, Regel oder „F 01.01 r0020 c0010“ …", "pal.label": "Suche und Befehle",
  "pal.select": "wählen", "pal.open": "öffnen", "pal.hits": "{n} Treffer", "pal.loading": "Suchindex wird geladen …",
  "pal.noindex": "Suchindex nicht verfügbar – nur Bögen und Befehle", "pal.cell": "Zelle öffnen: {c}", "pal.in": "in {t}",
  "g.cell": "Zelle", "g.templates": "Bögen", "g.headers": "Zeilen & Spalten", "g.dims": "Dimensionen", "g.members": "Member",
  "g.metrics": "Metriken", "g.rules": "Regeln", "g.commands": "Befehle",
  // help
  "h.everywhere": "Überall", "h.template": "Im Bogen", "h.rules": "Regeln", "h.search": "Suche und Befehle", "h.search2": "Suche (alternativ)",
  "h.help": "Diese Hilfe", "h.nav": "Bögen · Datenmodell · Dimensionen · Metriken", "h.theme": "Design wechseln (System/Hell/Dunkel)",
  "h.lang": "Sprache wechseln (Deutsch/Englisch)", "h.release": "Vorheriges / nächstes Release", "h.esc": "Schließen / Auswahl aufheben",
  "h.grid": "In die Tabelle springen", "h.move": "Zelle wechseln", "h.page": "10 Zeilen", "h.homeend": "Zeilenanfang / -ende",
  "h.sheet": "Vorheriges / nächstes Blatt", "h.panel": "Panel ein-/ausblenden", "h.tabs": "Reiter Datenpunkt / Regeln",
  "h.copycell": "Koordinate kopieren", "h.copylink": "Link kopieren", "h.next": "Nächste / vorige Regel", "h.toggle": "Regel auf-/zuklappen",
  "h.pin": "Regel im Bogen markieren", "close": "Schließen", "k.ctrl": "Strg", "k.pgup": "Bild↑", "k.pgdn": "Bild↓", "k.home": "Pos1", "k.end": "Ende",
  // home
  "home.title": "EBA-Meldebögen {f}", "home.lead": "Release {r}: {t} Bögen, {d} Dimensionen, {m} Metriken. ", "home.new": "Neu im Datenmodell? ",
  "home.newlink": "So ist das DPM aufgebaut", "home.filter": "Bögen filtern, z. B. „F 18“ oder „own funds“", "home.filter.label": "Bögen filtern",
  "home.allfw": "Alle Rahmenwerke", "home.allmod": "Alle Module", "home.reset": "Filter zurücksetzen", "home.global": "Globale Suche: ",
  "home.count": "{n} Bögen", "home.none": "Keine Treffer.", "home.sub": "{n} Teilbögen", "home.cellsrules": "{c} Zellen · {r} Regeln",
  "open.rows": "offene Zeilen", "open.cols": "offene Spalten", "open.sheets": "offene Blätter", "framework": "Rahmenwerk", "module": "Modul",
  "and": " und ",
  // template
  "t.path": "Pfad", "t.templates": "Bögen", "t.abstract": "Dieser Bogen ist ein Oberbogen: Er besteht aus Teilbögen, die jeweils eigene Zellen haben.",
  "t.openrows1": "Offene Zeilen: Die Anzahl der Zeilen ist nicht vorgegeben. Jede gemeldete Zeile wird durch ", "t.openrows2": " identifiziert.",
  "t.opensheets1": "Offene Blätter: Der Bogen wird je ", "t.opensheets2": " einmal ausgefüllt; der Wert ist Teil jeder Zelle.",
  "t.pinned": "{c} markiert: {n} {cells} in diesem Bogen", "t.cell1": "Zelle", "t.celln": "Zellen", "t.unpin": "Aufheben",
  "t.legend": "Legende", "t.l.count": "Anzahl Regeln", "t.l.sel": "Auswahl", "t.l.hl": "Zellen der markierten Regel", "t.l.void": "gesperrt",
  "t.l.key": "Schlüssel", "t.l.hint": "Unterstrichene Beschriftungen sind anklickbar", "t.panel.show": "Panel einblenden", "t.panel.hide": "Panel ausblenden",
  "t.sheets": "Blätter", "t.everyrow": "jede gemeldete Zeile", "t.row": "Zeile", "t.col": "Spalte", "t.sheet": "Blatt", "t.key": "Schlüssel",
  "t.keytip": "Wert wird vom Melder angegeben", "t.na": "Keine Meldezelle", "t.hdr.col": "Was legt diese Spalte fest?", "t.hdr.group": "Was legt diese Spaltengruppe fest?",
  "t.hdr.row": "Was legt diese Zeile fest?", "t.openrow": "Offene Zeile", "t.rules.n": "{n} Regeln", "t.rule.1": "1 Regel", "t.void": "gesperrt",
  "t.details": "Details", "t.close": "Schließen (Esc)", "t.deselect": "Auswahl aufheben", "t.collapse": "Panel ausblenden (p)", "t.copycoord": "Koordinate kopieren (c)",
  "t.tab.dp": "Datenpunkt", "t.tab.rules": "Regeln", "t.tab.fixes": "Festlegungen", "t.tab.info": "Überblick", "t.tab.allrules": "Alle Regeln",
  "t.about": "Über diesen Bogen", "t.unknownhdr": "Unbekannte Überschrift.", "t.nodp": "Dieser Zelle ist kein Datenpunkt zugeordnet.",
  "t.dp": "Datenpunkt", "t.metric": "Metrik", "t.dims.1": "1 Dimension", "t.dims.n": "{n} Dimensionen", "t.definition": "Definition",
  "t.perSheet": "je Blatt vom Melder angegeben", "t.perRow": "je Zeile vom Melder angegeben", "t.allowed": "{n} erlaubte Werte",
  "t.openSheet": "offenes Blatt", "t.keyCol": "Schlüsselspalte", "t.props": "Eigenschaften", "t.datatype": "Datentyp", "t.period": "Periode",
  "t.sign": "Vorzeichen", "t.dpid": "Datenpunkt-ID", "t.rules": "Regeln", "t.rulesActive": "{a} aktiv", "t.rulesTotal": ", {n} gesamt", "t.none": "keine",
  "t.src.row": "Zeile r{c}", "t.src.openrow": "offene Zeile", "t.src.col": "Spalte c{c}", "t.src.sheet": "Blatt s{c}", "t.src.sheet0": "Blatt",
  "t.src.table": "ganzer Bogen", "t.src.none": "implizit", "t.src.none.tip": "Die Koordinate steht an keiner Überschrift, sondern ist direkt am Datenpunkt hinterlegt.",
  "t.keyhead": "Schlüssel (offene Achse)", "t.keytext1": "Diese {w} ist kein fester Wert, sondern wird vom Melder ausgefüllt. Sie identifiziert, ",
  "t.keytext.s": "für welchen Wert ein Blatt gilt.", "t.keytext.r": "welche Zeile gemeint ist.", "t.property": "Eigenschaft", "t.domain": "Domäne",
  "t.allowedlist": "Erlaubte Werte ({n}):", "t.fixes": "Was diese {w} festlegt", "t.nothing.group": "Nichts – das ist nur eine Gruppenüberschrift.",
  "t.nothing": "Keine eigenen Dimensionen; die Bedeutung kommt aus übergeordneten Überschriften oder den Spalten.",
  "t.inherited": "Von übergeordneten Überschriften", "t.inherited.hint": "Gilt mit, außer die nähere Überschrift legt dieselbe Dimension anders fest.",
  "t.fw": "Rahmenwerk", "t.modules": "Module", "t.cells": "Zellen", "t.rulesInfo": "{a} aktiv, {n} gesamt →", "t.from": "ab {d}",
  "t.howto": "So liest du diesen Bogen", "t.how1a": "Zelle anklicken oder mit ", "t.how1b": " in die Tabelle springen und mit den Pfeiltasten wandern.",
  "t.how2": "Unterstrichene Zeilen- und Spaltenbeschriftungen zeigen, welche Dimensionen sie festlegen.",
  "t.how3": "Eine Regel „Im Bogen markieren“, um alle ihre Zellen zu sehen.", "t.how4a": "Alle Tastaturkürzel: ", "t.how4b": ". Mehr zum Aufbau: ",
  "t.wholeTemplate": "Gilt für den ganzen Bogen", "t.dimension": "Dimension", "t.member": "Member",
  "period.Stock": "Bestand (Stichtag)", "period.Flow": "Bewegung (Zeitraum)", "sign.positive": "positiv", "sign.negative": "negativ", "sign.both": "beliebig",
  // rules
  "r.kind.user_defined": "Rechenregel", "r.kind.hierarchy": "Hierarchie", "r.kind.sign": "Vorzeichen", "r.kind.existence": "Existenz", "r.kind.precondition": "Vorbedingung",
  "r.inactive": "inaktiv", "r.inactive.tip": "In keinem Modul dieses Releases aktiv", "r.error": "Fehler", "r.warning": "Warnung",
  "r.also": " · auch {c}", "r.alias.tip": "Gleiche Formel unter weiterem Code", "r.notext": "Für diese Regel gibt es noch keinen Klartext – siehe DPM-XL.",
  "r.desc": "EBA-Beschreibung: ", "r.err": "Fehlermeldung: ", "r.pin": "Im Bogen markieren", "r.unpin": "Markierung aufheben", "r.pin.tip": "Zellen dieser Regel im Bogen markieren (m)",
  "r.copylink": "Link kopieren", "r.xl": "DPM-XL und Module", "r.pre": "Vorbedingung {c}: {e}", "r.nomodule": "Keinem Modul zugeordnet.",
  "r.all": "Alle", "r.errors": "Fehler {n}", "r.warnings": "Warnung {n}", "r.sev": "Schwere", "r.scope": "Reichweite", "r.local": "Nur dieser Bogen",
  "r.cross": "Bogenübergreifend", "r.showinactive": " {n} inaktive zeigen", "r.none": "Keine Regeln für diese Auswahl.", "r.more": "{n} weitere anzeigen",
  "r.cells": "{n} Zellen", "r.each": "jeweilige {a}", "r.opendim": "Dimension öffnen",
  "axis.row": "Zeile", "axis.col": "Spalte", "axis.sheet": "Blatt",
  // dictionary
  "d.title": "Dimensionen", "d.lead": "Eine Dimension ist eine Frage, die einen Wert genauer bestimmt (z. B. „Counterparty sector“). Die möglichen Antworten sind die Member ihrer Domäne. Sortiert nach Anzahl der Zellen, die die Dimension verwenden. ",
  "d.more": "Mehr zum Datenmodell", "d.search": "Dimension oder Domäne suchen", "d.searchlabel": "Dimensionen durchsuchen", "d.both": "{f}", "d.only": "nur {f}",
  "d.col.dim": "Dimension", "d.col.domain": "Domäne", "d.col.members": "Member", "d.col.members.tip": "verwendete / alle Member der Domäne",
  "d.col.templates": "Bögen", "d.col.cells": "Zellen", "d.col.fw": "Rahmenwerk",
  "m.title": "Metriken", "m.lead": "Eine Metrik sagt, was gemessen wird – z. B. ein Buchwert oder ein Eigenmittelbetrag – und legt Datentyp und Periode fest. Jeder Datenpunkt hat genau eine Metrik.",
  "m.search": "Metrik suchen", "m.searchlabel": "Metriken durchsuchen", "m.col.metric": "Metrik", "m.col.datatype": "Datentyp", "m.col.period": "Periode",
  "period.short.Stock": "Bestand", "period.short.Flow": "Bewegung",
  "u.usage": "Verwendung in {n} Bögen", "u.summary": "{f}: {t} Bögen, {c} Zellen", "u.cells": "{n} Zellen", "u.more": " … und {n} weitere",
  "dd.lead": "Dimension: eine Frage, die den Wert einer Zelle näher bestimmt. Jede Zelle, die diese Dimension trägt, beantwortet sie mit genau einem Member.",
  "dd.domain": "Domäne", "dd.used": "Member verwendet", "dd.usedOf": "{u} von {n}", "dd.members": "Member (mögliche Ausprägungen)",
  "dd.search": "Member suchen", "dd.searchlabel": "Member durchsuchen", "dd.onlyused": " nur in {f} verwendete", "dd.code": "Code",
  "md.lead": "Metrik: was gemessen wird. Sie legt Datentyp und Periode fest; die Dimensionen der Zelle sagen, wovon.",
};

type Key = keyof typeof de;

const en: Record<Key, string> = {
  "nav.templates": "Templates", "nav.model": "Data model", "nav.dims": "Dimensions", "nav.metrics": "Metrics",
  "nav.main": "Main navigation", "release": "Release", "release.switch": "Switch release (, and .)",
  "release.from": "from {d}", "status.released": "final", "status.validation": "in validation",
  "status.validation.tip": "The EBA has not published this release as final yet (status “validation”). Content may still change.",
  "search": "Search …", "search.open": "Open search", "settings": "Settings", "settings.design": "Theme", "settings.language": "Language",
  "settings.help": "Help", "shortcuts": "Keyboard shortcuts", "theme.system": "System", "theme.light": "Light", "theme.dark": "Dark",
  "theme.toast": "Theme: {t}", "lang.toast": "Language: English", "loading": "Loading …", "loading.t": "Loading {t} …",
  "error.load": "Could not load data: {e}", "to.overview": "Back to overview",
  "missing.template": "Template {t} does not exist in release {r}.", "missing.dim": "Dimension {t} is not used in release {r}.",
  "missing.metric": "Metric {t} is not used in release {r}.",
  "copied": "{w} copied", "copy.fail": "Could not copy", "link": "Link", "coord": "Cell coordinate",
  "cmd.home": "Go to templates", "cmd.model": "Data model explained", "cmd.dims": "All dimensions", "cmd.metrics": "All metrics",
  "cmd.theme": "Theme: {t}", "cmd.lang": "Language: {l}", "cmd.help": "Show keyboard shortcuts", "cmd.release": "Switch to {r}",
  "pal.placeholder": "Template, row, dimension, member, rule or “F 01.01 r0020 c0010” …", "pal.label": "Search and commands",
  "pal.select": "select", "pal.open": "open", "pal.hits": "{n} results", "pal.loading": "Loading search index …",
  "pal.noindex": "Search index unavailable – templates and commands only", "pal.cell": "Open cell: {c}", "pal.in": "in {t}",
  "g.cell": "Cell", "g.templates": "Templates", "g.headers": "Rows & columns", "g.dims": "Dimensions", "g.members": "Members",
  "g.metrics": "Metrics", "g.rules": "Rules", "g.commands": "Commands",
  "h.everywhere": "Everywhere", "h.template": "In a template", "h.rules": "Rules", "h.search": "Search and commands", "h.search2": "Search (alternative)",
  "h.help": "This help", "h.nav": "Templates · Data model · Dimensions · Metrics", "h.theme": "Switch theme (system/light/dark)",
  "h.lang": "Switch language (German/English)", "h.release": "Previous / next release", "h.esc": "Close / clear selection",
  "h.grid": "Jump into the table", "h.move": "Move between cells", "h.page": "10 rows", "h.homeend": "Start / end of row",
  "h.sheet": "Previous / next sheet", "h.panel": "Show / hide panel", "h.tabs": "Tab data point / rules",
  "h.copycell": "Copy coordinate", "h.copylink": "Copy link", "h.next": "Next / previous rule", "h.toggle": "Expand / collapse rule",
  "h.pin": "Highlight rule in template", "close": "Close", "k.ctrl": "Ctrl", "k.pgup": "PgUp", "k.pgdn": "PgDn", "k.home": "Home", "k.end": "End",
  "home.title": "EBA reporting templates {f}", "home.lead": "Release {r}: {t} templates, {d} dimensions, {m} metrics. ", "home.new": "New to the data model? ",
  "home.newlink": "How the DPM is built", "home.filter": "Filter templates, e.g. “F 18” or “own funds”", "home.filter.label": "Filter templates",
  "home.allfw": "All frameworks", "home.allmod": "All modules", "home.reset": "Reset filters", "home.global": "Global search: ",
  "home.count": "{n} templates", "home.none": "No matches.", "home.sub": "{n} sub-templates", "home.cellsrules": "{c} cells · {r} rules",
  "open.rows": "open rows", "open.cols": "open columns", "open.sheets": "open sheets", "framework": "Framework", "module": "Module",
  "and": " and ",
  "t.path": "Path", "t.templates": "Templates", "t.abstract": "This is a parent template: it consists of sub-templates, each with its own cells.",
  "t.openrows1": "Open rows: the number of rows is not fixed. Each reported row is identified by ", "t.openrows2": ".",
  "t.opensheets1": "Open sheets: the template is filled in once per ", "t.opensheets2": "; the value is part of every cell.",
  "t.pinned": "{c} highlighted: {n} {cells} in this template", "t.cell1": "cell", "t.celln": "cells", "t.unpin": "Clear",
  "t.legend": "Legend", "t.l.count": "Number of rules", "t.l.sel": "Selection", "t.l.hl": "Cells of the highlighted rule", "t.l.void": "not reportable",
  "t.l.key": "Key", "t.l.hint": "Underlined labels can be opened", "t.panel.show": "Show panel", "t.panel.hide": "Hide panel",
  "t.sheets": "Sheets", "t.everyrow": "each reported row", "t.row": "row", "t.col": "column", "t.sheet": "sheet", "t.key": "Key",
  "t.keytip": "Value is supplied by the reporting entity", "t.na": "Not a reporting cell", "t.hdr.col": "What does this column define?", "t.hdr.group": "What does this column group define?",
  "t.hdr.row": "What does this row define?", "t.openrow": "Open row", "t.rules.n": "{n} rules", "t.rule.1": "1 rule", "t.void": "not reportable",
  "t.details": "Details", "t.close": "Close (Esc)", "t.deselect": "Clear selection", "t.collapse": "Hide panel (p)", "t.copycoord": "Copy coordinate (c)",
  "t.tab.dp": "Data point", "t.tab.rules": "Rules", "t.tab.fixes": "Defines", "t.tab.info": "Overview", "t.tab.allrules": "All rules",
  "t.about": "About this template", "t.unknownhdr": "Unknown header.", "t.nodp": "No data point is assigned to this cell.",
  "t.dp": "Data point", "t.metric": "Metric", "t.dims.1": "1 dimension", "t.dims.n": "{n} dimensions", "t.definition": "Definition",
  "t.perSheet": "supplied per sheet by the reporting entity", "t.perRow": "supplied per row by the reporting entity", "t.allowed": "{n} allowed values",
  "t.openSheet": "open sheet", "t.keyCol": "key column", "t.props": "Properties", "t.datatype": "Data type", "t.period": "Period",
  "t.sign": "Sign", "t.dpid": "Data point ID", "t.rules": "Rules", "t.rulesActive": "{a} active", "t.rulesTotal": ", {n} in total", "t.none": "none",
  "t.src.row": "row r{c}", "t.src.openrow": "open row", "t.src.col": "column c{c}", "t.src.sheet": "sheet s{c}", "t.src.sheet0": "sheet",
  "t.src.table": "whole template", "t.src.none": "implicit", "t.src.none.tip": "The coordinate is not attached to any header; it is stored directly on the data point.",
  "t.keyhead": "Key (open axis)", "t.keytext1": "This {w} is not a fixed value; it is filled in by the reporting entity. It identifies ",
  "t.keytext.s": "which value a sheet applies to.", "t.keytext.r": "which row is meant.", "t.property": "Property", "t.domain": "Domain",
  "t.allowedlist": "Allowed values ({n}):", "t.fixes": "What this {w} defines", "t.nothing.group": "Nothing – this is only a group header.",
  "t.nothing": "No dimensions of its own; the meaning comes from parent headers or the columns.",
  "t.inherited": "From parent headers", "t.inherited.hint": "Applies too, unless the closer header sets the same dimension differently.",
  "t.fw": "Framework", "t.modules": "Modules", "t.cells": "Cells", "t.rulesInfo": "{a} active, {n} in total →", "t.from": "from {d}",
  "t.howto": "How to read this template", "t.how1a": "Click a cell, or press ", "t.how1b": " to jump into the table and move with the arrow keys.",
  "t.how2": "Underlined row and column labels show which dimensions they define.",
  "t.how3": "“Highlight in template” on a rule shows all of its cells.", "t.how4a": "All keyboard shortcuts: ", "t.how4b": ". More on the structure: ",
  "t.wholeTemplate": "Applies to the whole template", "t.dimension": "Dimension", "t.member": "Member",
  "period.Stock": "Stock (reference date)", "period.Flow": "Flow (period)", "sign.positive": "positive", "sign.negative": "negative", "sign.both": "any",
  "r.kind.user_defined": "Calculation", "r.kind.hierarchy": "Hierarchy", "r.kind.sign": "Sign", "r.kind.existence": "Existence", "r.kind.precondition": "Precondition",
  "r.inactive": "inactive", "r.inactive.tip": "Not active in any module of this release", "r.error": "Error", "r.warning": "Warning",
  "r.also": " · also {c}", "r.alias.tip": "Same formula under another code", "r.notext": "No plain-language text for this rule yet – see DPM-XL.",
  "r.desc": "EBA description: ", "r.err": "Error message: ", "r.pin": "Highlight in template", "r.unpin": "Clear highlight", "r.pin.tip": "Highlight this rule’s cells in the template (m)",
  "r.copylink": "Copy link", "r.xl": "DPM-XL and modules", "r.pre": "Precondition {c}: {e}", "r.nomodule": "Not assigned to any module.",
  "r.all": "All", "r.errors": "Errors {n}", "r.warnings": "Warnings {n}", "r.sev": "Severity", "r.scope": "Scope", "r.local": "This template only",
  "r.cross": "Cross-template", "r.showinactive": " show {n} inactive", "r.none": "No rules for this selection.", "r.more": "show {n} more",
  "r.cells": "{n} cells", "r.each": "respective {a}", "r.opendim": "Open dimension",
  "axis.row": "row", "axis.col": "column", "axis.sheet": "sheet",
  "d.title": "Dimensions", "d.lead": "A dimension is a question that qualifies a value (e.g. “Counterparty sector”). The possible answers are the members of its domain. Sorted by the number of cells that use the dimension. ",
  "d.more": "More on the data model", "d.search": "Search dimension or domain", "d.searchlabel": "Search dimensions", "d.both": "{f}", "d.only": "{f} only",
  "d.col.dim": "Dimension", "d.col.domain": "Domain", "d.col.members": "Members", "d.col.members.tip": "used / all members of the domain",
  "d.col.templates": "Templates", "d.col.cells": "Cells", "d.col.fw": "Framework",
  "m.title": "Metrics", "m.lead": "A metric says what is measured – e.g. a carrying amount or an amount of own funds – and fixes the data type and period. Every data point has exactly one metric.",
  "m.search": "Search metric", "m.searchlabel": "Search metrics", "m.col.metric": "Metric", "m.col.datatype": "Data type", "m.col.period": "Period",
  "period.short.Stock": "Stock", "period.short.Flow": "Flow",
  "u.usage": "Used in {n} templates", "u.summary": "{f}: {t} templates, {c} cells", "u.cells": "{n} cells", "u.more": " … and {n} more",
  "dd.lead": "Dimension: a question that qualifies the value of a cell. Every cell carrying this dimension answers it with exactly one member.",
  "dd.domain": "Domain", "dd.used": "Members used", "dd.usedOf": "{u} of {n}", "dd.members": "Members (possible values)",
  "dd.search": "Search members", "dd.searchlabel": "Search members", "dd.onlyused": " only those used in {f}", "dd.code": "Code",
  "md.lead": "Metric: what is measured. It fixes data type and period; the cell’s dimensions say of what.",
};

const DICTS: Record<Lang, Record<Key, string>> = { de, en };

/** Translate a key; {name} placeholders are filled from vars. */
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  const s = DICTS[current][key] ?? de[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export const num = (n: number) => n.toLocaleString(current === "de" ? "de-DE" : "en-GB");

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!d) return iso;
  return current === "de"
    ? `${String(d).padStart(2, "0")}.${String(m).padStart(2, "0")}.${y}`
    : new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Stock" / "stock" -> "Stock" (older releases use lower case). */
export const periodKey = (p: string) => p[0].toUpperCase() + p.slice(1).toLowerCase();

export const LANG_NAME: Record<Lang, string> = { de: "Deutsch", en: "English" };
