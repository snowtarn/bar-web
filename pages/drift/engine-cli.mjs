// Is there an engine release we do not follow yet, and do our patches still apply to it?
// Lists upstream's releases newer than our series, names the engine of each setup of BAR's
// launcher, and tries our newest series (or ENGINE_VERSION's) on the newest release or a given
// one. Builds nothing and changes nothing. Exit status 1 when a patch does not apply or BAR's
// launcher starts an engine we have no series for.
//
// Usage: node pages/drift/engine-cli.mjs [release tag]
//   RECOIL_DIR   the engine clone whose objects are borrowed (default ~/bar-web/repos/recoil)

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkout, targets, tryPatches } from "./patches.mjs";
import { LAUNCHER_CONFIG, launcherEngines, newerThan, releases } from "./releases.mjs";

const ENGINE = fileURLToPath(new URL("../../engine/", import.meta.url));
const SCRIPTS = fileURLToPath(new URL("../../scripts/", import.meta.url));
const script = (name) => join(SCRIPTS, name);

const supportedVersions = () =>
  execFileSync(script("engine-versions.sh"), { encoding: "utf8" }).split("\n").filter(Boolean);

const upstreamUrl = (version) =>
  readFileSync(join(ENGINE, "versions", version, "upstream.txt"), "utf8").match(/^url (\S+)/m)[1];

const engineClone = () =>
  process.env.RECOIL_DIR ??
  join(process.env.BAR_WEB_ROOT ?? join(homedir(), "bar-web"), "repos/recoil");

async function launcher() {
  const response = await fetch(LAUNCHER_CONFIG);
  if (!response.ok) throw new Error(`${response.status} for ${LAUNCHER_CONFIG}`);
  return launcherEngines(await response.json());
}

// The version's series as if it were written for `tag`: a copy whose upstream.txt names it.
function retargeted(work, version, tag, commit) {
  const series = join(work, "series");
  cpSync(join(ENGINE, "versions", version), series, { recursive: true });
  writeFileSync(
    join(series, "upstream.txt"),
    `url ${upstreamUrl(version)}\ntag ${tag}\ncommit ${commit}\n`,
  );
  return series;
}

// The repository's own checks on the scratch checkout: true when they pass.
function ownCheck(name, engine, env) {
  const run = spawnSync(script(name), ["check", engine], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  console.log(`${name} check: ${run.status === 0 ? "passes" : "fails"}`);
  if (run.status !== 0) console.log(run.stderr.trim().replace(/^/gm, "  "));
  return run.status === 0;
}

function downloadedKb(dirs) {
  return dirs.reduce((sum, dir) => {
    const stats = execFileSync("git", ["-C", dir, "count-objects", "-v"], { encoding: "utf8" });
    const sizes = [...stats.matchAll(/^size(?:-pack)?: (\d+)$/gm)];
    return sum + sizes.reduce((kb, [, size]) => kb + Number(size), 0);
  }, 0);
}

// Returns the number of patches that do not apply.
function checkRelease(work, { version, tag, commit }) {
  const barb = join(ENGINE, "barb", version);
  const series = retargeted(work, version, tag, commit);
  const list = targets(series, barb);
  const engine = join(work, "engine");
  const paths = list.map(([path]) => path);
  const url = upstreamUrl(version);
  const commits = checkout(engine, { url, commit, local: engineClone(), paths });
  console.log(`\nour ${version} patches on ${tag}:`);
  let failures = 0;
  for (const [path, patches] of list) {
    for (const [patch, state] of tryPatches(join(engine, path), commits.get(path), patches)) {
      console.log(`  ${basename(patch)} (${path}): ${state}`);
      failures += state === "applies" ? 0 : 1;
    }
  }
  const env = { ENGINE_PATCHES_DIR: series, BARB_PATCHES_DIR: barb };
  ownCheck("engine-patches.sh", engine, env);
  if (paths.includes("AI/Skirmish/BARb")) ownCheck("barb-patch.sh", engine, env);
  console.log(`downloaded ${downloadedKb(paths.map((p) => join(engine, p)))} KiB`);
  return failures;
}

async function main(wanted) {
  const supported = supportedVersions();
  const version = process.env.ENGINE_VERSION ?? supported.at(-1);
  const url = upstreamUrl(version);
  const tags = releases(
    execFileSync("git", ["ls-remote", "--tags", url], { encoding: "utf8", maxBuffer: 1 << 26 }),
  );
  const tag = wanted ?? [...tags.keys()].at(-1);
  if (!tags.has(tag)) throw new Error(`${url} has no release ${tag}`);
  const newer = newerThan([...tags.keys()], supported);
  console.log(`we follow: ${supported.join(" ")}`);
  console.log(`newer upstream releases (${url}): ${newer.join(" ") || "none"}`);
  console.log(`BAR's launcher (${LAUNCHER_CONFIG}):`);
  let missing = 0;
  for (const [setup, engine] of await launcher()) {
    const known = supported.includes(engine);
    console.log(`  ${setup}: ${engine}${known ? "" : "  BREAKS we have no patches for it"}`);
    missing += known ? 0 : 1;
  }
  const work = mkdtempSync(join(tmpdir(), "engine-drift-"));
  try {
    const failures = checkRelease(work, { version, tag, commit: tags.get(tag) });
    process.exitCode = failures || missing ? 1 : 0;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await main(process.argv[2]);
