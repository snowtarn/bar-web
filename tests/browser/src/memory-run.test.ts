import assert from "node:assert/strict";
import { test } from "node:test";
import { chartSvg, niceStep } from "./memory-chart.ts";
import { type Sample, samplesCsv, topMb, valueAt, webContentSeries } from "./memory-run.ts";

test("top's sizes are read as MiB", () => {
  assert.equal(topMb("24G"), 24576);
  assert.equal(topMb("3456M+"), 3456);
  assert.equal(topMb("512K"), 1);
  assert.equal(topMb("n/a"), null);
});

test("the Mac log gives the largest web content process at each second", () => {
  const csv = [
    "epoch,pid,command,mem",
    "100,1,com.apple.WebKit,2G",
    "100,2,com.apple.WebKit,300M",
    "100,3,Safari,500M",
    "105,1,com.apple.WebKit,5G",
  ].join("\n");
  const series = webContentSeries(csv);
  assert.deepEqual(series, [
    [100, 2048],
    [105, 5120],
  ]);
  assert.equal(valueAt(series, 103), 2048);
  assert.equal(valueAt(series, 99), null);
});

test("the CSV has a row per sample with the page's figures", () => {
  const sample: Sample = {
    t: 5,
    epoch: 100,
    visible: true,
    fresh: false,
    href: "http://x/",
    text: "",
    logLines: 10,
    rafP50: 16.7,
    rafP95: 17.5,
    memory: { frame: 300, units: 12, wasmMb: 900, gpuMb: 400 },
  };
  const [header, row] = samplesCsv([sample]).trim().split("\n");
  assert.equal(header, "t,visible,rafP50,rafP95,frame,units,wasmMb,gpuMb,jsHeapMb,uaMb,macMb");
  assert.equal(row, "5,true,16.7,17.5,300,12,900,400,,,");
});

test("a chart has a line per series with points and a round axis step", () => {
  const svg = chartSvg("t", "MiB", [
    {
      name: "wasm",
      points: [
        [0, 100],
        [10, 900],
      ],
    },
    { name: "empty", points: [] },
  ]);
  assert.equal(svg.match(/<polyline/g)?.length, 1);
  assert.match(svg, /wasm 900/);
  assert.equal(niceStep(900), 200);
});
