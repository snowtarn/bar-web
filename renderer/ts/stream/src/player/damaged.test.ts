// A damaged recording, or one made to do harm, plays or ends in an error: never in a wait without
// an end, and never by writing over the parts of the block that the renderer goes by.
import assert from "node:assert/strict";
import { test } from "node:test";
import { InterfaceReader } from "../../../scene/dist/reader/interface-reader.js";
import { layoutOf } from "../block/block-layout.ts";
import type { MemorySource } from "../fetch/source.ts";
import type { ColumnFile, Manifest } from "../format/manifest.ts";
import {
  absurdNumbers,
  type Chance,
  chance,
  cutShort,
  type Damage,
  flipBits,
} from "../testing/damage.ts";
import { openLocal } from "../testing/local-player.ts";
import { FIRST, recording } from "../testing/recording.ts";
import type { StreamPlayer } from "./stream-player.ts";

const FRAMES = 12;
const LAST = FIRST + FRAMES - 1;
const CASES = 150; // of each kind of damage
const LONGEST_MS = 3000; // for a case: a tenth of it is plenty

const crater = {
  x1: 0,
  z1: 0,
  x2: 1,
  z2: 1,
  heights: new Uint32Array(Float32Array.of(1, 2, 3, 4).buffer),
};
const intact = () => recording(FRAMES, 4, { terrain: (n) => (n === FIRST + 1 ? [crater] : []) });

const sized = ({ start, chunks }: Manifest): ColumnFile[] => [
  start,
  ...chunks,
  ...chunks.map((c) => c.world),
];

/** Damages one file; the manifest says its new size, as a hostile one would. */
function damageOne(source: MemorySource, manifest: Manifest, damage: Damage, c: Chance): void {
  const names = [...source.files.keys()].filter((n) => !n.startsWith("worlds"));
  const name = names[c(names.length)] as string;
  const bytes = damage(source.files.get(name) as Uint8Array, c);
  source.files.set(name, bytes);
  for (const f of sized(manifest)) if (f.file === name) f.unpacked = bytes.length;
}

const later = () => new Promise((resolve) => setTimeout(resolve, 0));

async function playToTheEnd(player: StreamPlayer): Promise<void> {
  const from = performance.now();
  for (let now = 0; player.frame < LAST; now += 200) {
    player.tick(now);
    await later();
    assert.ok(performance.now() - from < LONGEST_MS, `frame ${player.frame} is the last to come`);
  }
}

// A side's view and a unit's details, which are read only for one who asks.
function askForMore(player: StreamPlayer): void {
  const reader = new InterfaceReader(player.buffer, 0);
  reader.writeViewRequest(1);
  reader.requestDetails(3);
}

/** Plays it all and seeks back; what it gave up with, or null. */
async function play(source: MemorySource): Promise<Error | null> {
  let layout: unknown = null;
  let player: StreamPlayer | null = null;
  try {
    player = await openLocal(source);
    layout = layoutOf(new Uint8Array(player.buffer));
    askForMore(player);
    await player.start(0);
    await playToTheEnd(player);
    await player.seek(FIRST + 5, 0);
    return null;
  } catch (error) {
    assert.ok(!(error instanceof assert.AssertionError), `${error}`);
    return error as Error;
  } finally {
    if (player) assert.deepEqual(layoutOf(new Uint8Array(player.buffer)), layout);
  }
}

test("the recording plays as it is", async () => {
  assert.equal(await play(intact()), null);
});

const DAMAGES: Record<string, (m: Manifest) => Damage> = {
  "cut short": () => cutShort,
  "with flipped bits": () => flipBits,
  "with absurd numbers": (m) => (file, c) =>
    file[0] === 0x42 ? flipBits(file, c) : absurdNumbers(m.columns)(file, c), // "BRHH": no columns
};

for (const [what, damage] of Object.entries(DAMAGES))
  test(`a recording with a file ${what} plays or ends in an error`, async () => {
    let refused = 0;
    for (let seed = 1; seed <= CASES; seed++) {
      const source = intact();
      const manifest = await source.manifest();
      damageOne(source, manifest, damage(manifest), chance(seed));
      const from = performance.now();
      if (await play(source)) refused++;
      assert.ok(performance.now() - from < LONGEST_MS, `seed ${seed} takes too long`);
    }
    assert.ok(refused > 0, "no damage was noticed");
  });
