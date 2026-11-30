# Architektur: template-book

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

### Stufe 2 – Build (nächster Schritt)

Python + DuckDB erzeugen aus den Parquet-Dateien **kleine, vorverdaute JSON-Dateien**:

```
site/data/4.2/
  index.json                    Frameworks → Module → Templates (Navigation)
  templates/F_01.01.json        Layout: Achsen (X/Y/Z) als Bäume, Zellen-Raster, Zell-Flags
  datapoints/F_01.01.json       je Zelle: Variable, Metrik, Dimension=Member (Code + Label), Datentyp
  rules/F_01.01.json            Regeln, die Zellen dieses Bogens berühren: Code, Severity, Ausdruck, Klartext, Baum
  dictionary/…                  Dimensionen / Domänen / Member (gemeinsam genutzt)
```

Warum JSON statt DuckDB-WASM im Browser?

* Ein Bogen braucht nur einige 10 KB; die Seite lädt sofort, auch mobil.
* Die Logik (Hierarchien auflösen, Regeln in Klartext übersetzen) liegt einmal in Python und ist testbar.
* DuckDB-WASM bleibt eine Option für eine spätere „Power-User“-Ansicht (Ad-hoc-SQL, Release-Diffs), die die Parquet-Dateien direkt lädt.

### Stufe 3 – Frontend

Statische Single-Page-App (Vorschlag: Vite + TypeScript, bewusst ohne schweres Framework; Svelte wäre die Alternative).

* **Template-Ansicht**: Spaltenköpfe (X-Achse, ggf. mehrstufig), Zeilenbeschriftungen mit Einrückung nach Hierarchie, Codes `r0010` / `c0010` wie in den EBA-Templates, graue Zellen für `IsVoid`/`IsExcluded`, Z-Achse als Reiter.
* **Zellen-Panel**: Datenpunkt (Metrik + Dimensionen mit Code und Bezeichnung), Datentyp, Periode, Vorzeichen, Module; darunter die Regeln mit Severity, Klartext und Original-DPM-XL.
* **Deep Links**: `#/4.2/F_01.01/r0020/c0010` → teilbar in Tickets und Mails.
* Später: Release-Umschalter und Diff-Ansicht, Suche über Datenpunkte/Regeln, Instructions-Panel.

### GitHub Actions

* `workflow_dispatch` mit Parameter „DPM-URL + Release-Code“ (die EBA veröffentlicht keine stabile API; ein automatischer Crawler der Release-Seiten ist möglich, aber fragil – zuerst manuell auslösen).
* Job 1: Download → `export_mdb.py` → Parquet als Asset an ein GitHub Release `dpm-<code>` hängen (die `.accdb` selbst nie ins Repo).
* Job 2: Build JSON für alle verfügbaren Releases → Frontend bauen → `actions/deploy-pages`.
* Größe: GitHub Pages erlaubt 1 GB pro Site; bei ~1 000 Templates und mehreren Releases ist das mit JSON (gzip) unkritisch.

## Erkenntnisse zum DPM-2.0-Schema (Release 4.2)

Allgemein:

* Template-Codes mit Unterstrich: `F_01.01`, `C_01.00`. Es gibt Varianten, z. B. `F_01.01.dp`.
* Versionierung überall über `StartReleaseID` (inklusiv) / `EndReleaseID` (exklusiv, `NULL` = gültig). Die Releases 3.4 … 4.2 stecken alle in einer Datei – **Release-Vergleiche gehen also schon mit einer einzigen Datenbank**.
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
* `Severity` ist uneinheitlich geschrieben (`Error`, `error`, `warning`) → normalisieren.
* Eine Regel kann in mehreren Modulen mit unterschiedlicher Severity gelten → Severity pro Modul anzeigen.
* Preconditions (`PreconditionOperationVID`) gehören zur Regel dazu („gilt nur, wenn …“).

## Später

* **Release-Vergleich**: Schlüssel sind Template-Code + Zeilen-/Spalten-Code und die stabile `VariableID`;
  `Aux_CellMapping` (alte → neue Zelle) und `Aux_CellStatus` (`IsNewCell`, `Status`) liefert die EBA schon mit.
* **Instructions**: liegen als Word/PDF in den ITS-Annexen, nicht in der DPM-Datenbank. Ansatz: Annex-Dokumente
  im Build parsen und über Template-Code + Zeilen-/Spaltennummer an die Zellen hängen.

## Lokal ausprobieren

```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/export_mdb.py "DPM2 Database_v 4_2_20251125.accdb" data/parquet/4.2
python pipeline/dpm_sql.py data/parquet/4.2 < docs/explore.sql
```

Quelle Release 4.2: `DPM2 Database_v 4_2_20251125.zip` auf der EBA-Seite „Reporting framework 4.1/4.2“.
