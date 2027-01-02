// What a publish would do (--plan): the replay, its key and folder, and each step's state.
import { relative } from "node:path";
import { DRAFT_COMPRESSOR, DRAFT_TEXTURE_QUALITY } from "./options.ts";
import { finished, type Publish, STEPS } from "./publish.ts";
import { OTHER_NICE, RECORD_NICE, stepDone } from "./steps.ts";

const RECORDING_STEPS = ["record", "encode", "pack"];

/** Whether a publish has no such step: it makes a recording, or unpacks a given one. */
const isPassedOver = (p: Publish, step: string) =>
  p.o.package ? RECORDING_STEPS.includes(step) : step === "unpack";

function stepState(p: Publish, step: string): string {
  if (step.endsWith("textures") && p.o.noTextures) return "skipped";
  if (isPassedOver(p, step)) return "skipped";
  if (step === "record" && p.o.raw) return `given: ${p.raw}`;
  return stepDone(p, step) ? "done" : "pending";
}

export function plan(p: Publish): string {
  const lines = [
    `replay ${p.id} (${p.map})`,
    `key    ${p.keyName}`,
    `folder ${relative(p.out, p.keyDir)}`,
    finished(p) ? "state  finished (skipped unless --force)" : "state  not published",
    ...STEPS.map((s) => `  ${s.padEnd(14)} ${stepState(p, s)}`),
    `nice   record ${RECORD_NICE}, the other steps ${OTHER_NICE}`,
  ];
  if (p.o.draft)
    lines.push(`draft  chunks ${DRAFT_COMPRESSOR}, phone textures ${DRAFT_TEXTURE_QUALITY}`);
  return `${lines.join("\n")}\n`;
}
