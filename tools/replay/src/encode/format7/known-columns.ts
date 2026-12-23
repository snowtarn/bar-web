// What becomes known while a game is played, each time all of it so far: the names of the unit types
// and the changes of the game's tables.
import type { TableChange } from "../../../../../renderer/ts/stream/src/block/block-writer.ts";
import { wordsOf } from "../../../../../renderer/ts/stream/src/format/words.ts";
import type { ColumnWriter } from "../../../../../renderer/ts/stream/src/format7/columns.ts";
import { TEXTS } from "../../../../../renderer/ts/stream/src/format7/names.ts";
import { writeRecords } from "../../../../../renderer/ts/stream/src/format7/records.ts";
import {
  changesOf,
  TYPE_TABLES,
  type TypeTable,
} from "../../../../../renderer/ts/stream/src/format7/start-tables.ts";
import { putTexts, textIn } from "../../../../../renderer/ts/stream/src/format7/texts.ts";
import type { DefNames } from "../../../../../renderer/ts/stream/src/tracks/details-track.ts";

export function putNames(c: ColumnWriter, names: Map<number, DefNames>): void {
  const types = [...names.values()].sort((a, b) => a.def - b.def);
  c.put(
    "type.id",
    types.map((t) => t.def),
  );
  for (const { name, at, bytes } of TEXTS)
    putTexts(
      c,
      `type.${name}`,
      types.map((t) => textIn(t.bytes.subarray(at, at + bytes))),
    );
}

function putChangesOf(c: ColumnWriter, t: TypeTable, changes: TableChange[]): void {
  const changed = changesOf(t);
  c.put(
    `${changed.name}.frame`,
    changes.map((x) => x.frame),
  );
  c.put(
    `${changed.name}.id`,
    changes.map((x) => x.record),
  );
  writeRecords(c, changed, Uint32Array.from(changes.flatMap((x) => [...wordsOf(x.bytes)])));
}

export function putTableChanges(c: ColumnWriter, changes: readonly TableChange[]): void {
  TYPE_TABLES.forEach((t, table) => {
    putChangesOf(
      c,
      t,
      changes.filter((x) => x.table === table),
    );
  });
}
