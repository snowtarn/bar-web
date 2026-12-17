import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "./timeline.ts";
import { table, watchedBy } from "./watched.ts";

const HEADER = "session,page,os,records";

// One CSV row of a batch of `watch` events ({t, seconds, video?}).
function row(os: string, events: object[], session = "s1"): string {
  const records = events.map((e) => ({ e: "watch", ...e }));
  return `${session},watch,${os},"${JSON.stringify(records).replaceAll('"', '""')}"`;
}

const totalsOf = (by: string, ...rows: string[]) =>
  watchedBy(parseCsv([HEADER, ...rows].join("\n")), by);

test("wall-clock and video seconds are added up by group", () => {
  const totals = totalsOf(
    "os",
    row("ios", [{ t: 1, seconds: 60, video: 240 }]),
    row("linux", [{ t: 2, seconds: 30, video: 30 }], "s2"),
  );
  assert.equal(totals.get("ios")?.videoSeconds, 240);
  assert.equal(totals.get("linux")?.wallSeconds, 30);
});

test("a batch sent twice counts once", () => {
  const sent = row("ios", [{ t: 1, seconds: 60, video: 60 }]);
  assert.equal(totalsOf("os", sent, sent).get("ios")?.wallSeconds, 60);
});

test("an event without video counts as wall-clock only", () => {
  const total = totalsOf("os", row("ios", [{ t: 1, seconds: 60 }])).get("ios");
  assert.equal(total?.wallSeconds, 60);
  assert.equal(total?.wallWithVideo, 0);
});

test("the table gives minutes and the video to wall-clock ratio", () => {
  const totals = totalsOf("os", row("ios", [{ t: 1, seconds: 60, video: 240 }]));
  assert.match(table(totals)[1], /ios\s+1\s+1\.0\s+4\.0\s+4\.00/);
});
