// A built site with the contribute page, whose simulation worker is a stand-in
// (recorder-stand-in.mjs): all but the engine is the real thing.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { buildSite, siteFiles } from "../../../pages/site/build-site.ts";
import { parseHeaders } from "../../../pages/site/site-headers.ts";
import { demoBytes } from "../../fixtures/player/replay-files.mjs";
import { CONTRIBUTE_API, ContributeStandIn, type OfferedGame } from "./contribute-stand-in.ts";
import { smallRecording } from "./small-recording.ts";
import { type StaticServer, startServer } from "./static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;
const FRAMES = 40;
const ENGINE = "2026.09.03";
const PACKAGES = [`${ENGINE}-i18-000000000001`, `${ENGINE}-i18-000000000002`] as const;

// Engine packages of a script only: the site names them, and nothing runs them.
function writeEngine(data: string, id: string): void {
  const script = "export default null;\n";
  const files = { "spring-headless.js": createHash("sha256").update(script).digest("hex") };
  const manifest = {
    ...{ id, engineVersion: ENGINE, engine: "spring-headless.js", wasm: "spring-headless.wasm" },
    ...{ widget: "widget.lua", mounts: {}, files },
  };
  const folder = join(data, "engine", id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "spring-headless.js"), script);
  writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest));
}

function writeReplay(path: string): void {
  const script = "[game]\n{\ngametype=A Game 1;\nmapname=Isidis crack 1.1;\n}\n";
  writeFileSync(path, gzipSync(demoBytes({ script, payloads: [] })));
}

const gameOf = (path: string, n: number): OfferedGame => ({
  id: String(n).repeat(32),
  file: "a game.sdfz",
  path,
  map: "Isidis crack 1.1",
  game: "A Game 1",
  engine: ENGINE,
  players: 2,
  minutes: 5.8,
});

export interface ContributeSite {
  address: string;
  standIn: ContributeStandIn;
  playTo(frame: number): void; // the game's last frame that comes
  close(): Promise<void>;
}

async function builtWithEngine(folder: string, upload: string): Promise<string> {
  const data = join(folder, "data");
  for (const id of PACKAGES) writeEngine(data, id);
  const host = await startServer(data, 0);
  const [engine, recorder] = PACKAGES;
  const base = `http://127.0.0.1:${host.port}/`;
  const site = join(folder, "site");
  await buildSite(REPO, site, {
    data: [base],
    builds: {
      builds: [`${base}engine/${engine}/`],
      recorders: [`${base}engine/${recorder}/`],
    },
    contribute: { api: CONTRIBUTE_API, upload },
  });
  await host.close();
  return site;
}

function putStandIns(site: string, folder: string): string {
  const worker = siteFiles(site).find((path) => /\/sim-worker-[^/]*\.mjs$/.test(path)) as string;
  copyFileSync(new URL("./recorder-stand-in.mjs", import.meta.url), join(site, worker));
  writeFileSync(join(site, "small-recording.gz"), smallRecording(FRAMES));
  const replay = join(folder, "replay.sdfz");
  writeReplay(replay);
  return replay;
}

// The site offers `games` games.
export async function contributeSite(games = 1): Promise<ContributeSite> {
  const folder = mkdtempSync(join(tmpdir(), "contribute-"));
  const standIn = new ContributeStandIn([]);
  const site = await builtWithEngine(folder, await standIn.start());
  const replay = putStandIns(site, folder);
  for (let n = 0; n < games; n++) standIn.games.push(gameOf(replay, n));
  const playTo = (end: number) =>
    writeFileSync(join(site, "play-to.json"), JSON.stringify({ end }));
  playTo(FRAMES);
  const siteHeaders = parseHeaders(readFileSync(join(site, "_headers"), "utf8"));
  const options = { isolation: false, siteHeaders, contribute: standIn };
  const server: StaticServer = await startServer(site, 0, undefined, options);
  return {
    address: `http://127.0.0.1:${server.port}/contribute`,
    standIn,
    playTo,
    async close() {
      standIn.close();
      await server.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
