// Texts as columns: `<name>.size` says how many bytes of UTF-8 each row's has, `<name>` has all of
// them in a row.
import type { ColumnReader, ColumnWriter } from "./columns.ts";

const sizes = (name: string) => `${name}.size`;

/** A field's text: its bytes up to the first zero. */
export function textIn(field: Uint8Array): Uint8Array {
  const end = field.indexOf(0);
  return end < 0 ? field : field.subarray(0, end);
}

export function putTexts(c: ColumnWriter, name: string, texts: Uint8Array[]): void {
  if (texts.every((t) => t.length === 0)) return; // what a missing column says
  c.put(
    sizes(name),
    texts.map((t) => t.length),
  );
  c.put(
    name,
    texts.flatMap((t) => [...t]),
  );
}

/** The text of each of `count` rows. */
export function textsOf(c: ColumnReader, name: string, count: number): Uint8Array[] {
  const all = Uint8Array.from(c.values(name));
  let end = 0;
  return Array.from(c.filled(sizes(name), count), (size) => {
    end += size;
    return all.subarray(end - size, end);
  });
}
