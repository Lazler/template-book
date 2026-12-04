# Architektur: Template Book

Ziel: die öffentliche DPM-2.0-Datenbank der EBA als statische Website nutzbar machen.
Jeder Meldebogen wird als Tabelle im Stil der EBA-Templates angezeigt; ein Klick auf eine
Zelle zeigt den Datenpunkt mit seinen Dimensionen und die zugehörigen Validierungsregeln.

Rahmen: GitHub Pages (statisch), Aufbereitung per GitHub Actions, keine Server-Komponente.

## Überblick

```
 EBA-Website                      GitHub Actions (pro DPM-Release)                    GitHub Pages
┌──────────────┐   download   ┌──────────────────────────────────────────────┐   ┌──────────────────────┐
│ DPM2 .accdb  │ ───────────▶ │ 1 export   mdbtools → Parquet (69 Tabellen)  │   │ statisches Frontend  │
│ (zip, ~180MB)│              │ 2 build    DuckDB/Python → JSON je Template  │──▶│ index + JSON-Dateien │
└──────────────┘              │ 3 site     Frontend-Build + Daten            │   │ (pro Release)        │
                              └──────────────────────────────────────────────┘   └──────────────────────┘
                                         │ Parquet als Release-Asset
                                         ▼
                              GitHub Release "dpm-4.2" (Rohdaten für Analysen, Diffs)
```

**Kompaktes Format** (`pipeline/compact.py`, im Browser `web/src/compact.ts`): Bögen und `dp/NN.json` stehen mit
`"fmt": 2` auf der Platte. Regeltexte enthalten beide Sprachen in einer Liste (nur abweichende Wörter doppelt),
Labels und Dimension/Member-Paare stehen einmal je Datei und werden per Index referenziert, Standardwerte
fehlen. Der Browser stellt beim Laden die lesbare Struktur wieder her. Ergebnis: Bögen −56 %, Datenpunkte −38 %,
alle fünf Releases von ca. 480 auf ca. 290 MB.

### Stufe 1 – Export (`pipeline/export_mdb.py`, fertig)

* `mdb-tables` / `mdb-schema` / `mdb-export` lesen die `.accdb`, DuckDB schreibt typisierte Parquet-Dateien (zstd).
* Die Spaltentypen kommen aus dem Access-Schema, nicht aus Raten → stabile Typen über Releases hinweg.
* Schutz: Weicht die Spaltenliste des Schemas vom CSV-Header ab, bricht der Export ab (sonst würden Spalten still verrutschen).
* Release 4.2: 755 MB `.accdb` → 27 MB Parquet, 69 Tabellen, ca. 15 s.

Fallstricke, die das Skript bereits behandelt:

| Problem | Lösung |
|---|---|
| Mehrzeilige Texte (Beschreibungen, Regeln) | `read_csv(..., parallel=false)` |
| Sehr lange Zeilen (`OperationNode`) | `max_line_size` hochgesetzt |
| mdbtools gibt Datum ohne Uhrzeit mit `-D`, mit Uhrzeit mit `-T` aus | beide auf ISO gesetzt |
| `-b strip` leert auch GUIDs (`RowGUID`) | `-b raw`; `hex` nur bei echten OLE-Spalten |
| `Numeric (19, 0)` im DDL | Regex akzeptiert Präzision/Skala |

### Stufe 2 – Build (`pipeline/build_site.py`, `build_rules.py`, `rule_text.py`)

Python + DuckDB erzeugen aus den Parquet-Dateien vorverdaute JSON-Dateien. Gebaut werden alle Bögen
der Rahmenwerke aus `config/dpm.json` (aktuell FINREP und COREP: 342 Bögen, ca. 40 s, ca. 55 MB je Release):

