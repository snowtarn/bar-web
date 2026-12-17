// The render interface fixture block (tests/fixtures/render-interface/v13-block.bin,
// made by block-driver.cpp: 4 units at most, a 4-slot projectile table and
// feature table) for tests of the reader.
import { readFileSync } from "node:fs";
import { InterfaceReader } from "../reader/interface-reader.ts";

const FIXTURE = new URL(
  "../../../../../tests/fixtures/render-interface/v13-block.bin",
  import.meta.url,
);

/** The fixture at an offset inside a larger buffer, as in the engine's memory. */
export function fixtureReader(offset = 64) {
  const bytes = readFileSync(FIXTURE);
  const buffer = new ArrayBuffer(offset + bytes.length);
  new Uint8Array(buffer, offset).set(bytes);
  return { reader: new InterfaceReader(buffer, offset), buffer, offset };
}
