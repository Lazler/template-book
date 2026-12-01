# template-book

All EBA reporting templates as one usable book. Source is the EBA DPM 2.0 database.
Browse FINREP and COREP templates, see every cell's data point (metric, dimensions, where each
coordinate comes from) and its validation rules in plain language – in English or German.

Die öffentliche DPM-2.0-Datenbank der EBA (MS Access) wird nach Parquet exportiert, mit DuckDB
aufbereitet und als statische Website (GitHub Pages) angezeigt: jeder Meldebogen als Tabelle,
Klick auf eine Zelle zeigt Datenpunkt, Dimensionen und Validierungsregeln im Klartext.

![F 01.01 mit Zellen-Panel](docs/screenshot-f0101.png)

![Wie eine Zelle ihre Bedeutung bekommt](docs/screenshot-datenmodell.png)

Stand: alle FINREP- und COREP-Bögen der Releases 3.4 bis 4.2, mit Erklärseite zum Datenmodell, Verzeichnis der Dimensionen und Metriken, globaler Suche (Strg K) inklusive Fachsuche nach Zellen, Startseite nach EBA-Themen mit angehefteten und zuletzt geöffneten Bögen, Tastaturbedienung (?), Oberfläche auf Deutsch und Englisch, Release-Vergleich, Regel-Explorer, Datenpunkt-Seiten und Hierarchien.

* Architektur und Schema-Erkenntnisse: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md)
* Welche Releases und Bögen gebaut werden: [config/dpm.json](config/dpm.json)

## Aufbau

| Pfad | Zweck |
|---|---|
| `pipeline/export_mdb.py` | `.accdb` → Parquet (mdbtools + DuckDB) |
| `pipeline/build_site.py` | Parquet → JSON je Bogen (Layout, Datenpunkte mit Herkunft) und Verzeichnis |
| `pipeline/build_rules.py` | Regeln eines Bogens sammeln, zusammenfassen, Klartext erzeugen |
| `pipeline/rule_text.py` | Regelbaum (`OperationNode`) → deutscher Klartext |
| `pipeline/build_diff.py` | Vergleich aufeinanderfolgender Releases (Zellen, Beschriftungen, Regeln) |
| `pipeline/ci_build.py` | Download → Export → Build für alle Releases aus `config/dpm.json` |
| `pipeline/dpm_sql.py` | Ad-hoc-SQL auf einem Export, Beispiele in [docs/explore.sql](docs/explore.sql) |
| `web/` | Frontend (Vite + TypeScript, ohne Framework) |
| `.github/workflows/pages.yml` | Build und Deployment nach GitHub Pages |

## Lokal starten

```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/ci_build.py          # lädt die DPM-Datenbank, schreibt web/public/data
cd web && npm install && npm run dev
```

Tests: `python -m unittest discover -s tests`

## Neues Release oder weitere Bögen

`config/dpm.json` ergänzen: neue Release-URL von der EBA-Seite oder weitere Rahmenwerke (z. B. `"AE"`).
Der Workflow baut bei jedem Push auf `main` neu.
