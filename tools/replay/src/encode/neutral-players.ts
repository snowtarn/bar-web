// Neutral players for a test fixture: a block made from a real game holds the
// players' names, countries and ranks (the players table) and, as a team's name,
// its leading player's name (the teams table). A fixture published with the
// code carries none of them: every present player gets an invented name of the
// same length where it is longer than the invented one, the country code `XX`
// and rank 0 (a rank of "none" stays), and a team named after a player is named
// as that player is now. Names that are no player's (an AI's, Gaia) stay.

import {
  PlayerFlags,
  PlayerRecord,
  TeamRecord,
} from "../../../../renderer/ts/scene/src/reader/render-interface.generated.ts";
import { HeaderField } from "../../../../renderer/ts/stream/src/block/block-layout.ts";
import { cString, tableAt } from "./block-tables.ts";

const COUNTRY = "XX";

const table = (view: DataView, field: number) => tableAt(view, view.getUint32(field, true));

function writeText(bytes: Uint8Array, text: string): void {
  bytes.fill(0);
  bytes.set(new TextEncoder().encode(text).subarray(0, bytes.length - 1));
}

/** The invented name of player `id`: `Player3`, padded with `_` to the original's length. */
export function neutralName(id: number, spectator: boolean, originalLength: number): string {
  const base = `${spectator ? "Spectator" : "Player"}${id}`;
  return base.padEnd(originalLength, "_");
}

function neutralisePlayer(block: Uint8Array, view: DataView, at: number): [string, string] | null {
  const flags = view.getUint32(at + PlayerRecord.flags, true);
  if (!(flags & PlayerFlags.Present)) return null;
  const field = block.subarray(
    at + PlayerRecord.name,
    at + PlayerRecord.name + PlayerRecord.nameBytes,
  );
  const before = cString(field);
  const id = view.getUint32(at + PlayerRecord.id, true);
  const after = neutralName(id, (flags & PlayerFlags.Spectator) !== 0, before.length);
  writeText(field, after);
  const country = block.subarray(
    at + PlayerRecord.country,
    at + PlayerRecord.country + PlayerRecord.countryBytes,
  );
  if (country[0] !== 0) writeText(country, COUNTRY);
  if (view.getInt32(at + PlayerRecord.rank, true) > 0)
    view.setInt32(at + PlayerRecord.rank, 0, true);
  return [before, after];
}

function renameTeams(block: Uint8Array, view: DataView, renames: Map<string, string>): void {
  const teams = table(view, HeaderField.teamsOffset);
  for (let id = 0; id < teams.count; id++) {
    const at = teams.recordAt(id) + TeamRecord.name;
    const field = block.subarray(at, at + TeamRecord.nameBytes);
    const renamed = renames.get(cString(field));
    if (renamed !== undefined) writeText(field, renamed);
  }
}

/** Replaces the players' names, countries and ranks, and the teams' names taken from them, in place. */
export function neutralisePlayers(block: Uint8Array): void {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const players = table(view, HeaderField.playersOffset);
  const renames = new Map<string, string>();
  for (let id = 0; id < players.count; id++) {
    const renamed = neutralisePlayer(block, view, players.recordAt(id));
    if (renamed) renames.set(renamed[0], renamed[1]);
  }
  renameTeams(block, view, renames);
}
