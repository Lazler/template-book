import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
from build_diff import counts, diff_template  # noqa: E402


def tpl(cells, rules=(), rows=(("0010", "Total"),)):
    return {
        "code": "X_01.00",
        "axes": {"Y": [{"code": c, "label": l} for c, l in rows], "X": [{"code": "0010", "label": "Amount"}], "Z": []},
        "cells": {k: {"dp": {"v": v} if v else None, "void": False, "excluded": False} for k, v in cells.items()},
        "rules": [{"code": c, "expression": e, "severity": s, "active": a, "precondition": None} for c, e, s, a in rules],
    }


class DiffTest(unittest.TestCase):
    def test_cells_headers_rules(self):
        old = tpl({"0010|0010|": 1, "0020|0010|": 2}, [("v1", "{r0010} = {r0020}", "error", True), ("v2", "x", "error", True)],
                  rows=(("0010", "Total"), ("0020", "Part")))
        new = tpl({"0010|0010|": 1, "0030|0010|": 3}, [("v1", "{r0010}  =  {r0020}", "warning", True), ("v3", "y", "error", True)],
                  rows=(("0010", "Total assets"), ("0030", "New part")))
        d = diff_template(old, new)
        self.assertEqual(d["status"], "changed")
        self.assertEqual(d["cells"], {"0030|0010|": {"s": "added", "to": 3}})
        self.assertEqual([c["key"] for c in d["removedCells"]], ["0020|0010|"])
        self.assertEqual(d["rules"]["added"], ["v3"])
        self.assertEqual(d["rules"]["removed"], ["v2"])
        self.assertEqual(d["rules"]["changed"], [])          # whitespace only
        self.assertEqual(d["rules"]["severity"], ["v1"])
        self.assertEqual({(h["code"], h["s"]) for h in d["headers"]}, {("0010", "changed"), ("0030", "added"), ("0020", "removed")})
        self.assertEqual(counts(d)["removed"], 1)

    def test_same_datapoint_with_new_codes_is_unchanged(self):
        old = tpl({"0010|0010|": 7})
        new = tpl({"0010|0010|": 7})
        self.assertEqual(diff_template(old, new)["status"], "same")

    def test_meaning_change(self):
        d = diff_template(tpl({"0010|0010|": 7}), tpl({"0010|0010|": 8}))
        self.assertEqual(d["cells"]["0010|0010|"], {"s": "dp", "from": 7, "to": 8})


if __name__ == "__main__":
    unittest.main()
