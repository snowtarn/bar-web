// A recording's header file: what the block holds before any frame (its
// header, the regions written once, the heights, the tables, the feature table,
// the headers of the projectile table and the event ring), as patches, every
// later change of a table record with its frame, and (for details) each unit
// definition's names as a details answer has them. With the chunks it is all a
// reader needs; a reader keeps it for the whole recording.

import type { Patch, TableChange } from "../block/block-writer.ts";
import { ByteSink, ByteSource } from "./columns.ts";

const HEADER_MAGIC = 0x48535242; // "BRSH"
const HEADER_VERSION = 2;

/** What a player holds before a recording's first frame. */
export interface StreamStart {
  blockBytes: number;
  base: Patch[];
  tableChanges: TableChange[];
  defNames: DefNames[];
}

interface StreamHeader extends StreamStart {
  interfaceVersion: number;
}

// A unit definition's humanName, tooltip and buildPic, as in a details answer.
export interface DefNames {
  def: number;
  bytes: Uint8Array;
}

export function encodeHeader(h: StreamHeader): Uint8Array {
  const sink = new ByteSink();
  sink.words(Uint32Array.of(HEADER_MAGIC, HEADER_VERSION, h.interfaceVersion, h.blockBytes));
  sink.varint(h.base.length);
  for (const p of h.base) {
    sink.varint(p.offset);
    sink.raw(p.bytes);
  }
  sink.varint(h.tableChanges.length);
  for (const c of h.tableChanges) {
    sink.varint(c.frame);
    sink.varint(c.table);
    sink.varint(c.record);
    sink.raw(c.bytes);
  }
  sink.varint(h.defNames.length);
  for (const d of h.defNames) {
    sink.varint(d.def);
    sink.raw(d.bytes);
  }
  return sink.bytes();
}

export function decodeHeader(bytes: Uint8Array): StreamHeader {
  const source = new ByteSource(bytes);
  const words = source.words();
  if (words[0] !== HEADER_MAGIC) throw new Error("not a recording's header (magic)");
  if (words[1] !== HEADER_VERSION) throw new Error(`header version ${words[1]}`);
  const base: Patch[] = [];
  for (let n = source.varint(); n > 0; n--) {
    const offset = source.varint();
    base.push({ offset, bytes: source.raw().slice() });
  }
  const tableChanges: TableChange[] = [];
  for (let n = source.varint(); n > 0; n--) {
    const frame = source.varint();
    const table = source.varint();
    const record = source.varint();
    tableChanges.push({ frame, table, record, bytes: source.raw().slice() });
  }
  const defNames: DefNames[] = [];
  for (let n = source.varint(); n > 0; n--) {
    const def = source.varint();
    defNames.push({ def, bytes: source.raw().slice() });
  }
  return {
    interfaceVersion: words[2] as number,
    blockBytes: words[3] as number,
    base,
    tableChanges,
    defNames,
  };
}
