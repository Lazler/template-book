import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
from check_releases import database_links, framework_pages, page_version  # noqa: E402

INDEX = """
<a href="/risk-analysis-and-data/reporting-frameworks/reporting-framework-3.4">3.4</a>
<a href="/risk-and-data-analysis/reporting-frameworks/reporting-framework-42">4.2</a>
<a href="/risk-and-data-analysis/reporting/reporting-frameworks/reporting-framework-210">2.10</a>
<a href="https://www.eba.europa.eu/risk-and-data-analysis/reporting/reporting-frameworks/reporting-framework-43">4.3</a>
"""
PAGE = """
<a href="https://www.eba.europa.eu/sites/default/files/2025-11/d6/DPM2%20Database_v%204_2_20251125.zip">old</a>
<a href="https://www.eba.europa.eu/sites/default/files/2026-02/ad/DPM2 Database_v_4_2_1.zip">patch</a>
<a href="https://example.blob.core.windows.net/files/Reporting%20framework%204.3/DPM2%20Database_v%204_3.zip">4.3</a>
<a href="https://www.eba.europa.eu/sites/default/files/2026-02/29/DPM 2.0 and DPM_XL Technical Documentation.zip">docs</a>
"""


class CheckReleasesTest(unittest.TestCase):
    def test_page_version(self):
        self.assertEqual(page_version("3.4"), (3, 4))
        self.assertEqual(page_version("42"), (4, 2))
        self.assertEqual(page_version("210"), (2, 10))

    def test_newest_pages_first(self):
        pages = framework_pages(INDEX)
        self.assertTrue(pages[0].endswith("reporting-framework-43"))
        self.assertTrue(pages[1].endswith("reporting-framework-42"))

    def test_database_links(self):
        links = {d["code"]: d for d in database_links(PAGE)}
        self.assertEqual(set(links), {"4.2", "4.2.1", "4.3"})   # documentation zip is ignored
        self.assertEqual(links["4.2"]["month"], "2025-11")          # date suffix is not a patch number
        self.assertEqual(max(links.values(), key=lambda d: (d["version"], d["month"]))["code"], "4.3")
        self.assertIn("%20", links["4.2.1"]["url"])                # spaces are encoded


if __name__ == "__main__":
    unittest.main()