```
web/public/data/
  releases.json                        vorhandene Releases, aktuelles Release
  4.2/index.json                       Rahmenwerke, Module, Bögen (mit Oberbogen, offenen Achsen, Zahlen)
  4.2/templates/<CODE>.json            Achsen mit Hierarchie und dem, was jede Überschrift beiträgt (adds/metric),
                                       Schlüsselspalten/-blätter mit erlaubten Werten, Zellen (Datenpunkt als Codes
                                       + Herkunft jeder Koordinate), Regeln, Wörterbuch der Labels dieses Bogens
                                       (kompakt gespeichert, siehe unten)
  4.2/dictionary/dimensions.json       alle verwendeten Dimensionen (Domäne, Member, Bögen, Zellen)
  4.2/dictionary/metrics.json          alle verwendeten Metriken
  4.2/dictionary/dim/<code>.json       eine Dimension: Domäne, alle Member mit Nutzung, Zellen je Bogen
  4.2/dictionary/metric/<code>.json    eine Metrik: Zellen je Bogen
  4.2/dictionary/descriptions.json     EBA-Beschreibungen von Membern, Dimensionen, Metriken, Domänen
  4.2/dictionary/hier/<domäne>.json    Hierarchien und Teilmengen einer Domäne
  4.2/cells.json                       Fachsuche: je Zelle Bogen, Metrik und Member (als Indizes in Wortlisten)
  4.2/rules.json                       alle Regeln: Code, Art, Schwere, Module, Bögen, Kurztext (de/en)
  4.2/dp/NN.json                       Datenpunkte (ID % 100): Metrik, Dimensionen, Zellen, Regeln
  4.2/changes/4.1.json                 Vergleich mit 4.1: Zusammenfassung je Bogen (build_diff.py)
  4.2/changes/4.1/<CODE>.json          Details je Bogen: Zellen, Beschriftungen, Regeln
```

Herkunft einer Koordinate: Jede Überschrift (`HeaderVersion`) trägt optional eine Metrik (`PropertyID`) und einen
Kontext (`ContextID` → Dimension=Member-Paare); der Bogen selbst kann ebenfalls einen Kontext haben. Ein Paar des
Datenpunkts stammt aus der Zeile, Spalte oder dem Blatt, wenn die Überschrift oder einer ihrer Oberposten es
festlegt; sonst aus dem Bogen oder „implizit“ (nur am Datenpunkt hinterlegt). Legen zwei Ebenen dieselbe
Dimension fest, gilt die nähere Überschrift.

Klartext der Regeln (`pipeline/rule_text.py`): Der Regelbaum wird in Segmente übersetzt – Text,
Zellbezüge (als klickbare Chips), Member, Dimensionen, Werte. Ein Blatt mit mehreren Zellen ist entweder ein
Summenbereich („Summe aus A, B und C“) oder die Regel gilt je Zeile/Spalte („Für jede Zeile r0010,
… gilt: …“). Unterstützt sind u. a. Vergleiche, Arithmetik, `sum`, `if-then-else`, `and/or/not`, `isnull`,
`in`, `where`/`filter` („soweit Exposure class einer der Werte … ist“), `sub` („mit Exposure class = …“) und
`time_shift` („Wert von vor 1 Quartal“). In 4.2 haben alle 7 334 Regeln der FINREP/COREP-Bögen einen Klartext.
Unbekannte Operatoren führen nicht zum Fehler; die Regel wird als „ohne Klartext“ markiert und das Frontend
zeigt DPM-XL. Doppelte Formeln unter zwei Codes werden zusammengefasst; EBA-Beschreibungen, die keine Formel
wiederholen, werden übernommen.

Warum JSON statt DuckDB-WASM im Browser?

* Ein Bogen braucht nur einige 10 KB; die Seite lädt sofort, auch mobil.
* Die Logik (Hierarchien auflösen, Regeln in Klartext übersetzen) liegt einmal in Python und ist testbar.
* DuckDB-WASM bleibt eine Option für eine spätere „Power-User“-Ansicht (Ad-hoc-SQL, Release-Diffs), die die Parquet-Dateien direkt lädt.

### Stufe 3 – Frontend (`web/`)

Statische Single-Page-App mit Vite + TypeScript, bewusst ohne Framework.

* **Übersicht** (`#/4.2`, Filter `?rahmenwerk=FINREP&modul=FINREP9`): oben „Angeheftet“ (☆/★ oder `s` im Bogen) und
  „Zuletzt geöffnet“ (lokal im Browser gespeichert). Darunter wahlweise „Nach Themen“ – die EBA-Bogengruppen
  (`TableGroup` → `index.json` „groups“), darin Bogenfamilien nach Nummer (F 04 → F 04.01 … F 04.10) – oder „Liste“.
