import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from compact import decode, decode_dp_shard, encode, encode_dp_shard  # noqa: E402

REF = {"t": "ref", "table": "F_01.01", "row": "0010", "col": "0010", "sheet": None, "label": "Cash"}
OTHER = {"t": "ref", "table": "F_02.00", "row": None, "col": "0010", "sheet": None, "label": None,
         "vary": ["row"], "count": 3, "codes": {"row": ["0010", "0020"]}}
TPL = {
    "code": "F_01.01", "name": "Assets",
    "cells": {
        "0010|0010|": {"id": 1, "void": False, "excluded": False, "nullable": True, "sign": None, "rules": ["v1"],
                       "dp": {"v": 7, "m": "qCCB", "mFrom": "col", "d": [["qAFF", "eba_qFI:qx1", "row"], ["qCAA", "x:y", None]]}},
        "0020|0010|": {"id": 2, "void": True, "excluded": False, "nullable": False, "sign": "positive", "rules": [], "dp": None},
    },
    "rules": [
        {"code": "v1", "text": {"de": [REF, " muss gleich ", OTHER, " sein", "."], "en": [REF, " must equal ", OTHER, "."]},
         "notes": {"de": [], "en": []}},
        {"code": "v2", "text": {"de": [{"t": "iter", "axis": "row", "codes": ["1"], "labels": ["Cash"]}, {"t": "val", "v": "0"}],
                                "en": [{"t": "iter", "axis": "row", "codes": ["1"], "labels": ["Cash"]}, {"t": "val", "v": "0"}]}},
        {"code": "v3", "text": {"de": ["a", REF], "en": ["b"]}},  # different structure: kept as is
    ],
}


class CompactTest(unittest.TestCase):
    def test_template_roundtrip(self):
        e = json.loads(json.dumps(encode(TPL)))
        self.assertEqual(decode(e), TPL)
        self.assertEqual(e["L"], ["Cash"])
        self.assertNotIn("void", e["cells"]["0010|0010|"])
        self.assertIn("text", e["rules"][2])

    def test_decode_leaves_old_format(self):
        self.assertIs(decode(TPL), TPL)

    def test_dp_shard_roundtrip(self):
        sh = {"dict": {"dims": {}, "members": {}, "metrics": {}},
              "dps": {"7": {"m": "qCCB", "d": [["qAFF", "eba_qFI:qx1"]], "cells": [["F_01.01", "0010|0010|"]], "rules": ["v1"]}}}
        self.assertEqual(decode_dp_shard(json.loads(json.dumps(encode_dp_shard(sh)))), sh)


if __name__ == "__main__":
    unittest.main()
