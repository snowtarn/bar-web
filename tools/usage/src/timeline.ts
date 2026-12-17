// A session's story from an export of the usage statistics' batches (the telemetry database's
// `batches` table as CSV: one row per batch, its events as JSON in `records`): the events in
// order with their times since the session's first, the gaps, and batches missing by sequence
// number (`seq`, when the export has it; a batch sent twice is shown once).
//   node tools/usage/src/timeline.ts export.csv                 every session, one line each
//   node tools/usage/src/timeline.ts export.csv --session ID    one session's events

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

export const GAP_MS = 120_000; // a quiet time this long is shown as a gap

export interface Batch {
  session: string;
  page: string;
  replay: string;
  device: string; // os, browser, input, renderer
  received: string;
  seq: number | null;
  automated: boolean;
  records: Event[];
}

export interface Event {
  t: number; // ms since 1970
  e: string;
  [field: string]: unknown;
}

// RFC 4180 CSV: fields in double quotes may hold commas, line breaks and doubled quotes.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') field += text[i++];
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

const numberOrNull = (text: string | undefined) =>
  text === undefined || text === "" ? null : Number(text);

// The batches of a parsed export (its first row names the columns).
export function batchesOf([header, ...rows]: string[][]): Batch[] {
  const at = (row: string[], name: string) => row[header.indexOf(name)] ?? "";
  return rows
    .filter((row) => row.length === header.length)
    .map((row) => ({
      session: at(row, "session"),
      page: at(row, "page"),
      replay: at(row, "replay"),
      device: ["os", "browser", "input", "renderer"].map((c) => at(row, c)).join(" "),
      received: at(row, "received"),
      seq: numberOrNull(at(row, "seq")),
      automated: at(row, "automated") === "1",
      records: JSON.parse(at(row, "records")) as Event[],
    }));
}

// The batches by session, each session's in the order received, a repeated sequence number once.
export function bySession(batches: Batch[]): Map<string, Batch[]> {
  const sessions = new Map<string, Batch[]>();
  for (const batch of [...batches].sort((a, b) => a.received.localeCompare(b.received))) {
    const list = sessions.get(batch.session) ?? [];
    if (batch.seq === null || !list.some((b) => b.seq === batch.seq)) list.push(batch);
    sessions.set(batch.session, list);
  }
  return sessions;
}

// The sequence numbers missing between a session's first (0) and its last.
export function missingSeqs(batches: Batch[]): number[] {
  const seen = new Set(batches.map((b) => b.seq).filter((s) => s !== null));
  if (seen.size === 0) return [];
  const last = Math.max(...seen);
  return Array.from({ length: last + 1 }, (_, i) => i).filter((i) => !seen.has(i));
}

// "m:ss" (or "h:mm:ss") for `ms`.
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const mm = String(Math.floor(s / 60) % 60);
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm.padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
}

// An event's fields as "key=value" words; long text (a stack) on its own indented lines.
export function fieldsText(event: Event): string {
  const words: string[] = [];
  const blocks: string[] = [];
  for (const [key, value] of Object.entries(event)) {
    if (key === "t" || key === "e") continue;
    const text = String(value);
    if (text.includes("\n")) blocks.push(`${key}:\n${text.replace(/^/gm, "        | ")}`);
    else words.push(`${key}=${text.includes(" ") ? JSON.stringify(text) : text}`);
  }
  return [words.join(" "), ...blocks.map((b) => `\n      ${b}`)].join("");
}

// The session's events in order, as lines: "+m:ss  name  fields", with gaps.
export function story(batches: Batch[]): string[] {
  const events = batches.flatMap((b) => b.records).sort((a, b) => a.t - b.t);
  if (events.length === 0) return [];
  const [first] = batches;
  const lines = [
    `session ${first.session} · ${first.page} · ${first.device}${first.replay ? ` · replay ${first.replay}` : ""}${first.automated ? " · test tool" : ""}`,
    `started ${new Date(events[0].t).toISOString()} · ${batches.length} batches · ${events.length} events`,
  ];
  const missing = missingSeqs(batches);
  if (missing.length > 0) lines.push(`missing batches: ${missing.join(", ")}`);
  let previous = events[0].t;
  for (const event of events) {
    if (event.t - previous >= GAP_MS)
      lines.push(`        … ${clock(event.t - previous)} without events`);
    lines.push(
      `+${clock(event.t - events[0].t).padStart(7)}  ${event.e.padEnd(14)} ${fieldsText(event)}`.trimEnd(),
    );
    previous = event.t;
  }
  return lines;
}

// One line per session: id, page, device, start, length, events, batches, missing batches.
export function summary(sessions: Map<string, Batch[]>): string[] {
  return [...sessions.values()].map((batches) => {
    const times = batches.flatMap((b) => b.records.map((r) => r.t));
    const length = times.length ? Math.max(...times) - Math.min(...times) : 0;
    const [first] = batches;
    const missing = missingSeqs(batches).length;
    return [
      first.session,
      first.page.padEnd(7),
      first.received.slice(0, 16),
      clock(length).padStart(7),
      `${times.length} events`.padStart(10),
      `${batches.length} batches`,
      missing ? `${missing} missing` : "",
      first.automated ? "test tool" : "",
      first.device,
    ]
      .filter(Boolean)
      .join("  ");
  });
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { session: { type: "string" } },
  });
  const [file] = positionals;
  if (!file) {
    console.error("usage: node tools/usage/src/timeline.ts EXPORT.csv [--session ID]");
    process.exit(2);
  }
  const sessions = bySession(batchesOf(parseCsv(readFileSync(file, "utf8"))));
  if (values.session === undefined) {
    for (const line of summary(sessions)) console.log(line);
    return;
  }
  const batches = sessions.get(values.session);
  if (!batches) {
    console.error(`no session ${values.session} in ${file}`);
    process.exit(1);
  }
  for (const line of story(batches)) console.log(line);
}

if (import.meta.main) main();