* **Bogen** (`#/4.2/F_01.01`): Spaltenköpfe mehrstufig wie in den EBA-Templates, Einrückung nach Hierarchie,
  gesperrte Zellen schraffiert, Blätter als Reiter, offene Zeilen mit Schlüsselspalten. Die Ansicht bleibt beim
  Zellwechsel stehen (nur Auswahl und Panel werden aktualisiert) – wichtig für Bögen mit Tausenden Zellen.
  Tabelle mit einem Tab-Stopp und Pfeiltasten-Navigation; unterstrichene Beschriftungen öffnen, was eine
  Zeile/Spalte festlegt.
* **Panel** mit Reitern „Datenpunkt“ (Metrik + Dimensionen + Schlüssel mit Herkunft und EBA-Definition) und
  „Regeln“ (kompakte, filterbare Liste: Schwere, nur dieser Bogen / bogenübergreifend, inaktive; Details bei Bedarf).
  Regeln lassen sich „im Bogen markieren“ (`?regel=v0763_m`), dann sind ihre Zellen hervorgehoben. Einklappbar (`p`),
  auf dem Handy ein Bottom-Sheet.
* **Suche** (`Strg K` oder `/`): Bögen, Zeilen- und Spaltenlabels, Dimensionen, Member, Metriken, Regelcodes und
  Zellkoordinaten wie „F 01.01 r0020 c0010“; Index `search.json` je Release, lazy geladen.
* **Fachsuche** (`#/de/4.2/search/<Begriffe>`): findet Zellen über Fachbegriffe, z. B. „non-performing loans households“.
  Jeder Begriff muss in Zeilen-/Spaltenlabel, Metrik oder einem Member der Zelle vorkommen (`cells.json` + `search.json`).
  In der Palette erscheinen ab zwei Begriffen die besten Zelltreffer und „Alle passenden Zellen anzeigen“.
* **Volltext**: die Palette sucht zusätzlich in EBA-Definitionen (`descriptions.json`) und in Regeltexten und
  -beschreibungen (`rules.json`, Feld `desc`), z. B. „forbearance“.
* **Breite Bögen**: „Gehe zu“-Feld (`f`, z. B. „r0150 c0060“), kompakte Ansicht mit flacheren Spaltenköpfen (`x`),
  Zeilen/Spalten ohne meldbare Zelle ausblenden (`e`). Beides wird im Browser gemerkt.
* **Zeilen und Spalten markieren**: Klick auf eine Zeilen- oder Spaltennummer (oder `⇧R`/`⇧C` für die gewählte Zelle)
  tönt die ganze Zeile bzw. Spalte ein; mehrere gleichzeitig, `Esc` hebt auf.
* **Arbeitsfläche** (`#/de/4.3/desk`, Taste `8`, im Bogen `w` bzw. „⧉ Arbeitsfläche“): mehrere Bögen als Fenster, die
  sich an der Titelleiste verschieben, an der Ecke vergrößern, per Doppelklick maximieren und „Nebeneinander“ anordnen
  lassen. Jedes Fenster ist eine eingebettete `TemplateView` (eigene Navigation statt URL, Panel zunächst zu); Verweise in
  Regeln auf andere Bögen öffnen ein weiteres Fenster, Tastenkürzel wirken auf das aktive Fenster. Die Anordnung
  speichert der Browser (`localStorage`). Auf dem Handy stehen die Fenster untereinander.
* **Excel-Export** (Knopf „Excel“ im Bogen): annotierte `.xlsx` mit Layout (Datenpunkt, Metrik und Dimensionen je Zelle,
  ein Arbeitsblatt je Blatt des Bogens), Liste der Datenpunkte und Regeln. Erzeugt im Browser mit einem eigenen kleinen
  XLSX-Schreiber (`web/src/xlsx.ts`, Zip ohne Kompression), keine Bibliothek.
* **Merkliste** (`#/de/4.3/notes`, Taste `7`): Zellen, Datenpunkte und Regeln merken und kommentieren. Ohne Konten und
  Server: gespeichert im `localStorage` des Browsers; Export/Import als JSON-Datei zum Sichern und Teilen im Team
  (gleiche Einträge werden zusammengeführt, die neuere Notiz gilt). Gemerkte Zellen haben eine Ecke im Bogen.
* **Handy**: einzeilige Kopfzeile mit Menü (☰, unter 1320 px Breite), Panel als Bottom-Sheet auf halber Höhe,
  per Griff vergrößerbar.
