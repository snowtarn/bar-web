// Do our engine patches still apply to a commit of upstream's? Fetches that commit and the
// submodules it pins into a scratch checkout, which borrows the objects of the engine clone
// when there is one, so that the clone is only read and little is downloaded.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const git = (dir, args, env = {}) =>
  execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const has = (dir, commit) => spawnSync("git", ["-C", dir, "cat-file", "-e", commit]).status === 0;

// The repositories a series patches and their patches in the order they apply, as
// scripts/engine-patches.sh lists them.
export function targets(seriesDir, barbDir) {
  const barb = ["generic-wrappers.patch", "barb.patch"].map((name) => join(barbDir, name));
  return [
    [".", [join(seriesDir, "recoil.patch")]],
    ["rts/lib/streflop", [join(seriesDir, "streflop.patch")]],
    ["tools/pr-downloader", [join(seriesDir, "pr-downloader.patch")]],
    ["AI/Skirmish/BARb", barb.filter(existsSync)],
  ].filter(([, patches]) => patches.length);
}

// A repository at `dir` that holds `commit`; `local` lends it its objects.
function fetchInto(dir, { url, commit, local }) {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "--quiet"]);
  if (local && existsSync(join(local, ".git"))) {
    const objects = git(local, ["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
    writeFileSync(join(dir, ".git/objects/info/alternates"), `${objects}\n`);
  }
  if (!has(dir, commit)) git(dir, ["fetch", "--quiet", "--depth", "1", "--no-tags", url, commit]);
}

const pinned = (engine, commit, path) =>
  path === "." ? commit : git(engine, ["rev-parse", `${commit}:${path}`]);

// The engine at `commit` in `dir` with the submodules in `paths`; returns path -> commit.
export function checkout(dir, { url, commit, local, paths }) {
  fetchInto(dir, { url, commit, local });
  const commits = new Map([[".", commit]]);
  for (const path of paths.filter((p) => p !== ".")) {
    const key = `submodule.${path}.url`;
    const source = git(dir, ["config", "--blob", `${commit}:.gitmodules`, key]);
    commits.set(path, pinned(dir, commit, path));
    fetchInto(join(dir, path), {
      url: source,
      commit: commits.get(path),
      local: local && join(local, path),
    });
  }
  return commits;
}

// Each patch applied in turn to `commit`'s tree in a scratch index: [patch, state], where state
// is "applies", git's complaints, or "not tried" after one that failed.
export function tryPatches(dir, commit, patches) {
  const env = { GIT_INDEX_FILE: join(dir, ".git", "drift-index") };
  git(dir, ["read-tree", commit], env);
  let failed = false;
  const states = patches.map((patch) => {
    if (failed) return [patch, "not tried"];
    try {
      git(dir, ["apply", "--cached", "--whitespace=nowarn", patch], env);
      return [patch, "applies"];
    } catch (error) {
      failed = true;
      return [patch, complaints(error.stderr)];
    }
  });
  rmSync(env.GIT_INDEX_FILE, { force: true });
  return states;
}

// git's "patch failed: <file>:<line>" lines, or all it says when there is none.
export function complaints(stderr) {
  const hunks = [...stderr.matchAll(/^error: patch failed: (.+)$/gm)].map((m) => m[1]);
  return hunks.length ? `fails at ${hunks.join(", ")}` : stderr.trim();
}
