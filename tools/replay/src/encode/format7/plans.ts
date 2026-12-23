// How each column is stored: found by the first rule that fits its name. The encodings were chosen
// by the bytes they take after Brotli on chunks of a small and a large game; a column without a
// rule of its own is stored well enough by the last one.
import type { ColumnPlan, PlanOf } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import type { Encoding } from "../../../../../renderer/ts/stream/src/format7/encodings.ts";
import { APPROXIMATION as a } from "./approximation.ts";

type Rule = [name: RegExp, encoding: Encoding, step?: number];

// What a recording says once of the kinds of things in its game (start-tables.ts).
const TYPES = "(unitType|teamInfo|weaponType|featureType|icon|soundType)";
const TYPE_IDS = new RegExp(`^${TYPES}\\.(changed\\.)?id$`);

const RULES: Rule[] = [
  [TYPE_IDS, "delta varint"],
  [/\.seconds$/, "planes"],
  [/\.(frames|fields|row)$/, "varint"],
  [/\.frame$/, "delta varint"],

  [/^unit\.(id|type)$/, "delta varint"],
  [/^unit\.[xz]$/, "planes", a.place],
  [/^unit\.y$/, "signed planes", a.place],
  [/^unit\.(heading|tilt[XZ])$/, "signed varint", a.turn],
  [/^unit\.(health|built)$/, "runs", a.fraction],
  [/^unit\.move\.[xyz]$/, "delta varint"],
  [/^unit\.(move|condition)\./, "signed varint"],
  [/^piece\.[xyz]$/, "signed runs", a.pieceOffset.step],
  [/^piece\.turn[XYZ]$/, "signed varint", a.pieceTurn.step],
  [/^piece\.pose\./, "signed varint"],

  [/^(shot|flying)\.[xyz]$/, "planes", a.place],
  [/^(shot|flying)\.v[xyz]$/, "signed planes", a.speed],
  [/^(shot|flying)\.(weapon|owner)$/, "runs"],
  [/^(event|recent)\.[xyz]$/, "planes", a.place],
  [/^(event|recent)\.to[XYZ]$/, "signed varint", a.vector],
  [/^(event|recent)\.(what|unit)$/, "runs"],
  [/^recent(Feature)?\.late$/, "delta varint"],
  [/^sound\.[xyz]$/, "delta varint", a.soundPlace],

  [/^(features|changed|feature|recentFeature)\.[xyz]$/, "delta varint", a.place],
  [/^(features|changed|feature)\.q[xyzw]$/, "signed planes"],
  [/^(features|changed|feature|recentFeature)\.id$/, "delta varint"],
  [/^ground\.(changed\.)?height$|^dig\.height$/, "delta varint"],

  [/^builder\.unit$/, "delta varint"],
  [/^builder\.([xyz]|radius)$/, "signed runs", a.target],
  [/^builder\.now\.([xyz]|radius)$/, "delta varint", a.target],
  [/^team\.(now\.)?(metal|energy)\./, "delta varint", a.resource],
  [/^wind\.[xyz]$/, "signed varint", a.wind.step],
  [/^statistics\.(now\.)?(metal|energy|damage)/, "delta varint", a.statistic],

  [/^seen\.unit$|^contact\.unit$/, "delta varint"],
  [/^grid\.cells$/, "runs"],
  [/^contact\.([xyz])$/, "signed varint", a.radarError],
  [/^contact\.move\.[xyz]$/, "signed varint"],

  [/^detail\.unit$/, "delta varint"],
  [/^detail\.(now\.)?(health|maxHealth|paralysis)$/, "delta varint", a.detail.health],
  [/^detail\.(now\.)?experience$/, "varint", a.detail.experience],
  [/^detail\.(now\.)?(built|buildsBuilt)$/, "delta varint", a.detail.progress],
  [/^detail\.(now\.)?(metal|energy)/, "varint", a.detail.resource],
  [/^type\.id$/, "delta varint"],
  [/^order\.[xyz]$/, "delta varint", a.orderPlace],

  [/./, "varint"],
];

/** Columns of a kind lie together in a file: the kinds in their order. */
const GROUPS = [
  /^unit\.(move|condition)|^piece\.pose/,
  /^(unit|piece)\./,
  /^(shot|flying|event|recent)\./,
  /^(feature|features|changed|recentFeature|ground|dig)\./,
  new RegExp(`^(${TYPES}|builder|team|wind|player|statistics|mark)\\.`),
  /^sound\./,
  /^(seen|grid|contact)\./,
  /./, // the details
];

function planFor(name: string): ColumnPlan {
  const [, encoding, step] = RULES.find(([re]) => re.test(name)) as Rule;
  const group = GROUPS.findIndex((re) => re.test(name));
  return { encoding, group, ...(step ? { step } : {}) };
}

const known = new Map<string, ColumnPlan>();

export const planOf: PlanOf = (name) => {
  const plan = known.get(name) ?? planFor(name);
  known.set(name, plan);
  return plan;
};