* **Tastaturkürzel**: Übersicht mit `?` (Navigation 1–8, Release `,`/`.`, Design `⇧D`, im Bogen `g`, Pfeile, `p`, `d`/`r`,
  `j`/`k`/`o`/`m` für Regeln, `c`/`l` kopieren, `[`/`]` Blätter, `v` Vergleich, `s` anheften, `f` Gehe zu, `x` kompakt,
  `e` leere ausblenden, `⇧R`/`⇧C` Zeile/Spalte markieren, `w` auf die Arbeitsfläche).
* **Design**: eigene Tokens in `style.css` (warmer Papierton, feste Rahmen, IBM Plex selbst gehostet); Hell, Dunkel oder
  System, umschaltbar im Einstellungsmenü und gespeichert. Farbrollen: Terrakotta = Aktion, Logo, Auswahl, Fokus; Petrol =
  Links und Bogencodes; Blau/Grün/Violett = ausschließlich Herkunft aus Zeile/Spalte/Blatt (gleich in Tabelle und Panel);
  Gelb = Zellen einer markierten Regel. Metrik, Dimension und Schlüssel werden durch Struktur (Abschnitte) unterschieden,
  nicht durch Farbe. Kontraste AA.
* **Sprachen**: Deutsch und Englisch (`web/src/i18n.ts`), Sprache vorn in der URL (`#/en/4.2/…`), sonst gespeicherte
  Wahl oder Browsersprache; umschaltbar im Menü und mit `⇧L`. Die Regel-Klartexte erzeugt der Build in beiden Sprachen
  (`rule_text.WORDS`, Felder `text`/`notes` je Sprache). EBA-Inhalte (Labels, Definitionen) gibt es nur englisch.
* **Releases**: Umschalter mit Stichtag und Status; der Wechsel behält die aktuelle Seite.
* **Datenmodell** und **Dimensionen/Metriken** wie bisher; Dimensionsseiten zeigen zusätzlich die **Hierarchien und
  Teilmengen** der Domäne als Baum (Subkategorien mit Eltern-Verweis, „+“/„−“ und „= Summe“).
* **Änderungen** (`#/de/4.2/changes?vs=4.1`): was sich gegenüber einem beliebigen älteren Release geändert hat
  (`build_diff.py --all` rechnet alle Paare) – filterbar nach „inhaltlich“ (Zellen, Beschriftungen, Formeln) und „nur
  Schwere/Aktivierung“, sortierbar nach Umfang. Bögen neu/entfallen/geändert,
  Zellen neu/entfallen/umgedeutet (anderer Datenpunkt), Beschriftungen, Regeln (Formel, Schwere, Aktivierung). Im Bogen
  blendet `v` bzw. der Umschalter „Änderungen anzeigen“ die Markierungen ein (+, Δ, ⊘ in der Zellecke – bewusst keine Farbe)
  und ergänzt einen Reiter „Änderungen“. Grundlage: `pipeline/build_diff.py`, Vergleich über Bogen + Zeilen-/Spaltencode und
  die stabile Datenpunkt-ID; umbenannte Codes desselben Datenpunkts zählen nicht als Änderung.
* **Regel-Explorer** (`#/de/4.2/rules?template=F_01.01`): alle Regeln mit Suche und Filtern (Bogen, Art, Schwere, inaktiv);
  für einen Bogen die über Regeln verbundenen Bögen, Klick filtert auf die Regeln zwischen beiden. Daten: `rules.json`.
* **Datenpunkt** (`#/de/4.2/dp/32358`): Metrik, Dimensionen, alle Zellen, prüfende Regeln und der Verlauf über alle
  Releases (Codes je Release, Änderungen markiert). Daten: `dp/NN.json` (nach ID modulo 100 aufgeteilt).
* Bewusst nicht umgesetzt: Prüfen eigener Meldungen im Browser und Instructions aus den ITS-Annexen (zu aufwendig bzw.
  zu fehleranfällig für eine rein statische Seite).

### GitHub Actions

* **`pages.yml`** (bei jedem Push auf `main`): Unit-Tests → `ci_build.py` (Download → Export → Build, Parquet per
  `actions/cache`) → Frontend-Build → `deploy-pages`.
