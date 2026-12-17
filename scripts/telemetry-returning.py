#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Returning visitors from an export of the telemetry `batches` table (CSV).

    scripts/telemetry-returning.py export.csv

Needs the columns `id`, `session`, `visitor`, `seq` and `records` (events as JSON). Prints
visitor, session, return-day and watched-minute counts. Duplicate (session, seq) batches count
once; rows without a visitor id are counted apart. `id` is arrival ms * 1024 plus noise.
"""

import csv
import json
import sys
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

ID_SCALE = 1024
DAY_MS = 24 * 60 * 60 * 1000
TOP = 10


@dataclass
class Session:
    visitor: str
    first_ms: int
    watched_seconds: float = 0.0

    @property
    def day(self) -> int:
        return self.first_ms // DAY_MS


@dataclass
class Export:
    rows: int = 0
    anonymous_rows: int = 0
    anonymous_sessions: set[str] = field(default_factory=set)
    sessions: dict[str, Session] = field(default_factory=dict)


def watched_seconds(records: str) -> float:
    """The seconds the `watch` events of a batch's records add up to."""
    try:
        events = json.loads(records)
    except json.JSONDecodeError:
        return 0.0
    return sum(
        e["seconds"]
        for e in events
        if e.get("e") == "watch" and isinstance(e.get("seconds"), int | float)
    )


def read_export(lines) -> Export:
    """The export's rows, each (session, seq) once, sorted into visitors' sessions."""
    csv.field_size_limit(sys.maxsize)
    export = Export()
    seen: set[tuple[str, str]] = set()
    for row in csv.DictReader(lines):
        if row["seq"] and (row["session"], row["seq"]) in seen:
            continue
        seen.add((row["session"], row["seq"]))
        add_row(export, row)
    return export


def add_row(export: Export, row: dict[str, str]) -> None:
    export.rows += 1
    if not row["visitor"]:
        export.anonymous_rows += 1
        export.anonymous_sessions.add(row["session"])
        return
    ms = int(row["id"]) // ID_SCALE
    session = export.sessions.setdefault(row["session"], Session(row["visitor"], ms))
    session.first_ms = min(session.first_ms, ms)
    session.watched_seconds += watched_seconds(row["records"])


def by_visitor(export: Export) -> dict[str, list[Session]]:
    visitors: dict[str, list[Session]] = defaultdict(list)
    for session in export.sessions.values():
        visitors[session.visitor].append(session)
    return visitors


def histogram(title: str, counts: Counter[int], unit: str) -> list[str]:
    lines = [title]
    lines += [f"  {key:>3} {unit}: {counts[key]}" for key in sorted(counts)]
    return lines


def sessions_per_visitor(visitors: dict[str, list[Session]]) -> list[str]:
    counts = Counter(len(sessions) for sessions in visitors.values())
    return histogram("Sessions per visitor (visitors):", counts, "sessions")


def returning_visitors(visitors: dict[str, list[Session]]) -> int:
    return sum(
        1 for sessions in visitors.values() if len({s.day for s in sessions}) >= 2
    )


def days_since_first(visitors: dict[str, list[Session]]) -> list[str]:
    counts: Counter[int] = Counter()
    for sessions in visitors.values():
        first = min(s.day for s in sessions)
        counts.update(s.day - first for s in sessions)
    return histogram("Days since the visitor's first visit (sessions):", counts, "days")


def watched_minutes(visitors: dict[str, list[Session]]) -> list[str]:
    minutes = {
        visitor: sum(s.watched_seconds for s in sessions) / 60
        for visitor, sessions in visitors.items()
    }
    best = sorted(minutes.items(), key=lambda item: (-item[1], item[0]))[:TOP]
    lines = [
        f"Watched minutes by visitor (top {TOP}, total {sum(minutes.values()):.1f}):"
    ]
    return lines + [f"  {visitor}: {value:.1f}" for visitor, value in best]


def report(export: Export) -> list[str]:
    visitors = by_visitor(export)
    anonymous = f"{export.anonymous_rows} ({len(export.anonymous_sessions)} sessions)"
    lines = [
        f"Batches: {export.rows}, without a visitor id: {anonymous}",
        f"Visitors: {len(visitors)}, sessions with a visitor id: {len(export.sessions)}",
        f"Visitors with sessions on 2+ different days: {returning_visitors(visitors)}",
    ]
    if not visitors:
        return lines
    return [
        *lines,
        *sessions_per_visitor(visitors),
        *days_since_first(visitors),
        *watched_minutes(visitors),
    ]


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    with Path(argv[1]).open(newline="", encoding="utf-8") as lines:
        export = read_export(lines)
    print("\n".join(report(export)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
