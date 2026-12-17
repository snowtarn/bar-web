// The device and replay information view's content as labelled rows, and the same as text for
// the clipboard and the feedback form. Missing values are left out.

import { clock } from "./clock.mjs";

const UNITS = ["B", "kB", "MB", "GB"];

// 1,234,567 bytes as "1.2 MB" (powers of 1000).
export function bytes(n) {
  if (n === null || n === undefined) return null;
  let value = n;
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${UNITS[unit]}`;
}

function yesNo(x) {
  return x === null || x === undefined ? null : x ? "yes" : "no";
}

function section(title, rows) {
  return { title, rows: rows.filter(([, value]) => value !== null && value !== undefined) };
}

function sessionSection({ id, debug }) {
  return section("Session", [
    ["Session id", id],
    ["Debug log", debug ? "on" : "off"],
  ]);
}

function rendererSection(r) {
  const memory = r.gpuMemory;
  return section("Renderer", [
    ["Renderer", r.why],
    ["Adapter", r.adapter],
    ["GPU", r.gpu],
    ...(r.limits ?? []).map(([name, value, unit]) => [
      name,
      unit === "bytes" ? bytes(value) : String(value),
    ]),
    ["Textures", r.formats],
    ["Ground specular", r.groundSpecular],
    ["Ground textures", r.groundTextures],
    ["Render scale", r.scale],
    ["GPU memory (estimate)", memory ? `${bytes(memory.total)} (${memoryParts(memory)})` : null],
  ]);
}

function memoryParts(memory) {
  return memory.parts.map(([name, n]) => `${name} ${bytes(n)}`).join(", ");
}

function heapText(heap) {
  if (!heap) return null;
  return `${bytes(heap.used)} used of ${bytes(heap.total)}${heap.limit ? `, limit ${bytes(heap.limit)}` : ""}`;
}

function deviceSection(d) {
  return section("Device", [
    ["Browser", d.userAgent],
    ["Screen", d.screen],
    ["Window", d.viewport],
    ["Pixel ratio", d.pixelRatio === undefined ? null : String(d.pixelRatio)],
    ["Cores", d.cores === null ? null : String(d.cores)],
    ["Memory (browser's hint)", d.memoryGb ? `${d.memoryGb} GB or more` : null],
    ["Device profile", d.profile],
    ["Page heap", heapText(d.heap)],
    ["Decoder heap", bytes(d.workerHeap)],
    ["Cross-origin isolated", yesNo(d.isolated)],
    ["Network (browser's hint)", d.network],
  ]);
}

function soundSection(s) {
  return section("Sound", [
    ["Voices", `${s.voices} (${s.voicesWhy})`],
    ["Sample rate", s.sampleRate ? `${s.sampleRate / 1000} kHz (${s.sampleRateWhy})` : null],
  ]);
}

function replaySection(r) {
  return section("Replay", [
    ["Replay id", r.id],
    ["Map", r.map],
    ["Engine", r.engine],
    ["Game", r.game],
    ["Interface version", r.interfaceVersion === undefined ? null : String(r.interfaceVersion)],
    ["Length", r.lastFrame === undefined ? null : clock(r.lastFrame - r.firstFrame)],
    ["Position", r.frame === undefined ? null : clock(r.frame - r.firstFrame)],
  ]);
}

function downloadSection(d) {
  return section("Downloads and buffer", [
    ["Recording (decoder)", bytes(d.decoder)],
    ["Recording (page)", bytes(d.recording)],
    ["Game files", bytes(d.assets)],
    ["Page", bytes(d.page)],
    ["Total downloaded", bytes(d.decoder + d.recording + d.assets + d.page)],
    ["From the browser's cache", d.files ? `${d.cached} of ${d.files} files` : null],
    [
      "Decoded ahead",
      d.queued === undefined ? null : `${d.queued} frames, ${bytes(d.queuedBytes)}`,
    ],
  ]);
}

// The playback buffer status (renderer/ts/stream buffer-status.ts), when the page has one.
function connectionSection(c) {
  const mbit = (x) => (x === null ? null : `${x.toFixed(2)} Mbit/s`);
  return section("Connection", [
    ["State", c.holding ? `${c.state} (playback held)` : c.state],
    ["Throughput", mbit(c.throughputMbit)],
    ["Round trip", c.latencyMs === null ? null : `${Math.round(c.latencyMs)} ms`],
    ["Needed here", mbit(c.needMbit)],
    [
      "Buffered",
      `${c.aheadSeconds.toFixed(1)} s ahead, ${bytes(c.bytesHeld)} held of ${bytes(c.budgetBytes)}`,
    ],
    ["Downloaded", bytes(c.bytesDownloaded)],
    ["Rebuffers, retries", `${c.rebuffers}, ${c.retries}`],
    ["Last error", c.lastError],
  ]);
}

export function aboutSections(s) {
  return [
    s.session && sessionSection(s.session),
    s.renderer && rendererSection(s.renderer),
    s.device && deviceSection(s.device),
    s.sound && soundSection(s.sound),
    s.replay && replaySection(s.replay),
    s.downloads && downloadSection(s.downloads),
    s.connection && connectionSection(s.connection),
  ].filter((x) => x && x.rows.length > 0);
}

export function aboutText(sections, heading = "BAR replay viewer: device and replay") {
  const blocks = sections.map(
    ({ title, rows }) => `${title}\n${rows.map(([k, v]) => `  ${k}: ${v}`).join("\n")}`,
  );
  return `${heading}\n\n${blocks.join("\n\n")}\n`;
}
