#!/usr/bin/env python3
"""Build the static site data from an exported DPM release.

    python pipeline/build_site.py data/parquet/4.2 web/public/data                       # FINREP + COREP
    python pipeline/build_site.py data/parquet/4.2 web/public/data --frameworks FINREP
    python pipeline/build_site.py data/parquet/4.2 web/public/data --tables F_01.01 C_01.00

Writes under <out>/<release>/
    index.json                    frameworks, modules and templates (navigation)
    templates/<CODE>.json         layout, cells (data point + where each coordinate comes from), rules
    dictionary/dimensions.json    every dimension used by the built templates
    dictionary/metrics.json       every metric used by the built templates
    dictionary/dim/<code>.json    one dimension: domain, members, cells that use it
    dictionary/metric/<code>.json one metric: cells that use it
    dictionary/descriptions.json  EBA descriptions of members, dimensions, metrics and domains
    dictionary/hier/<domain>.json hierarchies and subsets (subcategories) of a domain
    rules.json                    every rule: code, type, severity, modules, templates, one-line text (de/en)
    dp/<NN>.json                  data points sharded by id % 100: metric, dimensions, cells, rules
    cells.json                    every cell with metric and member labels (business-term search)
and <out>/releases.json (all releases found in <out>).
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_rules import build_rules, prepare_rule_tables  # noqa: E402
from common import clean, flag, rows  # noqa: E402
from compact import encode, encode_dp_shard  # noqa: E402
from dpm_sql import connect  # noqa: E402

# order of frameworks in the navigation when all are built (others follow alphabetically)
FW_ORDER = ["FINREP", "COREP", "AE", "FP", "IF", "IRRBB", "ESG", "RES", "MREL", "PILLAR3", "SBP", "REM", "DORA"]
MAX_CELLS_PER_TEMPLATE_IN_DICT = 60   # cells listed per template on a dimension/metric page
MAX_KEY_VALUES = 400                  # allowed values listed for a key column


def write_json(path: Path, data, pretty: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1 if pretty else None,
                               separators=None if pretty else (",", ":")))


def prop_code(code: str | None, pid: int) -> str:
    """Dimensions/metrics are addressed by their code; fall back to the id if a code is missing."""
    return code or f"P{pid}"


# --------------------------------------------------------------------------- shared lookups

class Lookups:
    """Labels and codes of properties (dimensions, metrics) and items (members) for one release."""

    def __init__(self, con, rel: int):
        self.items: dict[int, dict] = {}
        for r in rows(con, """
            SELECT i.ItemID, trim(i.Name) AS label, ic.Code AS code, ic.Signature AS sig, c.Code AS domain
            FROM Item i
            LEFT JOIN ItemCategory ic ON ic.ItemID = i.ItemID AND valid_in(ic.StartReleaseID, ic.EndReleaseID, ?)
            LEFT JOIN Category c ON c.CategoryID = ic.CategoryID
        """, [rel]):
            self.items[r["ItemID"]] = r
        self.props: dict[int, dict] = {}
        for r in rows(con, """
            SELECT p.PropertyID, p.IsMetric, dt.Name AS datatype, p.PeriodType AS period, dom.Code AS domain
            FROM Property p
            LEFT JOIN DataType dt ON dt.DataTypeID = p.DataTypeID
            LEFT JOIN PropertyCategory pc ON pc.PropertyID = p.PropertyID AND valid_in(pc.StartReleaseID, pc.EndReleaseID, ?)
            LEFT JOIN Category dom ON dom.CategoryID = pc.CategoryID
        """, [rel]):
            self.props[r["PropertyID"]] = r

    def prop(self, pid: int) -> tuple[str, str | None]:
        it = self.items.get(pid, {})
        return prop_code(it.get("code"), pid), it.get("label")

    def member(self, iid: int) -> tuple[str, str | None]:
        it = self.items.get(iid, {})
        return it.get("sig") or it.get("code") or f"I{iid}", it.get("label")


# --------------------------------------------------------------------------- one template

class TemplateBuilder:
    def __init__(self, con, lk: Lookups, rel: int):
        self.con, self.lk, self.rel = con, lk, rel

    def context_pairs(self, context_ids: set[int]) -> dict[int, list[tuple[int, int]]]:
        if not context_ids:
            return {}
        out: dict[int, list[tuple[int, int]]] = defaultdict(list)
        for r in rows(self.con, "SELECT ContextID, PropertyID, ItemID FROM ContextComposition WHERE ContextID IN (SELECT unnest(?::INT[]))",
                      [sorted(context_ids)]):
            out[r["ContextID"]].append((r["PropertyID"], r["ItemID"]))
        return out

    def key_values(self, subcat_vid: int | None) -> list[dict]:
        if subcat_vid is None:
            return []
        vals = rows(self.con, """
            SELECT sci.ItemID, sci.ParentItemID, trim(coalesce(sci.Label, i.Name)) AS label
            FROM SubCategoryItem sci JOIN Item i USING (ItemID)
            WHERE sci.SubCategoryVID = ? ORDER BY sci."Order"
        """, [subcat_vid])
        return [{"code": self.lk.member(v["ItemID"])[0], "label": v["label"]} for v in vals[:MAX_KEY_VALUES]] + (
            [{"code": None, "label": f"… {len(vals) - MAX_KEY_VALUES} weitere"}] if len(vals) > MAX_KEY_VALUES else [])

    def build(self, tv: dict) -> dict:
        con, lk, vid = self.con, self.lk, tv["TableVID"]
        headers = rows(con, """
            SELECT h.Direction, tvh."Order", hv.Code, trim(hv.Label) AS Label, tvh.HeaderID, tvh.ParentHeaderID,
                   tvh.IsAbstract, h.IsKey, hv.PropertyID, hv.ContextID, hv.SubCategoryVID
            FROM TableVersionHeader tvh JOIN HeaderVersion hv USING (HeaderVID) JOIN Header h ON h.HeaderID = tvh.HeaderID
            WHERE tvh.TableVID = ?
        """, [vid])
        cells = rows(con, """
            SELECT c.CellID, c.RowID, c.ColumnID, c.SheetID, tvc.IsVoid, tvc.IsExcluded, tvc.IsNullable, tvc.Sign,
                   tvc.VariableVID, vv.VariableID, vv.PropertyID AS metric_pid, vv.ContextID
            FROM TableVersionCell tvc JOIN Cell c USING (CellID)
            LEFT JOIN VariableVersion vv ON vv.VariableVID = tvc.VariableVID
            WHERE tvc.TableVID = ?
        """, [vid])
        ctx = self.context_pairs({h["ContextID"] for h in headers if h["ContextID"]}
                                 | {c["ContextID"] for c in cells if c["ContextID"]}
                                 | ({tv["ContextID"]} if tv["ContextID"] else set()))

        # per-template dictionary so cells only carry codes
        dims: dict[str, str | None] = {}
        members: dict[str, str | None] = {}
        metrics: dict[str, dict] = {}

        def dim_member(pid: int, iid: int) -> tuple[str, str]:
            dc, dl = lk.prop(pid)
            mc, ml = lk.member(iid)
            dims[dc] = dl
            members[mc] = ml
            return dc, mc

        def metric(pid: int | None) -> str | None:
            if pid is None:
                return None
            code, label = lk.prop(pid)
            p = lk.props.get(pid, {})
            metrics[code] = {"label": label, "datatype": p.get("datatype"), "period": p.get("period")}
            return code

        # what each header (incl. its ancestors) and the table itself contribute to a cell's coordinate
        by_id = {h["HeaderID"]: h for h in headers}
        contrib: dict[int, dict] = {}
        for h in headers:
            pairs = [dim_member(p, i) for p, i in ctx.get(h["ContextID"], [])]
            mp = h["PropertyID"]
            is_metric = mp is not None and flag(lk.props.get(mp, {}).get("IsMetric"))
            contrib[h["HeaderID"]] = {"pairs": pairs, "metric": metric(mp) if is_metric and not flag(h["IsKey"]) else None}

        def lineage(hid: int | None) -> list[int]:
            out, seen = [], set()
            while hid is not None and hid in by_id and hid not in seen:
                out.append(hid)
                seen.add(hid)
                hid = by_id[hid]["ParentHeaderID"]
            return out

        table_pairs = {dim_member(p, i) for p, i in ctx.get(tv["ContextID"], [])} if tv["ContextID"] else set()
        table_metric = metric(tv["PropertyID"]) if tv["PropertyID"] and flag(lk.props.get(tv["PropertyID"], {}).get("IsMetric")) else None

        axes: dict[str, list] = {"X": [], "Y": [], "Z": []}
        for h in sorted(headers, key=lambda h: (h["Direction"], h["Order"] or 0)):
            entry = {
                "id": h["HeaderID"], "code": h["Code"], "label": h["Label"], "parent": h["ParentHeaderID"],
                "depth": len(lineage(h["HeaderID"])) - 1, "abstract": flag(h["IsAbstract"]), "key": flag(h["IsKey"]),
                "adds": [list(p) for p in contrib[h["HeaderID"]]["pairs"]],
                "metric": contrib[h["HeaderID"]]["metric"],
            }
            if entry["key"] and h["PropertyID"]:
                kc, kl = lk.prop(h["PropertyID"])
                kp = lk.props.get(h["PropertyID"], {})
                entry["keyProp"] = {"code": kc, "label": kl, "datatype": kp.get("datatype"), "domain": kp.get("domain"),
                                    "values": self.key_values(h["SubCategoryVID"])}
            axes[h["Direction"]].append(entry)

        code_of = {h["HeaderID"]: h["Code"] for h in headers}
        cell_out = {}
        rules, rules_by_cell = build_rules(con, vid, self.rel)
        for c in cells:
            key = "|".join(code_of.get(h, "") if h is not None else "" for h in (c["RowID"], c["ColumnID"], c["SheetID"]))
            dp = None
            if c["VariableVID"] is not None:
                sources = {"row": c["RowID"], "col": c["ColumnID"], "sheet": c["SheetID"]}
                lin = {axis: lineage(hid) for axis, hid in sources.items()}

                def source_of(pair) -> str | None:
                    for axis in ("row", "col", "sheet"):
                        if any(pair in contrib[h]["pairs"] for h in lin[axis]):
                            return axis
                    return "table" if pair in table_pairs else None

                mcode = metric(c["metric_pid"])
                msrc = next((axis for axis in ("row", "col", "sheet") if any(contrib[h]["metric"] == mcode for h in lin[axis])),
                            "table" if table_metric == mcode else None)
                d = []
                for p, i in sorted(ctx.get(c["ContextID"], []), key=lambda x: lk.prop(x[0])[0]):
                    pair = dim_member(p, i)
                    d.append([pair[0], pair[1], source_of(pair)])
                dp = {"v": c["VariableID"], "m": mcode, "mFrom": msrc, "d": d}
            cell_out[key] = {
                "id": c["CellID"], "void": flag(c["IsVoid"]), "excluded": flag(c["IsExcluded"]),
                "nullable": flag(c["IsNullable"]), "sign": c["Sign"], "dp": dp,
                "rules": sorted(rules_by_cell.get(c["CellID"], [])),
            }

        return {
            "code": tv["Code"], "name": clean(tv["Name"]),
            "description": clean(tv["Description"]) if clean(tv["Description"]) != clean(tv["Name"]) else None,
            "flags": {k: flag(tv[k]) for k in ("IsAbstract", "HasOpenColumns", "HasOpenRows", "HasOpenSheets", "IsNormalised", "IsFlat")},
            "modules": tv["modules"], "parent": tv["parent"], "children": tv["children"],
            "tableContext": {"metric": table_metric, "adds": [list(p) for p in sorted(table_pairs)]},
            "axes": axes,
            "dict": {"dims": dims, "members": members, "metrics": metrics},
            "cells": cell_out,
            "rules": rules,
        }


# --------------------------------------------------------------------------- template list

def list_templates(con, rel: int, frameworks: list[str] | None, codes: list[str] | None) -> list[dict]:
    tvs = rows(con, """
        SELECT tv.*, t.IsAbstract, t.HasOpenColumns, t.HasOpenRows, t.HasOpenSheets, t.IsNormalised, t.IsFlat
        FROM TableVersion tv JOIN "Table" t USING (TableID)
        WHERE valid_in(tv.StartReleaseID, tv.EndReleaseID, ?)
    """, [rel])
    mods = rows(con, """
        SELECT mvc.TableVID, f.Code AS framework, f.Name AS framework_name, mv.Code AS module, trim(mv.Name) AS module_name,
               mv.VersionNumber AS version, mv.FromReferenceDate AS "from", mv.ToReferenceDate AS "to"
        FROM ModuleVersionComposition mvc
        JOIN ModuleVersion mv USING (ModuleVID) JOIN Module m USING (ModuleID) JOIN Framework f USING (FrameworkID)
        WHERE valid_in(mv.StartReleaseID, mv.EndReleaseID, ?)
        ORDER BY mv.Code
    """, [rel])
    by_vid = defaultdict(list)
    for m in mods:
        by_vid[m.pop("TableVID")].append(m)
    code_by_tid = {t["TableID"]: t["Code"] for t in tvs}
    children = defaultdict(list)
    for t in tvs:
        if t["AbstractTableID"] in code_by_tid:
            children[t["AbstractTableID"]].append({"code": t["Code"], "name": clean(t["Name"])})
    out = []
    for t in tvs:
        t["modules"] = by_vid.get(t["TableVID"], [])
        t["parent"] = code_by_tid.get(t["AbstractTableID"])
        t["children"] = sorted(children.get(t["TableID"], []), key=lambda c: c["code"])
        if codes is not None:
            keep = t["Code"] in codes
        else:
            keep = any(frameworks == ["ALL"] or m["framework"] in frameworks for m in t["modules"])
        if keep:
            out.append(t)
    return sorted(out, key=lambda t: t["Code"])


# --------------------------------------------------------------------------- dictionary

MAX_HIERARCHIES_PER_DOMAIN = 80
MAX_ITEMS_PER_HIERARCHY = 400


def domain_hierarchies(con, lk: Lookups, category_id: int, rel: int) -> list[dict]:
    """Subcategories of a domain valid in the release: hierarchies (items with parents, +/- and =) and flat subsets."""
    items = rows(con, """
        SELECT sc.Code AS sc_code, trim(sc.Name) AS sc_name, trim(sc.Description) AS sc_desc, scv.SubCategoryVID AS vid,
               sci.ItemID, sci.ParentItemID, sci."Order" AS ord, trim(sci.Label) AS label, a.Symbol AS op, o.Symbol AS cmp
        FROM SubCategory sc
        JOIN SubCategoryVersion scv USING (SubCategoryID)
        JOIN SubCategoryItem sci USING (SubCategoryVID)
        LEFT JOIN Operator a ON a.OperatorID = sci.ArithmeticOperatorID
        LEFT JOIN Operator o ON o.OperatorID = sci.ComparisonOperatorID
        WHERE sc.CategoryID = ? AND valid_in(scv.StartReleaseID, scv.EndReleaseID, ?)
        ORDER BY scv.SubCategoryVID, sci."Order"
    """, [category_id, rel])
    by_vid: dict[int, dict] = {}
    for r in items:
        hcur = by_vid.setdefault(r["vid"], {"code": r["sc_code"], "name": r["sc_name"], "description": r["sc_desc"], "items": []})
        if len(hcur["items"]) >= MAX_ITEMS_PER_HIERARCHY:
            continue
        code, label = lk.member(r["ItemID"])
        hcur["items"].append({
            "code": code, "label": r["label"] or label,
            "parent": lk.member(r["ParentItemID"])[0] if r["ParentItemID"] else None,
            "op": r["op"], "cmp": r["cmp"],
        })
    out = list(by_vid.values())
    for hcur in out:
        hcur["tree"] = any(i["parent"] for i in hcur["items"])
    # real hierarchies first, larger ones first
    out.sort(key=lambda x: (not x["tree"], -len(x["items"]), x["code"] or ""))
    return out[:MAX_HIERARCHIES_PER_DOMAIN]


def build_dictionary(con, lk: Lookups, rel: int, usage, out: Path, frameworks_of: dict[str, list[str]], names: dict[str, str]) -> dict:
    """usage[kind][code] = {"templates": {tcode: [[cellkey, member|None], ...]}, "members": Counter, "pid": int}"""
    descr = {"members": {}, "dims": {}, "metrics": {}, "domains": {}}
    item_desc = {r["ItemID"]: r["d"] for r in rows(con, "SELECT ItemID, trim(Description) AS d FROM Item WHERE nullif(trim(Description), '') IS NOT NULL")}
    domains = {r["Code"]: r for r in rows(con, "SELECT CategoryID, Code, trim(Name) AS Name, trim(Description) AS Description FROM Category")}
    for c, d in domains.items():
        if d["Description"]:
            descr["domains"][c] = d["Description"]

    def usage_list(u) -> list[dict]:
        return sorted(({
            "template": t, "name": names.get(t), "frameworks": frameworks_of.get(t, []), "count": len(cells),
            "cells": cells[:MAX_CELLS_PER_TEMPLATE_IN_DICT],
        } for t, cells in u["templates"].items()), key=lambda x: x["template"])

    dim_index = []
    hier_cache: dict[int, list] = {}
    for code, u in sorted(usage["dim"].items()):
        pid = u["pid"]
        label = lk.prop(pid)[1]
        dom_code = lk.props.get(pid, {}).get("domain")
        dom = domains.get(dom_code)
        mem_rows = rows(con, """
            SELECT ic.ItemID FROM ItemCategory ic
            WHERE ic.CategoryID = ? AND valid_in(ic.StartReleaseID, ic.EndReleaseID, ?)
        """, [dom["CategoryID"], rel]) if dom else []
        all_members = {lk.member(r["ItemID"])[0]: r["ItemID"] for r in mem_rows}
        for mcode in u["members"]:  # members used but not (any more) in the domain list
            all_members.setdefault(mcode, None)
        member_list = []
        for mcode, iid in all_members.items():
            label_m = lk.member(iid)[1] if iid else None
            if iid and iid in item_desc:
                descr["members"][mcode] = item_desc[iid]
            member_list.append({"code": mcode, "label": label_m, "used": u["members"].get(mcode, 0)})
        member_list.sort(key=lambda m: (-m["used"], m["label"] or ""))
        if pid in item_desc:
            descr["dims"][code] = item_desc[pid]
        n_cells = sum(len(c) for c in u["templates"].values())
        if dom and dom["CategoryID"] not in hier_cache:  # once per domain: dictionary/hier/<domain>.json
            hier_cache[dom["CategoryID"]] = domain_hierarchies(con, lk, dom["CategoryID"], rel)
            write_json(out / "hier" / f"{dom_code}.json", hier_cache[dom["CategoryID"]])
        write_json(out / "dim" / f"{code}.json", {
            "code": code, "label": label, "description": item_desc.get(pid),
            "domain": {"code": dom_code, "label": dom["Name"] if dom else None, "description": dom["Description"] if dom else None},
            "members": member_list, "usage": usage_list(u),
            "hierarchies": len(hier_cache.get(dom["CategoryID"], [])) if dom else 0,
        })
        fws = sorted({f for t in u["templates"] for f in frameworks_of.get(t, [])})
        dim_index.append({"code": code, "label": label, "domain": dom_code, "domainLabel": dom["Name"] if dom else None,
                          "domainSize": len(all_members), "usedMembers": len(u["members"]),
                          "templates": len(u["templates"]), "cells": n_cells, "frameworks": fws})
    write_json(out / "dimensions.json", dim_index)

    met_index = []
    for code, u in sorted(usage["metric"].items()):
        pid = u["pid"]
        p = lk.props.get(pid, {})
        if pid in item_desc:
            descr["metrics"][code] = item_desc[pid]
        write_json(out / "metric" / f"{code}.json", {
            "code": code, "label": lk.prop(pid)[1], "description": item_desc.get(pid),
            "datatype": p.get("datatype"), "period": p.get("period"), "usage": usage_list(u),
        })
        met_index.append({"code": code, "label": lk.prop(pid)[1], "datatype": p.get("datatype"), "period": p.get("period"),
                          "templates": len(u["templates"]), "cells": sum(len(c) for c in u["templates"].values()),
                          "frameworks": sorted({f for t in u["templates"] for f in frameworks_of.get(t, [])})})
    write_json(out / "metrics.json", met_index)
    write_json(out / "descriptions.json", descr)
    return {"dimensions": len(dim_index), "metrics": len(met_index)}


# --------------------------------------------------------------------------- rule index and data points

AXIS_WORD = {"de": {"row": "Zeile", "col": "Spalte", "sheet": "Blatt"}, "en": {"row": "row", "col": "column", "sheet": "sheet"}}
DP_SHARDS = 100


def plain_text(segs: list, lang: str, limit: int = 220) -> str:
    """One-line text of a rule (for lists); the full segments stay in the template files."""
    parts = []
    for s in segs:
        if isinstance(s, str):
            parts.append(s)
        elif s["t"] == "ref":
            parts.append(s.get("label") or ", ".join(x for x in (s["table"].replace("_", " "), s.get("row") and "r" + s["row"], s.get("col") and "c" + s["col"]) if x))
        elif s["t"] in ("item", "dim"):
            parts.append(s.get("label") or s.get("code") or "")
        elif s["t"] == "val":
            parts.append(s["v"])
        elif s["t"] == "iter":
            codes = s["codes"]
            prefix = {"row": "r", "col": "c", "sheet": "s"}[s["axis"]]
            parts.append(f"{AXIS_WORD[lang][s['axis']]} " + ", ".join(prefix + c for c in codes[:3]) + (" …" if len(codes) > 3 else ""))
    text = " ".join("".join(parts).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def rule_tables(rule: dict) -> list[str]:
    segs = rule["text"]["de"] if isinstance(rule["text"], dict) else rule["text"]
    return sorted({s["table"] for s in segs if isinstance(s, dict) and s.get("t") == "ref" and s.get("table")})


# --------------------------------------------------------------------------- main

def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("parquet_dir", type=Path)
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("--frameworks", nargs="+", default=["FINREP", "COREP"], help="framework codes, or ALL")
    ap.add_argument("--tables", nargs="+", help="only these templates (overrides --frameworks)")
    ap.add_argument("--release", help="release code to build, e.g. 4.1 (default: the database's current release)")
    args = ap.parse_args()

    con = connect(args.parquet_dir)
    prepare_rule_tables(con)
    current = rows(con, "SELECT Code FROM Release WHERE IsCurrent <> 0")[0]["Code"]
    found = rows(con, "SELECT ReleaseID, Code, Date, Status FROM Release WHERE Code = ?", [args.release or current])
    if not found:
        known = [r["Code"] for r in rows(con, "SELECT Code FROM Release ORDER BY ReleaseID")]
        raise SystemExit(f"release {args.release} not in this database (has {', '.join(known)})")
    release = found[0]
    rel, rel_code = release["ReleaseID"], release["Code"]
    out = args.out_dir / rel_code
    lk = Lookups(con, rel)
    builder = TemplateBuilder(con, lk, rel)

    templates = list_templates(con, rel, args.frameworks, args.tables)
    usage = {"dim": defaultdict(lambda: {"templates": defaultdict(list), "members": Counter(), "pid": None}),
             "metric": defaultdict(lambda: {"templates": defaultdict(list), "members": Counter(), "pid": None})}
    pid_of = {}  # code -> PropertyID
    for pid in lk.props:
        pid_of.setdefault(lk.prop(pid)[0], pid)

    # navigation is limited to the selected frameworks (a template can also sit in modules of others)
    fw_sel = None if args.tables or args.frameworks == ["ALL"] else args.frameworks
    in_scope = (lambda m: m["framework"] in fw_sel) if fw_sel else (lambda m: True)
    index, frameworks_of, names = [], {}, {}
    # global search: header labels, members, rule codes (written to search.json)
    s_headers: list = []
    s_members: dict[str, list] = {}
    s_rules: dict[str, set] = defaultdict(set)
    rules_idx: dict[str, dict] = {}
    # cell search: every cell with its metric and members (indices into shared label lists)
    c_tpl: dict[str, int] = {}
    c_met: dict[str, int] = {}
    c_mem: dict[str, int] = {}
    c_cells: list = []
    dps: dict[int, dict] = {}
    labels = {"dims": {}, "members": {}, "metrics": {}}
    for n, tv in enumerate(templates, 1):
        t = builder.build(tv)
        write_json(out / "templates" / f"{t['code']}.json", encode(t))
        for axis, letter in (("Y", "r"), ("X", "c"), ("Z", "s")):
            for hd in t["axes"][axis]:
                if hd["label"]:
                    s_headers.append([t["code"], letter, hd["code"], hd["label"]])
        for r in t["rules"]:
            for code in [r["code"], *r["aliases"]]:
                s_rules[code].add(t["code"])
            if r["code"] not in rules_idx:
                rules_idx[r["code"]] = {
                    "code": r["code"], "aliases": r["aliases"], "type": r["type"], "source": r["source"],
                    "severity": r["severity"], "active": r["active"],
                    "modules": sorted({sc["module"] for sc in r["scopes"]}),
                    "tables": rule_tables(r),
                    "plain": {lang: plain_text(r["text"][lang], lang) for lang in r["text"]},
                    **({"desc": r["description"]} if r.get("description") else {}),
                }
        for kind in ("dims", "members", "metrics"):
            labels[kind].update(t["dict"][kind])
        for key, cell in t["cells"].items():
            dp = cell["dp"]
            if not dp:
                continue
            ti = c_tpl.setdefault(t["code"], len(c_tpl))
            mi = c_met.setdefault(dp["m"], len(c_met)) if dp["m"] else -1
            c_cells.append([ti, key, mi, [c_mem.setdefault(m, len(c_mem)) for _, m, _ in dp["d"]]])
            e = dps.setdefault(dp["v"], {"m": dp["m"], "d": [[d, m] for d, m, _ in dp["d"]], "cells": [], "rules": set()})
            e["cells"].append([t["code"], key])
            e["rules"].update(cell["rules"])
        for cell in t["cells"].values():
            for dcode, mcode, _src in (cell["dp"] or {}).get("d", []):
                if mcode not in s_members:
                    s_members[mcode] = [mcode, t["dict"]["members"].get(mcode), dcode]
        fws = [f for f in (fw_sel or sorted({m["framework"] for m in t["modules"]})) if any(m["framework"] == f for m in t["modules"])]
        frameworks_of[t["code"]], names[t["code"]] = fws, t["name"]
        for key, cell in t["cells"].items():
            dp = cell["dp"]
            if not dp:
                continue
            if dp["m"]:
                u = usage["metric"][dp["m"]]
                u["pid"] = pid_of.get(dp["m"])
                u["templates"][t["code"]].append([key, None])
            for dcode, mcode, _src in dp["d"]:
                u = usage["dim"][dcode]
                u["pid"] = pid_of.get(dcode)
                u["templates"][t["code"]].append([key, mcode])
                u["members"][mcode] += 1
        index.append({
            "code": t["code"], "name": t["name"], "frameworks": fws, "modules": sorted({m["module"] for m in t["modules"] if in_scope(m)}),
            "parent": t["parent"], "abstract": t["flags"]["IsAbstract"],
            "open": [a for a, k in (("rows", "HasOpenRows"), ("cols", "HasOpenColumns"), ("sheets", "HasOpenSheets")) if t["flags"][k]],
            "cells": len(t["cells"]), "rules": len(t["rules"]),
        })
        incomplete = sum(not r["complete"] for r in t["rules"])
        print(f"[{n}/{len(templates)}] {t['code']}: {len(t['cells'])} cells, {len(t['rules'])} rules"
              + (f" ({incomplete} without full text)" if incomplete else ""), flush=True)

    # drop helper entries without a resolvable property (should not happen)
    for kind in usage:
        for code in [c for c, u in usage[kind].items() if u["pid"] is None]:
            print(f"warning: no property for {kind} {code}", file=sys.stderr)
            del usage[kind][code]
    stats = build_dictionary(con, lk, rel, usage, out / "dictionary", frameworks_of, names)
    # rules.json: every rule of the built templates, without the full text (that stays in the template files)
    write_json(out / "rules.json", sorted(rules_idx.values(), key=lambda r: r["code"]))
    # data points, sharded by id: metric, dimensions, all cells and the rules that check them
    shards: dict[int, dict] = defaultdict(lambda: {"dict": {"dims": {}, "members": {}, "metrics": {}}, "dps": {}})
    for v, e in dps.items():
        sh = shards[v % DP_SHARDS]
        sh["dps"][str(v)] = {"m": e["m"], "d": e["d"], "cells": e["cells"], "rules": sorted(e["rules"])}
        if e["m"]:
            sh["dict"]["metrics"][e["m"]] = (labels["metrics"].get(e["m"]) or {}).get("label")
        for d, m in e["d"]:
            sh["dict"]["dims"][d] = labels["dims"].get(d)
            sh["dict"]["members"][m] = labels["members"].get(m)
    for i, sh in shards.items():
        write_json(out / "dp" / f"{i:02d}.json", encode_dp_shard(sh))
    stats["rules"] = len(rules_idx)
    stats["datapoints"] = len(dps)
    # cells.json: lets the search find cells by business terms spread over metric and members
    write_json(out / "cells.json", {
        "t": list(c_tpl), "m": [(labels["metrics"].get(c) or {}).get("label") or c for c in c_met], "e": [labels["members"].get(c) or c for c in c_mem],
        "c": c_cells,
    })
    write_json(out / "search.json", {
        "h": s_headers,
        "m": sorted(s_members.values()),
        "r": sorted([code, sorted(ts)] for code, ts in s_rules.items()),
    })

    # EBA template groups (TableGroup), limited to the built templates
    built = {t["code"] for t in index}
    code_by_tid = {r["TableID"]: r["Code"] for r in rows(con, "SELECT TableID, Code FROM TableVersion WHERE valid_in(StartReleaseID, EndReleaseID, ?)", [rel])}
    groups = []
    for g in rows(con, """
        SELECT g.TableGroupID, g.ParentTableGroupID, g.Code, trim(g.Name) AS Name, list(c.TableID ORDER BY c."Order") AS tids
        FROM TableGroup g JOIN TableGroupComposition c ON c.TableGroupID = g.TableGroupID AND valid_in(c.StartReleaseID, c.EndReleaseID, ?)
        WHERE valid_in(g.StartReleaseID, g.EndReleaseID, ?)
        GROUP BY ALL ORDER BY g.Code
    """, [rel, rel]):
        members = [code_by_tid[tid] for tid in g["tids"] if code_by_tid.get(tid) in built]
        if members:
            groups.append({"code": g["Code"], "name": g["Name"], "templates": list(dict.fromkeys(members))})

    modules = {}
    for tv in templates:
        for m in tv["modules"]:
            if in_scope(m):
                modules[m["module"]] = {k: m[k] for k in ("framework", "framework_name", "module", "module_name", "version", "from", "to")}
    present = {m["framework"] for m in modules.values()}
    fw_order = [f for f in fw_sel if f in present] if fw_sel else sorted(present, key=lambda f: (FW_ORDER.index(f) if f in FW_ORDER else len(FW_ORDER), f))
    write_json(out / "index.json", {
        "release": rel_code, "date": release["Date"], "status": release["Status"],
        "frameworks": fw_order,
        "modules": sorted(modules.values(), key=lambda m: (fw_order.index(m["framework"]), m["module"])),
        "templates": index, "groups": groups, **stats,
    }, pretty=True)
    # releases.json: every built release with date, status and first reference date of its modules
    infos = []
    for p in args.out_dir.iterdir():
        if (p / "index.json").exists():
            ix = json.loads((p / "index.json").read_text())
            # "9999-12-31" marks modules without a known start; ignore such placeholders
            froms = sorted(m["from"] for m in ix.get("modules", []) if m.get("from") and m["from"] < "9000")
            infos.append({"code": ix["release"], "date": ix["date"], "status": ix["status"], "from": froms[-1] if froms else None})
    infos.sort(key=lambda r: [int(x) if x.isdigit() else x for x in r["code"].split(".")])
    codes = [r["code"] for r in infos]
    write_json(args.out_dir / "releases.json", {"current": current if current in codes else rel_code, "releases": infos}, pretty=True)
    print(f"{len(index)} templates, {stats['dimensions']} dimensions, {stats['metrics']} metrics")
    return 0


if __name__ == "__main__":
    sys.exit(main())
