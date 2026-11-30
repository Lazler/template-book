# template-book

All EBA reporting templates as one usable book. Source is the EBA DPM 2.0 database.

Die öffentliche DPM-2.0-Datenbank der EBA (MS Access) wird nach Parquet exportiert, mit DuckDB
aufbereitet und als statische Website (GitHub Pages) angezeigt: jeder Meldebogen als Tabelle,
Klick auf eine Zelle zeigt Datenpunkt, Dimensionen und Validierungsregeln.

* Architektur und Schema-Erkenntnisse: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md)
* Export: `pipeline/export_mdb.py` (mdbtools → Parquet)
* Abfragen: `pipeline/dpm_sql.py` und [docs/explore.sql](docs/explore.sql)

```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/export_mdb.py "DPM2 Database_v 4_2_20251125.accdb" data/parquet/4.2
python pipeline/dpm_sql.py data/parquet/4.2 < docs/explore.sql
```
