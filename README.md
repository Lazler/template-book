# template-book

[![CI](https://github.com/Lazler/template-book/actions/workflows/ci.yml/badge.svg)](https://github.com/Lazler/template-book/actions/workflows/ci.yml)
[![Deploy](https://github.com/Lazler/template-book/actions/workflows/pages.yml/badge.svg)](https://github.com/Lazler/template-book/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live: <https://lazler.github.io/template-book/>** · [English version](README.en.md)

All EBA reporting templates as one usable book. Source is the EBA DPM 2.0 database.
Browse all EBA reporting frameworks (FINREP, COREP, AE, Pillar 3, DORA, …), see every cell's data point (metric, dimensions, where each
coordinate comes from) and its validation rules in plain language – in English or German.

Die öffentliche DPM-2.0-Datenbank der EBA (MS Access) wird nach Parquet exportiert, mit DuckDB
aufbereitet und als statische Website (GitHub Pages) angezeigt: jeder Meldebogen als Tabelle,
Klick auf eine Zelle zeigt Datenpunkt, Dimensionen und Validierungsregeln im Klartext.

![F 01.01 mit Zellen-Panel](docs/screenshot-f0101.png)

![Wie eine Zelle ihre Bedeutung bekommt](docs/screenshot-datenmodell.png)

Stand: FINREP und COREP für alle Releases von 3.4 bis 4.3, dazu alle 21 Rahmenwerke für die beiden neuesten Releases (rund 1.000 Bögen). Mit dabei:

* Erklärseite zum Datenmodell, Verzeichnis der Dimensionen und Metriken mit Hierarchien
* Suche (Strg K) über Codes, Labels, EBA-Definitionen und Regeltexte sowie Fachsuche nach Zellen
* Startseite nach EBA-Themen mit angehefteten und zuletzt geöffneten Bögen
* Release-Vergleich zwischen beliebigen Releases, Regel-Explorer, Datenpunkt-Seiten
* Arbeitsfläche: mehrere Bögen als verschiebbare Fenster nebeneinander; ganze Zeilen und Spalten markieren
* Excel-Export je Bogen (annotiert) und eine Merkliste mit Notizen, nur lokal im Browser
* Tastaturbedienung (?), Oberfläche auf Deutsch und Englisch, auch auf dem Handy nutzbar
* Neue EBA-Releases erkennt ein wöchentlicher Workflow; die Parquet-Exporte hängen an den [GitHub Releases](https://github.com/Lazler/template-book/releases) ([Anleitung](docs/PARQUET.md))

* Architektur und Schema-Erkenntnisse: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md)
* Welche Releases und Bögen gebaut werden: [config/dpm.json](config/dpm.json)

## Aufbau

| Pfad | Zweck |
|---|---|
| `pipeline/export_mdb.py` | `.accdb` → Parquet (mdbtools + DuckDB) |
| `pipeline/build_site.py` | Parquet → JSON je Bogen (Layout, Datenpunkte mit Herkunft) und Verzeichnis |
| `pipeline/build_rules.py` | Regeln eines Bogens sammeln, zusammenfassen, Klartext erzeugen |
| `pipeline/rule_text.py` | Regelbaum (`OperationNode`) → deutscher Klartext |
| `pipeline/compact.py` | Kompaktes Dateiformat der Bögen und Datenpunkte (Gegenstück: `web/src/compact.ts`) |
| `pipeline/build_diff.py` | Vergleich zweier Releases (Zellen, Beschriftungen, Regeln) |
| `pipeline/check_releases.py` | Sucht auf der EBA-Seite nach einer neueren DPM-Datenbank |
| `pipeline/ci_build.py` | Download → Export → Build für alle Releases aus `config/dpm.json` |
| `pipeline/dpm_sql.py` | Ad-hoc-SQL auf einem Export, Beispiele in [docs/explore.sql](docs/explore.sql) |
| `web/` | Frontend (Vite + TypeScript, ohne Framework) |
| `.github/workflows/pages.yml` | Build und Deployment nach GitHub Pages |
| `.github/workflows/check-releases.yml` | Wöchentlich: neue EBA-Datenbank → Pull Request |
| `.github/workflows/parquet-release.yml` | Parquet-Export als GitHub-Release-Anhang |

## Lokal starten

```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/ci_build.py          # lädt die DPM-Datenbank, schreibt web/public/data
cd web && npm install && npm run dev
```

Tests: `python -m unittest discover -s tests`

## Neues Release oder weitere Bögen

Neue Datenbanken meldet der Workflow „Check for new EBA releases“ als Pull Request. Von Hand: in `config/dpm.json`
die Download-URL ersetzen, `frameworks` bzw. `all_frameworks_latest` anpassen. Der Workflow baut bei jedem Push auf
`main` neu.

## Mitmachen

Issues und Pull Requests sind willkommen: [CONTRIBUTING.md](CONTRIBUTING.md) · [Verhaltenskodex](CODE_OF_CONDUCT.md) · [Sicherheit](SECURITY.md)

## Daten, Lizenz und Haftung

Der **Code** steht unter der [MIT-Lizenz](LICENSE). Die **Daten und Texte** der EBA (DPM 2.0, Bezeichnungen, Definitionen,
Regeln) sind davon nicht erfasst; es gelten die Bedingungen der EBA. Dies ist **kein offizielles EBA-Produkt**, die Inhalte
(auch die Klartext-Regeln) sind maschinell erzeugt, ohne Gewähr und keine Melde- oder Rechtsberatung. Details: [NOTICE.md](NOTICE.md).