* **`check-releases.yml`** (montags und von Hand): `pipeline/check_releases.py` liest die EBA-Seite „Reporting frameworks“,
  öffnet die zwei neuesten Rahmenwerk-Seiten und wertet nur Links auf `DPM2 Database*.zip` aus (Version aus dem
  Dateinamen). Ist die Datenbank neuer als in `config/dpm.json`, legt der Workflow einen Branch `dpm/<version>` und einen
  Pull Request an; erst der Merge baut und veröffentlicht. Voraussetzung: in den Repository-Einstellungen „Allow GitHub
  Actions to create and approve pull requests“; sonst legt er ein Issue an.
* **`parquet-release.yml`** (wenn sich `config/dpm.json` ändert, und von Hand): hängt den Parquet-Export als
  `dpm-<version>-parquet.zip` samt `dpm_sql.py` an ein GitHub Release `dpm-<version>`; Anleitung: [PARQUET.md](PARQUET.md).
* `config/dpm.json`: eine Datenbank-URL; `builds_from` baut alle darin enthaltenen Releases ab diesem Code,
  `frameworks` gilt für alle Releases, `all_frameworks_latest` baut für die neuesten N Releases alle Rahmenwerke,
  `keep_latest` begrenzt auf die neuesten N Releases.
* Die `.accdb` kommt nie ins Repo.
* Größe: GitHub Pages erlaubt 1 GB pro Site. FINREP+COREP kosten ca. 55 MB je Release, alle 21 Rahmenwerke ca. 90 MB;
  deshalb alle Rahmenwerke nur für die neuesten Releases. Stand 4.3: 9 Releases, 615 MB.

## Erkenntnisse zum DPM-2.0-Schema (Release 4.2)

Allgemein:

* Template-Codes mit Unterstrich: `F_01.01`, `C_01.00`. Es gibt Varianten, z. B. `F_01.01.dp`.
* Versionierung überall über `StartReleaseID` (inklusiv) / `EndReleaseID` (exklusiv, `NULL` = gültig). Die Releases 3.4 … 4.2 stecken alle in einer Datei – **Release-Vergleiche gehen also schon mit einer einzigen Datenbank**. `build_site.py --release 4.1` baut einen älteren Stand; `config/dpm.json` listet unter `builds`, welche gebaut werden (aktuell alle fünf, zusammen ca. 290 MB, ca. 3 min).
* Codes: Bis 3.5 klassische DPM-Codes (`mi53`, `BAS`, `eba_BA:x6`), ab 4.0 die `q`-Codes (`qCCB`, `eba_qFI:qx2074`). Stabil über Releases ist die `VariableID` – Grundlage für den Release-Vergleich.
* Release 4.2 hat `Status = 'validation'` (nicht `released`) – im Frontend kennzeichnen.
* Access-Booleans sind `0` / `-1`.

Der Pfad vom Bogen zur Regel:

```
Framework ─< Module ─< ModuleVersion ─< ModuleVersionComposition >─ TableVersion ─ Table
                                                                        │
                       Header ─< HeaderVersion ─< TableVersionHeader >──┤   (Achsen X/Y/Z, Hierarchie über ParentHeaderID,
                                                                        │    Sortierung über "Order", Label = Template-Text)
                    Cell (RowID/ColumnID/SheetID = HeaderIDs) ─< TableVersionCell (CellCode, IsVoid, Sign, VariableVID)
                                                                        │
                    VariableVersion (PropertyID = Metrik, ContextID) ───┤
                    ContextComposition (PropertyID = Dimension, ItemID = Member)
                    Item (Name) + ItemCategory (Code/Signature, z. B. eba_qFI:qx2074) + Category
                                                                        │
  OperandReferenceLocation (CellID, Table/Row/Column) → OperandReference (NodeID, VariableID)
      → OperationNode (Baum: Operator, Argument left/right, Blätter) → OperationVersion (Expression, DPM-XL)
      → Operation (Code, Type, Source)   und   OperationScope (Severity, IsActive) ─< OperationScopeComposition → ModuleVersion
```

Beispiel `F_01.01` r0020/c0010 („Cash on hand“, Buchwert):

| | Code | Bezeichnung |
|---|---|---|
| Metrik | `qCCB` | Carrying amount (monetär, Bestand) |
| Dimension | `qCAA = eba_qAI:qx2017` | Accounting items = Assets |
| Dimension | `qAFF = eba_qFI:qx2074` | Type of financial instruments = Cash on hand |

