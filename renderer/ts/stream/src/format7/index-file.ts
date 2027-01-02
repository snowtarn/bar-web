// The index of a recording (its manifest.json, docs/recorded-stream-7.md), and the manifest that
// the player's fetching and seeking work with, made of it.
import type { ColumnFile, Manifest } from "../format/manifest.ts";
import { type ColumnInfo, strangeColumn } from "./columns.ts";
import { checkShape } from "./index-check.ts";

export const FORMAT_NAME = "bar-recorded-stream";
export const INDEX_VERSION = 7;

export interface ChunkEntry extends ColumnFile {
  firstFrame: number;
  frames: number;
  world: number; // the place of its world file in the index's `worlds`
}

export interface Index extends Omit<Manifest, "chunks"> {
  worlds: ColumnFile[];
  chunks: ChunkEntry[];
}

type Versioned = Pick<Index, "formatVersion"> & { columns?: ColumnInfo[] };

/** A recording that only a player newer than this one can play: the site was updated since. */
export function isNewerFormat({ formatVersion, columns = [] }: Versioned): boolean {
  return formatVersion > INDEX_VERSION || strangeColumn(columns) !== undefined;
}

/** A recording that only an older player can play: such recordings have left the site. */
export function isOlderFormat({ formatVersion }: Versioned): boolean {
  return formatVersion < INDEX_VERSION;
}

function checkIndex(index: Index): void {
  const { format, formatVersion } = index;
  if (format !== FORMAT_NAME) throw new Error(`not a recording (format ${format})`);
  if (isNewerFormat(index))
    throw new Error(
      `recording format version ${formatVersion}; this player reads version ${INDEX_VERSION} (the site was updated: reload the page)`,
    );
  if (isOlderFormat(index))
    throw new Error(
      `recording format version ${formatVersion}; this player reads version ${INDEX_VERSION} (encode the recording again from its raw file)`,
    );
  checkShape(index);
}

export function manifestOf({ worlds, chunks, ...same }: Index): Manifest {
  const worldFrame = (world: number) => chunks.find((c) => c.world === world)?.firstFrame as number;
  return {
    ...same,
    chunks: chunks.map((c) => ({
      ...c,
      world: worlds[c.world] as ColumnFile,
      worldFrame: worldFrame(c.world),
    })),
  };
}

/** The manifest of a manifest.json; throws for one that this player does not read. */
export function readManifest(json: string): Manifest {
  const index = JSON.parse(json) as Index;
  checkIndex(index);
  return manifestOf(index);
}
