import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutSections, aboutText, bytes } from "./about-model.mjs";

const rowsOf = (sections, title) =>
  Object.fromEntries(sections.find((s) => s.title === title)?.rows ?? []);

// The playback buffer's status object, as its buffer-status.ts defines it.
const CONNECTION = {
  state: "buffering",
  holding: true,
  speed: 1,
  paused: false,
  visible: true,
  aheadSeconds: 0.6,
  ranges: [],
  throughputMbit: 1.44,
  latencyMs: 562.5,
  needMbit: 1.8,
  heaviest: null,
  sustainableSpeed: 0.5,
  waitSeconds: 4,
  inFlight: 1,
  bytesDownloaded: 12_400_000,
  bytesHeld: 3_100_000,
  budgetBytes: 16_000_000,
  rebuffers: 2,
  retries: 0,
  lastError: null,
};

test("bytes in powers of 1000", () => {
  assert.equal(bytes(512), "512 B");
  assert.equal(bytes(1_234_567), "1.2 MB");
  assert.equal(bytes(null), null);
});

test("the session section says the id and whether the log is on", () => {
  const rows = rowsOf(
    aboutSections({ session: { id: "mj3k9x2a0a1b2c3d4e", debug: false } }),
    "Session",
  );
  assert.deepEqual(rows, { "Session id": "mj3k9x2a0a1b2c3d4e", "Debug log": "off" });
});

test("values the browser does not give are left out", () => {
  const rows = rowsOf(
    aboutSections({ device: { userAgent: "UA", cores: 8, memoryGb: null, heap: null } }),
    "Device",
  );
  assert.deepEqual(rows, { Browser: "UA", Cores: "8" });
});

test("the renderer's GPU memory estimate is a total with its parts", () => {
  const renderer = {
    why: "WebGL2, fallen back (WebGPU no graphics adapter offered)",
    limits: [
      ["Max texture size", 4096],
      ["Max buffer", 268_435_456, "bytes"],
    ],
    gpuMemory: {
      total: 30_000_000,
      parts: [
        ["models", 10_000_000],
        ["textures", 20_000_000],
      ],
    },
  };
  const rows = rowsOf(aboutSections({ renderer }), "Renderer");
  assert.equal(rows["Max texture size"], "4096");
  assert.equal(rows["Max buffer"], "268.4 MB");
  assert.equal(rows["GPU memory (estimate)"], "30.0 MB (models 10.0 MB, textures 20.0 MB)");
});

test("the renderer section says whether the ground's specular texture is used", () => {
  const renderer = { groundSpecular: "off (automatic, low device profile)" };
  const rows = rowsOf(aboutSections({ renderer }), "Renderer");
  assert.equal(rows["Ground specular"], "off (automatic, low device profile)");
});

test("the connection section is the playback buffer's status, shown only when there is one", () => {
  assert.equal(rowsOf(aboutSections({}), "Connection").State, undefined);
  const rows = rowsOf(aboutSections({ connection: CONNECTION }), "Connection");
  assert.equal(rows.State, "buffering (playback held)");
  assert.equal(rows.Throughput, "1.44 Mbit/s");
  assert.equal(rows.Buffered, "0.6 s ahead, 3.1 MB held of 16.0 MB");
});

test("downloads add up, and the cache says how many files it gave", () => {
  const downloads = {
    decoder: 2_000_000,
    recording: 500_000,
    assets: 1_000_000,
    page: 500_000,
    cached: 3,
    files: 20,
  };
  const rows = rowsOf(aboutSections({ downloads }), "Downloads and buffer");
  assert.equal(rows["Total downloaded"], "4.0 MB");
  assert.equal(rows["From the browser's cache"], "3 of 20 files");
});

test("the copied text has a heading, each section's title and its rows", () => {
  const text = aboutText(aboutSections({ session: { id: "abc12345", debug: true } }));
  assert.equal(
    text,
    "BAR replay viewer: device and replay\n\nSession\n  Session id: abc12345\n  Debug log: on\n",
  );
});