Sechs Regeln berühren diese Zelle, u. a. `v0763_m`:
`with {tF_01.01, c0010, default: 0, interval: true}: {r0010} = {r0020} + {r0030} + {r0040}` –
im Klartext: *„Cash, cash balances at central banks and other demand deposits (r0010) muss gleich
der Summe aus Cash on hand (r0020), Cash balances at central banks (r0030) und Other demand
deposits (r0040) sein (Spalte Carrying amount; leere Zellen zählen als 0; Rundungstoleranz).“*

Für diese Übersetzung ist `OperationNode` die Grundlage: der Ausdruck liegt dort bereits als Baum
(Operator `=`, `+`, Blätter mit Tabelle/Zeile/Spalte) vor, wir müssen DPM-XL also nicht selbst parsen.
Die Header-Labels setzen wir für die Codes ein. Für die regelhaften Typen (`Source` = `hierarchy`,
`sign`, `existence`) reichen Satzschablonen; `user_defined` braucht die Baum-Übersetzung.

Mengen im Release 4.2: ca. 2 400 Tabellenversionen, 394 000 Zellversionen, 8 500 gültige Regeln
(5 771 user_defined, 1 085 sign, 989 preconditions, 674 hierarchy, 20 existence).

Auffälligkeiten, die das Frontend berücksichtigen muss:

* Dieselbe Formel kann unter zwei Codes vorkommen (`v0763_m` und `v89798_h`) → gruppieren, beide Codes zeigen.
* `Severity` ist uneinheitlich geschrieben (`Error`, `error`, `warning`) → normalisiert.
* Viele Regeln (z. B. alle Vorzeichenregeln `*_s`) haben in 4.2 kein aktives Modul (`OperationScope`) → als
  „inaktiv“ markiert und im Frontend eingeklappt.
* Zeilen-Labels wiederholen sich („Derivatives“ unter mehreren Oberposten) → mit Oberposten qualifiziert.
* Hierarchien mit Summe unten (F 01.01: „Total assets“ ist Elternknoten aller Zeilen) → Einrückung korrigiert.
* Abstrakte Bögen wie F 18.00 oder C 07.00 bestehen aus Teilbögen (`AbstractTableID` = `TableID` des Oberbogens).
* Offene Zeilen (z. B. C 27.00): keine Y-Header, Zellen haben `RowID = NULL`; Schlüsselspalten (`Header.IsKey`) tragen
  die Schlüssel-Eigenschaft (`HeaderVersion.PropertyID`) und ihre erlaubten Werte (`SubCategoryVID`).
* Offene Blätter (z. B. C 07.00.a je „Exposure class“): ein Z-Header mit `IsKey`, Zellen mit `SheetID = NULL`. Der
  Schlüsselwert ist nicht Teil des gespeicherten Kontexts, sondern kommt erst mit der Meldung.
* Bögen können zusätzlich in Modulen anderer Rahmenwerke stecken (C 00.01 auch in IF) → Navigation gefiltert.
* Eine Regel kann in mehreren Modulen mit unterschiedlicher Severity gelten → Severity pro Modul anzeigen.
* Preconditions (`PreconditionOperationVID`) gehören zur Regel dazu („gilt nur, wenn …“).

## Hinweise

* **Release-Vergleich**: Schlüssel sind Template-Code + Zeilen-/Spalten-Code und die stabile `VariableID`;
  `Aux_CellMapping` (alte → neue Zelle) und `Aux_CellStatus` (`IsNewCell`, `Status`) liefert die EBA schon mit.
* **Datenbank 4.3**: enthält 3.4 bis 4.3 inklusive der Patch-Releases 4.2.1, 4.2.1.1 und 4.2.1.2; `IsCurrent` ist dort
  ein echter Wahrheitswert statt 0/−1, die neuen `ReleaseID`s sind groß (1010000050), aber weiterhin aufsteigend.

## Lokal ausprobieren

```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/ci_build.py                                  # Download, Export, JSON
python pipeline/dpm_sql.py data/parquet/4.3 < docs/explore.sql
python pipeline/check_releases.py                            # gibt es eine neuere Datenbank?
cd web && npm install && npm run dev
```

Quelle: `DPM2 Database_v 4_3.zip` auf der EBA-Seite „Reporting framework 4.3“.
