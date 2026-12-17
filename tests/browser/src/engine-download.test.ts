import assert from "node:assert/strict";
import { test } from "node:test";
import {
  downloadedBytes,
  downloadedFiles,
  downloadProblem,
  downloadSummary,
} from "./engine-download.ts";

const MB = 1_000_000;

// A lazy visit: the engine's files, the content ahead, and the helper's fetches.
const visit = ({ lazy = true, contentMb = 50, helperFiles = 2000 } = {}) => ({
  download: { downloadedBytes: 30 * MB, downloadedFiles: 500 },
  content: { downloadedBytes: contentMb * MB, downloadedFiles: 4000, lazy },
  fallback: {
    count: 1200,
    standIns: 1100,
    helper: { downloadedBytes: 90 * MB, downloadedFiles: helperFiles, startedForEngine: 10 },
  },
});

test("a visit's download is the engine, the content and the helper's fetches", () => {
  assert.equal(downloadedBytes(visit()), 170 * MB);
  assert.equal(downloadedFiles(visit()), 6500);
  assert.equal(downloadedBytes({}), 0);
});

test("a lazy visit within the limits is fine", () => {
  assert.equal(downloadProblem(visit(), 300, 10000), null);
});

test("a visit over the byte limit is a problem", () => {
  assert.equal(
    downloadProblem(visit({ contentMb: 200 }), 300, 10000),
    "the visit downloaded 320.0 MB, more than 300 MB",
  );
});

test("a visit over the request limit is a problem", () => {
  assert.equal(
    downloadProblem(visit({ helperFiles: 9000 }), 300, 10000),
    "the visit fetched 13500 files, more than 10000",
  );
});

test("a visit that did not start lazily is a problem", () => {
  assert.equal(
    downloadProblem(visit({ lazy: false }), 300, 10000),
    "the page did not start lazily",
  );
});

test("the summary says how many files the engine waited for and how many were stand-ins", () => {
  assert.equal(
    downloadSummary(visit()),
    "a lazy start: 170.0 MB in 6500 files; 10 fetched when the engine opened them, 1100 textures given stand-ins",
  );
});
