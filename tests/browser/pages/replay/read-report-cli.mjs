// Prints which game files a traced run needed (see read-report.mjs).
//   node read-report-cli.mjs --content <data/content> --package <md5> --trace <read-trace.json>
//        [--base-trace <read-trace.json of a run without drawing>]
// With --base-trace, --trace is a viewer run, and the files only it read are the
// renderer's (they come through the engine's asset channel).

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { parseSdp, poolPath } from "../../../../pages/player/data/rapid.mjs";
import { KINDS, nameIndex, neverRead, onlyIn, summarize } from "./read-report.mjs";

const MIB = 1024 * 1024;
const mib = (bytes) => (bytes / MIB).toFixed(1);

function table(title, sections) {
  const lines = [
    `\n${title}`,
    "| what | needed: files | stored MiB | read MiB | check only: files | stored MiB | read MiB |",
    "|---|---:|---:|---:|---:|---:|---:|",
  ];
  for (const [name, cells] of Object.entries(sections)) {
    const n = cells.needed ?? { files: 0, size: 0, bytesRead: 0 };
    const c = cells.checksumOnly ?? { files: 0, size: 0, bytesRead: 0 };
    lines.push(
      `| ${name} | ${n.files} | ${mib(n.size)} | ${mib(n.bytesRead)} | ${c.files} | ${mib(c.size)} | ${mib(c.bytesRead)} |`,
    );
  }
  return lines.join("\n");
}

function stretchLines(sections) {
  const lines = ["\nBytes read per stretch (MiB): boot / archive check / load / play"];
  for (const [name, cells] of Object.entries(sections)) {
    const stretches = ["boot", "archive", "load", "play"].map((s) => mib(cells[`read_${s}`] ?? 0));
    lines.push(`- ${name}: ${stretches.join(" / ")}`);
  }
  return lines.join("\n");
}

function main() {
  const { values } = parseArgs({
    options: {
      content: { type: "string" },
      package: { type: "string" },
      trace: { type: "string" },
      "base-trace": { type: "string" },
    },
  });
  const sdp = parseSdp(
    gunzipSync(readFileSync(join(values.content, "packages", `${values.package}.sdp`))),
  );
  const rows = JSON.parse(readFileSync(values.trace, "utf8"));
  const stored = (md5) => statSync(join(values.content, poolPath(md5))).size;
  const { kinds, groups } = summarize(rows, nameIndex(sdp));
  const ordered = Object.fromEntries(KINDS.filter((k) => kinds[k]).map((k) => [k, kinds[k]]));
  const poolRows = rows.filter((r) => r.path.includes("/pool/"));
  console.log(
    `${rows.length} files read, ${poolRows.length} of the game's pool files; the package lists ${new Set(sdp.map((f) => f.md5)).size} pool files`,
  );
  console.log(
    table(
      "Game files by kind (needed = read by load or play; check only = read only by the archive checksum)",
      ordered,
    ),
  );
  console.log(table("Other files", groups));
  console.log(stretchLines({ ...ordered, ...groups }));
  const never = neverRead(sdp, rows, stored);
  console.log(`\nNever read: ${never.files} pool files, ${mib(never.size)} MiB stored`);
  if (values["base-trace"]) {
    const added = onlyIn(rows, JSON.parse(readFileSync(values["base-trace"], "utf8")));
    const { kinds: addedKinds } = summarize(added, nameIndex(sdp));
    console.log(table("Read only in this (viewer) run: the renderer's", addedKinds));
  }
}

main();
