"""Tests of scripts/telemetry-returning.py (run by tests/unit/telemetry-returning.bats)."""

import importlib.util
import io
import json
import unittest
from pathlib import Path

SCRIPT = Path(__file__).parents[2] / "scripts" / "telemetry-returning.py"
spec = importlib.util.spec_from_file_location("telemetry_returning", SCRIPT)
assert spec is not None and spec.loader is not None
returning = importlib.util.module_from_spec(spec)
spec.loader.exec_module(returning)

DAY = returning.DAY_MS
HEADER = "id,session,visitor,seq,records\n"


def row(
    session: str, visitor: str, day: int, seq: str = "0", watched: float = 0
) -> str:
    """One export row, arrived on `day` (days since 1970)."""
    records = json.dumps([{"t": 1, "e": "watch", "seconds": watched}])
    ident = (day * DAY + 1000) * returning.ID_SCALE
    return (
        f'{ident},{session},{visitor},{seq},"{records.replace(chr(34), chr(34) * 2)}"\n'
    )


def read(*rows: str):
    return returning.read_export(io.StringIO(HEADER + "".join(rows)))


class ReturningTest(unittest.TestCase):
    def test_sessions_per_visitor_and_returning_days(self):
        export = read(
            row("s1", "v1", 100),
            row("s2", "v1", 100),
            row("s3", "v2", 100),
            row("s4", "v2", 103),
        )
        visitors = returning.by_visitor(export)
        self.assertEqual({v: len(s) for v, s in visitors.items()}, {"v1": 2, "v2": 2})
        self.assertEqual(returning.returning_visitors(visitors), 1)

    def test_days_since_first_visit(self):
        visitors = returning.by_visitor(
            read(row("s1", "v", 100), row("s2", "v", 100), row("s3", "v", 102))
        )
        lines = returning.days_since_first(visitors)
        self.assertEqual(lines[1:], ["    0 days: 2", "    2 days: 1"])

    def test_batches_stored_twice_count_once(self):
        export = read(row("s1", "v", 100, "0", 60), row("s1", "v", 100, "0", 60))
        self.assertEqual(export.rows, 1)
        self.assertEqual(export.sessions["s1"].watched_seconds, 60)

    def test_watched_minutes_add_up_over_batches_and_sessions(self):
        export = read(
            row("s1", "v", 100, "0", 90),
            row("s1", "v", 100, "1", 30),
            row("s2", "v", 101, "0", 60),
        )
        lines = returning.watched_minutes(returning.by_visitor(export))
        self.assertEqual(
            lines, ["Watched minutes by visitor (top 10, total 3.0):", "  v: 3.0"]
        )

    def test_rows_without_a_visitor_are_counted_apart(self):
        export = read(row("s1", "", 100), row("s1", "", 100, "1"), row("s2", "v", 100))
        self.assertEqual(
            (export.anonymous_rows, len(export.anonymous_sessions)), (2, 1)
        )
        self.assertEqual(list(export.sessions), ["s2"])

    def test_report_of_an_export_without_visitors(self):
        lines = returning.report(read(row("s1", "", 100)))
        self.assertEqual(lines[0], "Batches: 1, without a visitor id: 1 (1 sessions)")
        self.assertEqual(len(lines), 3)

    def test_unreadable_records_watch_nothing(self):
        self.assertEqual(returning.watched_seconds("not json"), 0.0)


if __name__ == "__main__":
    unittest.main()
