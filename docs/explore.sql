-- Exploring the DPM 2.0 model along one template (F_01.01, FINREP balance sheet assets).
--   python pipeline/dpm_sql.py data/parquet/4.2 < docs/explore.sql
--
-- Conventions observed in release 4.2:
--   * Table codes use underscores: 'F_01.01', 'C_01.00'.
--   * Everything versioned has StartReleaseID (inclusive) / EndReleaseID (exclusive, NULL = still valid).
--   * Access booleans are 0 / -1.

-- 1. Releases ----------------------------------------------------------------
SELECT ReleaseID, Code, Date, IsCurrent, Status FROM Release ORDER BY ReleaseID;

-- 2. Which modules (reporting packages) contain the template? -----------------
SELECT f.Code AS framework, mv.Code AS module, mv.VersionNumber, mv.FromReferenceDate, mv.ToReferenceDate
FROM ModuleVersionComposition mvc
JOIN ModuleVersion mv USING (ModuleVID)
JOIN Module m USING (ModuleID)
JOIN Framework f USING (FrameworkID)
WHERE mvc.TableVID = tvid('F_01.01');

-- 3. Table version + layout flags ---------------------------------------------
SELECT tv.TableVID, tv.Code, tv.Name, t.IsAbstract, t.HasOpenRows, t.HasOpenColumns, t.HasOpenSheets, t.IsNormalised, t.IsFlat
FROM TableVersion tv JOIN "Table" t USING (TableID)
WHERE tv.TableVID = tvid('F_01.01');

-- 4. Headers = row / column / sheet axes (Direction Y / X / Z). ---------------
--    Hierarchy via ParentHeaderID, sort via "Order". Label is the template text.
SELECT h.Direction, tvh."Order", hv.Code, hv.Label, tvh.HeaderID, tvh.ParentHeaderID, tvh.ParentFirst, tvh.IsAbstract, h.IsKey,
       hv.PropertyID, hv.ContextID
FROM TableVersionHeader tvh
JOIN HeaderVersion hv USING (HeaderVID)
JOIN Header h ON h.HeaderID = tvh.HeaderID
WHERE tvh.TableVID = tvid('F_01.01')
ORDER BY h.Direction, tvh."Order";

-- 5. Cells: Cell(ColumnID/RowID/SheetID point to HeaderIDs) + version attributes
SELECT tvc.CellCode, c.CellID, c.RowID, c.ColumnID, c.SheetID, tvc.IsVoid, tvc.IsExcluded, tvc.IsNullable, tvc.Sign, tvc.VariableVID
FROM TableVersionCell tvc JOIN Cell c USING (CellID)
WHERE tvc.TableVID = tvid('F_01.01')
ORDER BY c.RowID, c.ColumnID
LIMIT 10;

-- 6. Data point of one cell: variable -> metric (Property) + context (dimension/member pairs)
WITH cell AS (
    SELECT tvc.VariableVID FROM TableVersionCell tvc
    WHERE tvc.TableVID = tvid('F_01.01') AND tvc.CellCode = '{F_01.01, r0020, c0010}'
)
SELECT 'metric' AS role, ic.Signature AS code, i.Name AS label, dt.Name AS datatype, p.PeriodType
FROM cell JOIN VariableVersion vv USING (VariableVID)
JOIN Property p ON p.PropertyID = vv.PropertyID
JOIN Item i ON i.ItemID = vv.PropertyID
LEFT JOIN ItemCategory ic ON ic.ItemID = vv.PropertyID AND ic.EndReleaseID IS NULL
LEFT JOIN DataType dt ON dt.DataTypeID = p.DataTypeID
UNION ALL
SELECT 'dimension', pc.Signature || ' = ' || mc.Signature, pi.Name || ' = ' || mi.Name, NULL, NULL
FROM cell JOIN VariableVersion vv USING (VariableVID)
JOIN ContextComposition cc ON cc.ContextID = vv.ContextID
JOIN Item pi ON pi.ItemID = cc.PropertyID
JOIN Item mi ON mi.ItemID = cc.ItemID
LEFT JOIN ItemCategory pc ON pc.ItemID = cc.PropertyID AND pc.EndReleaseID IS NULL
LEFT JOIN ItemCategory mc ON mc.ItemID = cc.ItemID AND mc.EndReleaseID IS NULL;

-- 7. Validation rules touching that cell (valid in the current release) -------
--    Cell -> OperandReferenceLocation -> OperandReference -> OperationNode -> OperationVersion
SELECT DISTINCT op.Code, op.Type, op.Source, os.Severity, ov.Expression
FROM OperandReferenceLocation orl
JOIN OperandReference r USING (OperandReferenceID)
JOIN OperationNode n USING (NodeID)
JOIN OperationVersion ov ON ov.OperationVID = n.OperationVID
JOIN Operation op USING (OperationID)
LEFT JOIN OperationScope os ON os.OperationVID = ov.OperationVID AND os.IsActive <> 0
WHERE orl.CellID = (SELECT CellID FROM TableVersionCell WHERE TableVID = tvid('F_01.01') AND CellCode = '{F_01.01, r0020, c0010}')
  AND valid_in(ov.StartReleaseID, ov.EndReleaseID, current_release())
ORDER BY op.Code;

-- 8. A rule as a tree (basis for plain-language rendering) ---------------------
SELECT n.NodeID, n.ParentNodeID, o.Name AS operator, o.Symbol, a.Name AS argument, n.Scalar,
       r.OperandReference, l."Table", l.Row, l."Column", l.Sheet
FROM OperationNode n
JOIN OperationVersion ov USING (OperationVID)
JOIN Operation op USING (OperationID)
LEFT JOIN Operator o USING (OperatorID)
LEFT JOIN OperatorArgument a USING (ArgumentID)
LEFT JOIN OperandReference r USING (NodeID)
LEFT JOIN OperandReferenceLocation l USING (OperandReferenceID)
WHERE op.Code = 'v0763_m' AND valid_in(ov.StartReleaseID, ov.EndReleaseID, current_release())
ORDER BY n.NodeID;

-- 9. Size of the whole model in the current release ----------------------------
SELECT op.Type, op.Source, count(*) AS rules
FROM OperationVersion ov JOIN Operation op USING (OperationID)
WHERE valid_in(ov.StartReleaseID, ov.EndReleaseID, current_release())
GROUP BY ALL ORDER BY rules DESC;
