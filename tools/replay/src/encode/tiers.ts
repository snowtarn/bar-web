// The recording tiers: what each keeps of every field (quantise.ts), chosen
// from what a viewer can see (docs/recorded-stream.md).
import { LOSSLESS, type Quantisation } from "../../../../renderer/ts/stream/src/format/quantise.ts";

export const TIERS: Record<string, Quantisation> = {
  lossless: LOSSLESS,
  // positions in 1/16 elmo, orientations in 16/32767, health and build progress in 64/65535
  full: { ...LOSSLESS, positionScale: 16, orientationDrop: 4, fractionDrop: 6 },
  // for phones: positions in 1/4 elmo, orientations in 128/32767, health and build progress in 256/65535
  // (a lower record rate does not pay)
  thin: { ...LOSSLESS, positionScale: 4, orientationDrop: 7, fractionDrop: 8 },
};

export function quantisationNamed(name: string): Quantisation {
  const q = TIERS[name];
  if (!q) throw new Error(`no tier ${name} (${Object.keys(TIERS).join(", ")})`);
  return q;
}
