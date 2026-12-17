// A replay's tags, which the landing page shows as chips and filters by (tag=): the manual
// ones given when it was added or later (the bucket manifest keeps them by replay id), then
// the automatic ones: its size (1v1, small, large; game-size.ts) and its map without the
// version. A tag is a lower-case slug.
// A manual tag that is a player's name in the replay is left out: tags never name players.
// A system tag ("system:" and a slug, as "system:keep": the job keeps such a replay past the
// retention period) is for the job alone: it is kept with the manual tags, but never listed,
// so the site neither shows it nor filters by it.
// Pure: no files.
import { sizeOf } from "./game-size.ts";

/** The most manual tags a replay keeps, and the longest tag. */
export const MAX_TAGS = 8;
export const MAX_TAG_CHARS = 32;

/** `text` as a tag: lower case, runs of anything but a-z and 0-9 as one "-"; "" if nothing is left. */
export function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_TAG_CHARS)
    .replace(/^-+|-+$/g, "");
}

export const SYSTEM_PREFIX = "system:";

export const isSystemTag = (tag: string) => tag.startsWith(SYSTEM_PREFIX);

/** `text` as a manual tag: a slug, or a system tag ("system:" and a slug); "" if nothing is left. */
export function tagOf(text: string): string {
  const trimmed = text.trim().toLowerCase();
  if (!isSystemTag(trimmed)) return slugOf(trimmed);
  const name = slugOf(trimmed.slice(SYSTEM_PREFIX.length));
  return name ? `${SYSTEM_PREFIX}${name}` : "";
}

/** The tags of a comma-separated text, each a tag (tagOf), once each, at most MAX_TAGS. */
export function parseTags(text: string): string[] {
  const tags = text.split(",").map(tagOf).filter(Boolean);
  return [...new Set(tags)].slice(0, MAX_TAGS);
}

// A map's version at the end of its name: "1.1", "v2", "V1.6.4".
const MAP_VERSION = /[\s_-]+v?\d+(\.\d+)+$|[\s_-]+v\d+$/i;

/** The map's tag: its name without the version ("Isidis crack 1.1" is "isidis-crack"). */
export function mapTag(map: string): string {
  return slugOf(map.replace(MAP_VERSION, "")) || slugOf(map);
}

/** The size's tag (1v1, small, large); "" when the players are not known. */
export function sizeTag(teams: string[][]): string {
  return teams.some((t) => t.length > 0) ? sizeOf(teams.map((t) => t.length)) : "";
}

/** Whether `tag` is the name of a player of `teams` as a slug. */
const namesPlayer = (tag: string, teams: string[][]) =>
  teams.some((side) => side.some((name) => slugOf(name) === tag));

export interface Taggable {
  map: string;
  teams: string[][];
}

/** The replay's listed tags: the manual ones that name no player and are no system tag, then
 * its size and its map. */
export function tagsOf(entry: Taggable, manual: string[] = []): string[] {
  const own = manual.filter((tag) => !isSystemTag(tag) && !namesPlayer(tag, entry.teams));
  const automatic = [sizeTag(entry.teams), mapTag(entry.map)];
  return [...new Set([...own, ...automatic].filter(Boolean))];
}

/** `entry` with its tags (tagsOf). */
export const tagged = <T extends Taggable>(entry: T, manual: string[] = []) => ({
  ...entry,
  tags: tagsOf(entry, manual),
});
