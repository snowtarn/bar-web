import assert from "node:assert/strict";
import { test } from "node:test";
import {
  batchesOf,
  bySession,
  clock,
  fieldsText,
  missingSeqs,
  parseCsv,
  story,
} from "./timeline.ts";

const HEADER =
  "id,session,page,replay,renderer,profile,input,connection,os,browser,cores,memory_gb,pixel_ratio,seq,automated,n,records,received,day";

// One CSV row of a batch with `records` ([{t, e, ...}]) received at `received`.
function row(seq: number | "", records: object[], received: string, session = "s1"): string {
  const json = JSON.stringify(records).replaceAll('"', '""');
  return `1,${session},watch,,webgpu,low,touch,4g,ios,safari,8,,3,${seq},,${records.length},"${json}",${received},2026-12-11`;
}

const exportOf = (...rows: string[]) => batchesOf(parseCsv([HEADER, ...rows].join("\n")));
const T0 = Date.parse("2026-12-11T07:00:00Z");

test("CSV fields may hold quotes, commas and line breaks", () => {
  assert.deepEqual(parseCsv('a,"b,""c""\nd"\r\n1,2'), [
    ["a", 'b,"c"\nd'],
    ["1", "2"],
  ]);
});

test("a session's events in order with times since its first, and a long gap", () => {
  const batches = exportOf(
    row(1, [{ t: T0 + 200_000, e: "watch", seconds: 60 }], "2026-12-11T07:03:20Z"),
    row(
      0,
      [
        { t: T0, e: "start" },
        { t: T0 + 1500, e: "open", length: 1396 },
      ],
      "2026-12-11T07:00:02Z",
    ),
  );
  const lines = story(bySession(batches).get("s1") ?? []);
  assert.match(lines[0], /^session s1 · watch · ios safari touch webgpu$/);
  assert.deepEqual(lines.slice(2), [
    "+   0:00  start",
    "+   0:02  open           length=1396",
    "        … 3:19 without events",
    "+   3:20  watch          seconds=60",
  ]);
});

test("a batch sent twice is shown once; a missing sequence number is named", () => {
  const sessions = bySession(
    exportOf(
      row(0, [{ t: T0, e: "start" }], "2026-12-11T07:00:00Z"),
      row(2, [{ t: T0 + 2, e: "watch" }], "2026-12-11T07:02:00Z"),
      row(2, [{ t: T0 + 2, e: "watch" }], "2026-12-12T09:00:00Z"),
    ),
  );
  const batches = sessions.get("s1") ?? [];
  assert.equal(batches.length, 2);
  assert.deepEqual(missingSeqs(batches), [1]);
  assert.match(story(batches)[2], /^missing batches: 1$/);
});

test("times read as minutes or hours; a stack's lines are indented under its event", () => {
  assert.equal(clock(65_000), "1:05");
  assert.equal(clock(3_725_000), "1:02:05");
  assert.equal(
    fieldsText({ t: 0, e: "error", kind: "load", message: "a b", stack: "f\ng" }),
    'kind=load message="a b"\n      stack:\n        | f\n        | g',
  );
});
