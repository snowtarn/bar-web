// Usage: node tools/replay/src/index/list-sizes.ts N...
// The paged list's sizes for N made-up replays of real size (made-up-entries.ts), each as
// one JSON line: the head, the first and a mean page, the search file and the whole index
// (raw and brotli, as served), and the files one replay more and one withdrawn write
// (docs/pipeline.md, "The paged index").
import { brotliCompressSync } from "node:zlib";
import { buildList, encodeHead, filesOf } from "./list.ts";
import { madeUpEntries } from "./made-up-entries.ts";

const kb = (bytes: number) => Number((bytes / 1024).toFixed(1));
const sizes = (body: Uint8Array) => ({
  kb: kb(body.length),
  brKb: kb(brotliCompressSync(body).length),
});
const SAMPLE = 50; // pages compressed for the mean

type Built = ReturnType<typeof buildList>;

function fileOf(list: Built, name: string): Uint8Array {
  const body = list.files.get(name);
  if (!body) throw new Error(`the list has no ${name}`);
  return body;
}

function measure(n: number) {
  const all = madeUpEntries(n + 1, 7);
  const entries = all.slice(0, n);
  const list = buildList(entries, "x");
  const best = list.head.orders.best;
  const pages = [...list.files].filter(([f]) => f !== list.head.search).map(([, body]) => body);
  const sample = pages.slice(0, SAMPLE).map(sizes);
  const newFiles = (other: Built) => filesOf(other.head).filter((f) => !list.files.has(f)).length;
  const whole = new TextEncoder().encode(JSON.stringify({ replays: entries }));
  return {
    replays: n,
    pagesPerOrder: best.files.length,
    head: sizes(encodeHead(list.head)),
    firstPage: { entries: best.counts[0], ...sizes(fileOf(list, best.files[0] ?? "")) },
    meanPageBrKb: kb((sample.reduce((s, p) => s + p.brKb, 0) / sample.length) * 1024),
    search: sizes(fileOf(list, list.head.search)),
    wholeIndex: sizes(whole),
    filesWrittenForOneMore: newFiles(buildList(all, "x", { previous: list.head })),
    filesWrittenForOneWithdrawn: newFiles(
      buildList(entries.slice(1), "x", { previous: list.head }),
    ),
  };
}

const counts = process.argv.slice(2).map(Number);
if (counts.length === 0 || counts.some((n) => !Number.isInteger(n) || n < 1))
  throw new Error("usage: list-sizes.ts N...");
for (const n of counts) console.log(JSON.stringify(measure(n)));
