// Upstream's engine releases and the engine BAR's launcher starts, read from text.

// What BAR's launcher downloads at start: the engine of each of its setups.
export const LAUNCHER_CONFIG = "https://launcher-config.beyondallreason.dev/config.json";

const RELEASE = /^([0-9a-f]+)\trefs\/tags\/(\d{4}\.\d{2}\.\d{2})(\^\{\})?$/;

const byVersion = (a, b) => a.localeCompare(b, "en", { numeric: true });

// `git ls-remote --tags` output as release -> commit, oldest first. An annotated tag's commit
// is on its peeled line (`^{}`), which follows the tag's.
export function releases(lsRemote) {
  const commits = new Map();
  for (const line of lsRemote.split("\n")) {
    const [, commit, tag] = line.match(RELEASE) ?? [];
    if (tag) commits.set(tag, commit);
  }
  return new Map([...commits].sort(([a], [b]) => byVersion(a, b)));
}

export function newerThan(tags, supported) {
  const newest = [...supported].sort(byVersion).at(-1);
  return tags.filter((tag) => byVersion(tag, newest) > 0);
}

// The launcher's config as [setup name, engine release], each pair once.
export function launcherEngines({ setups }) {
  const pairs = setups.flatMap(({ package: { display }, launch }) =>
    launch?.engine ? [`${display}\t${launch.engine.replace(/^recoil_/, "")}`] : [],
  );
  return [...new Set(pairs)].map((pair) => pair.split("\t"));
}
