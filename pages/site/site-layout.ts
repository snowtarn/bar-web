// A built site's layout: each page at its address (the host serves "/replays" from
// replays.html) and everything they load under code/ in the repository's folders.
import { PAGES } from "./site-bundle.ts";

export interface SitePage {
  source: string;
  file: string;
  address: string;
}

export const SITE_PAGES = {
  landing: { source: `${PAGES}/landing/index.html`, file: "replays.html", address: "/replays" },
  watch: {
    source: `${PAGES}/player/watch/index.html`,
    file: "replays/watch.html",
    address: "/replays/watch",
  },
  engine: {
    source: `${PAGES}/player/viewer/index.html`,
    file: "replays/engine.html",
    address: "/replays/engine",
  },
  // Play: a game against AIs.
  skirmish: {
    source: `${PAGES}/player/skirmish/index.html`,
    file: "play.html",
    address: "/play",
  },
  // The lobby on BAR's servers.
  online: {
    source: `${PAGES}/player/spectate/index.html`,
    file: "lobby.html",
    address: "/lobby",
  },
  // Rooms by link their hosts listed for anyone to join.
  games: {
    source: `${PAGES}/player/spectate/games.html`,
    file: "games.html",
    address: "/games",
  },
  // Rooms by link without a BAR account. A room's own address is /room/<id>.
  room: {
    source: `${PAGES}/player/spectate/room.html`,
    file: "room.html",
    address: "/room",
  },
  // The player in a frame of another website's page (docs/embedding.md).
  embed: {
    source: `${PAGES}/player/embed/index.html`,
    file: "embed/replay.html",
    address: "/embed/replay",
  },
  // A skirmish in such a frame.
  embedSkirmish: {
    source: `${PAGES}/player/embed-skirmish/index.html`,
    file: "embed/skirmish.html",
    address: "/embed/skirmish",
  },
  // A visitor's browser records replays for the site.
  contribute: {
    source: `${PAGES}/contribute/index.html`,
    file: "contribute.html",
    address: "/contribute",
  },
  // The host's 404 page. No script runs there.
  missing: { source: `${PAGES}/not-found/index.html`, file: "404.html", address: "/404" },
} satisfies Record<string, SitePage>;

export type PageName = keyof typeof SITE_PAGES;

// Redirected to the lobby for old links.
const OLD_ONLINE_ADDRESSES = ["/online", "/multiplayer"];

const OLD_SKIRMISH_ADDRESS = "/skirmish";

// Only on a site built with --online, and with --contribute.
const ONLINE_PAGES: readonly PageName[] = ["online", "room", "games"];
const CONTRIBUTE_PAGES: readonly PageName[] = ["contribute"];
export const OPTIONAL_PAGES = [...ONLINE_PAGES, ...CONTRIBUTE_PAGES];

/** The optional pages a site does without. */
export const pagesLeftOut = ({ online = false, contribute = false }): readonly PageName[] => [
  ...(online ? [] : ONLINE_PAGES),
  ...(contribute ? [] : CONTRIBUTE_PAGES),
];

export function pageAt(address: string): SitePage | undefined {
  return Object.values(SITE_PAGES).find((page) => page.address === address);
}

export const CODE = "code";

// The module those websites load (docs/embedding.md): they name its address, so it has no hash.
export const EMBED_MODULE = {
  source: `${PAGES}/player/embed/embed.mjs`,
  file: "embed/embed.mjs",
};

const BESIDE_PAGES: Record<string, string> = {
  [`${PAGES}/player/watch/manifest.webmanifest`]: "replays/watch.webmanifest",
};

const PAGE_FILES = new Map<string, string>(
  Object.values(SITE_PAGES).map((page) => [page.source, page.file]),
);

export function builtPath(path: string): string {
  const named = PAGE_FILES.get(path) ?? BESIDE_PAGES[path];
  if (named) return named;
  if (!path.startsWith(`${PAGES}/`)) return path;
  return `${CODE}/${path.slice(PAGES.length + 1)}`;
}

export function pageAddressOf(path: string): string | null {
  return Object.values(SITE_PAGES).find((page) => page.source === path)?.address ?? null;
}

export function pageAddresses(online: boolean, contribute = false) {
  return {
    watch: SITE_PAGES.watch.address,
    engine: SITE_PAGES.engine.address,
    skirmish: SITE_PAGES.skirmish.address,
    ...(online
      ? {
          online: SITE_PAGES.online.address,
          room: SITE_PAGES.room.address,
          games: SITE_PAGES.games.address,
        }
      : {}),
    ...(contribute ? { contribute: SITE_PAGES.contribute.address } : {}),
  };
}

export const START_PAGE = SITE_PAGES.landing.address;

// Served for a replay at /replays/watch/<id> by a rewrite, so the address stays. The pages name
// their code by absolute paths so that they work at that depth.
export const REPLAY_PAGES = [SITE_PAGES.watch, SITE_PAGES.engine];

// The root redirect is 302 because the landing page may change.
export function redirectsFile(online = false): string {
  const rewrites = REPLAY_PAGES.map((page) => `${page.address}/* ${page.address} 200`);
  const { online: lobby, room, skirmish } = SITE_PAGES;
  const play = `${OLD_SKIRMISH_ADDRESS} ${skirmish.address} 301`;
  const rooms = online
    ? [
        ...OLD_ONLINE_ADDRESSES.map((old) => `${old} ${lobby.address} 301`),
        `${room.address}/* ${room.address} 200`,
      ]
    : [];
  return [`/ ${START_PAGE} 302`, ...rewrites, play, ...rooms, ""].join("\n");
}
