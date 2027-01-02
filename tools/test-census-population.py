"""Offline regression tests for credential-safe public Census cache rows."""
import json
import unittest
from census_population import normalize_population_rows


class PopulationCacheTests(unittest.TestCase):
    def test_legacy_cache_and_numeric_normalization(self):
        rows = [["P1_001N", "state", "county", "tract"],
                ["0042", "09", "001", "010100"], ["0", "09", "003", "000100"]]
        self.assertEqual(normalize_population_rows(rows, "09"),
                         [rows[0], ["42", "09", "001", "010100"], rows[2]])

    def test_reordered_columns(self):
        rows = [["tract", "county", "P1_001N", "state"],
                ["010100", "001", "42", "09"]]
        normalized = normalize_population_rows(rows, "09")
        self.assertEqual(normalized[1], ["42", "09", "001", "010100"])
        self.assertEqual(normalize_population_rows(json.loads(json.dumps(normalized)), "09"),
                         normalized)

    def test_rejects_response_errors_and_unexpected_fields(self):
        header = ["P1_001N", "state", "county", "tract"]
        marker = "not-a-real-credential"
        for rows in ({"error": marker}, marker, [header],
                     [header + ["api_key"], ["42", "09", "001", "010100", marker]],
                     [header, [marker, "09", "001", "010100"]],
                     [header, ["42", "09", "001", marker]],
                     [header, ["42", "36", "001", "010100"]],
                     [header, ["9" * 40, "09", "001", "010100"]],
                     [header, ["42", "09", "001", "010100"], ["45", "09", "001", "010100"]]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                normalize_population_rows(rows, "09")


if __name__ == "__main__":
    unittest.main()
