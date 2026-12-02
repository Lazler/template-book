# DPM-2.0-Datenbank als Parquet

Die EBA veröffentlicht das DPM-2.0-Datenwörterbuch als Microsoft-Access-Datei (mehrere hundert MB). template-book
exportiert jede Tabelle mit `pipeline/export_mdb.py` nach Parquet (mdbtools → DuckDB → Parquet, zstd). Die
Dateien lassen sich direkt mit DuckDB, pandas, Polars oder Spark lesen – ohne Access und ohne Windows.

**Inhalt von `dpm-<code>-parquet.zip`:** eine Datei je Access-Tabelle (`Release.parquet`, `TableVersion.parquet`,
`VariableVersion.parquet`, …) mit den Original-Tabellen- und Spaltennamen. Eine Datenbank enthält alle Releases
seit 3.4: Zeilen sind über `StartReleaseID` (inklusiv) und `EndReleaseID` (exklusiv, `NULL` = noch gültig)
versioniert.

Quelle: [EBA Reporting frameworks](https://www.eba.europa.eu/risk-and-data-analysis/reporting-frameworks).
Es sind die unveränderten EBA-Daten in einem anderen Dateiformat, keine offizielle Veröffentlichung der EBA.

## Schnellstart mit DuckDB

```bash
unzip dpm-4.3-parquet.zip -d dpm
duckdb -c "SELECT ReleaseID, Code, Date, Status FROM 'dpm/Release.parquet' ORDER BY ReleaseID"
```

Das beigefügte `dpm_sql.py` legt jede Datei als View unter ihrem Tabellennamen an und ergänzt drei Makros
(`current_release()`, `valid_in(start, ende, release)`, `tvid('F_01.01')`):

```bash
pip install duckdb
python dpm_sql.py dpm -c "SELECT Code, Name FROM TableVersion WHERE valid_in(StartReleaseID, EndReleaseID, current_release()) AND Code LIKE 'F_18%'"
python dpm_sql.py dpm --db dpm.duckdb     # dauerhafte Datenbank für die duckdb-CLI oder DBeaver
```

## Beispielabfragen

Bögen eines Rahmenwerks im aktuellen Release:

```sql
SELECT DISTINCT f.Code AS framework, tv.Code, tv.Name
FROM ModuleVersionComposition mvc
JOIN ModuleVersion mv USING (ModuleVID) JOIN Module m USING (ModuleID) JOIN Framework f USING (FrameworkID)
JOIN TableVersion tv USING (TableVID)
WHERE f.Code = 'FINREP' AND valid_in(mv.StartReleaseID, mv.EndReleaseID, current_release())
ORDER BY tv.Code;
```

Datenpunkte eines Bogens (Zelle → Datenpunkt-ID):

```sql
SELECT tvc.CellCode, vv.VariableID, tvc.IsVoid
FROM TableVersionCell tvc JOIN VariableVersion vv USING (VariableVID)
WHERE tvc.TableVID = tvid('F_01.01');
```

Validierungsregeln mit Ausdruck:

```sql
SELECT o.Code, ov.Expression
FROM OperationVersion ov JOIN Operation o USING (OperationID)
WHERE valid_in(ov.StartReleaseID, ov.EndReleaseID, current_release()) AND o.Code LIKE 'v0052%';
```

Weitere Abfragen entlang eines Bogens: [docs/explore.sql](https://github.com/Lazler/template-book/blob/main/docs/explore.sql).
