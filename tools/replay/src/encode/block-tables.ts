// Reading a render-interface block: its tables (count, record size, first record) and the
// NUL-terminated text of its fixed-length fields.
import { TableHeader } from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";

/** The bytes up to the first zero (all of them without one), as text. */
export function cString(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end >= 0 ? bytes.subarray(0, end) : bytes);
}

export interface Table {
  count: number;
  recordAt: (id: number) => number; // the byte offset of record `id`
}

/** The table whose header starts at byte `at` of `view`. */
export function tableAt(view: DataView, at: number): Table {
  const count = view.getUint32(at + TableHeader.count, true);
  const recordBytes = view.getUint32(at + TableHeader.recordBytes, true);
  const first = at + view.getUint32(at + TableHeader.recordsOffset, true);
  return { count, recordAt: (id) => first + id * recordBytes };
}

/** The table that starts at byte `at` of `block`, as it is now: its header and its records. */
export function tableBytesAt(block: Uint8Array, at: number): Uint8Array {
  const { count, recordAt } = tableAt(new DataView(block.buffer, block.byteOffset), at);
  return block.slice(at, recordAt(count));
}

/** The table the block header's `field` points to; null when the block has none. */
export function headerTable(view: DataView, field: number): Table | null {
  const at = view.getUint32(field, true);
  return at === 0 ? null : tableAt(view, at);
}
