import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { buildSmf } from "../../../../renderer/ts/assets/src/testing/fixtures.ts";
import { fakeAssets, fakeIndex, fakeManifest, fakeStats } from "../testing/recordings.ts";
import { findRecordingDirs, writeSiteIndex } from "./site.ts";

// A site with made-up recordings under recordings/<id>/<engine>/<key>/.
function site(games: { id: string; stats: boolean; date?: string; fileName?: string }[]): string {
  const root = mkdtempSync(join(tmpdir(), "replay-index-"));
  for (const { id, stats, date, fileName } of games) {
    const dir = join(root, "recordings", id, "2026.09.03", "i8-f3-full-x");
    mkdirSync(join(dir, "chunks"), { recursive: true });
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(fakeManifest({ id, fileName })));
    writeFileSync(join(dir, "assets.json"), JSON.stringify(fakeAssets()));
    if (stats) writeFileSync(join(dir, "stats.json"), JSON.stringify(fakeStats()));
    if (date) writeFileSync(join(dir, "publish.json"), JSON.stringify({ summary: { date } }));
  }
  return root;
}

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

test("recordings are found under their keys, not inside them", async () => {
  const root = site([{ id: "a".repeat(32), stats: true }]);
  try {
    const dirs = await findRecordingDirs(join(root, "recordings"));
    assert.equal(dirs.length, 1);
    assert.ok(dirs[0]?.endsWith("i8-f3-full-x"));
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("the index and one details file per replay are written", async () => {
  const a = "a".repeat(32);
  const b = "b".repeat(32);
  const root = site([
    { id: a, stats: true },
    { id: b, stats: false },
  ]);
  try {
    await writeSiteIndex({ site: root, content: null, generated: "2026-12-01T00:00:00Z" });
    const index = readJson(join(root, "replays", "index.json"));
    assert.deepEqual(
      index.replays.map((r: { id: string }) => r.id),
      [a, b],
    );
    assert.equal(index.replays[0].rec, `../recordings/${a}/2026.09.03/i8-f3-full-x/`);
    assert.equal(readJson(join(root, "replays", `${b}.json`)).id, b);
    assert.deepEqual(readJson(join(root, "replays", `${a}.json`)).entry, index.replays[0]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a replay without a start time in its file name is dated from its publish.json", async () => {
  const id = "c".repeat(32);
  const root = site([{ id, stats: true, fileName: `${id}.sdfz`, date: "2026-12-05T18:46:12Z" }]);
  try {
    await writeSiteIndex({ site: root, content: null, generated: "2026-12-06T00:00:00Z" });
    assert.equal(
      readJson(join(root, "replays", "index.json")).replays[0].date,
      "2026-12-05T18:46:12Z",
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

// A content store holding the made-up map of fakeAssets().
function contentWithMap(): string {
  const content = mkdtempSync(join(tmpdir(), "replay-content-"));
  mkdirSync(join(content, "sha256", "aa"), { recursive: true });
  writeFileSync(join(content, "sha256", "aa", "aa.gz"), gzipSync(buildSmf().bytes));
  return content;
}

test("with the map's content, a replay gets a card and its entry names it", async () => {
  const id = "d".repeat(32);
  const root = site([{ id, stats: true }]);
  const content = contentWithMap();
  try {
    await writeSiteIndex({ site: root, content, generated: "2026-12-01T00:00:00Z" });
    const index = readJson(join(root, "replays", "index.json"));
    assert.equal(index.replays[0].card, `cards/${id}.jpg`);
    const card = readFileSync(join(root, "replays", "cards", `${id}.jpg`));
    assert.deepEqual([...card.subarray(0, 2)], [0xff, 0xd8]);
  } finally {
    rmSync(root, { recursive: true });
    rmSync(content, { recursive: true });
  }
});

test("without content there is no card and the entry names none", async () => {
  const root = site([{ id: "e".repeat(32), stats: true }]);
  try {
    await writeSiteIndex({ site: root, content: null, generated: "2026-12-01T00:00:00Z" });
    assert.equal(readJson(join(root, "replays", "index.json")).replays[0].card, undefined);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("recordings of both formats stand beside each other in the list", async () => {
  const [a, b] = ["a".repeat(32), "b".repeat(32)];
  const root = site([
    { id: a, stats: true },
    { id: b, stats: true },
  ]);
  try {
    const folder = join(root, "recordings", b, "2026.09.03", "i8-f3-full-x");
    writeFileSync(join(folder, "manifest.json"), JSON.stringify(fakeIndex({ id: b })));
    const { replays } = await writeSiteIndex({
      site: root,
      content: null,
      generated: "2026-12-06T00:00:00Z",
    });
    const shown = ({ map, durationS, teams, interest }: (typeof replays)[number]) => ({
      map,
      durationS,
      teams,
      interest,
    });
    assert.deepEqual(
      replays.map((r) => r.id),
      [a, b],
    );
    const [six, seven] = replays.map(shown);
    assert.deepEqual(seven, six);
    assert.equal(readJson(join(root, "replays", "list.json")).count, 2);
  } finally {
    rmSync(root, { recursive: true });
  }
});
