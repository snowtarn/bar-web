// A file the page asked of one of the site's data sources that answered 404, and that it then
// read from a later source (pages/shared/data-sources.mjs: dev reads its own bucket first and
// production's after it), is no problem of the page's: the content store is meant to be
// incomplete in every source but the last.

// The address of `url` under each source after the one it is under (sources: folders, in the
// site's order), nearest first; none when it is under no source.
export function laterAddresses(url: string, sources: string[]): string[] {
  const at = sources.findIndex((source) => url.startsWith(source));
  if (at < 0) return [];
  const rest = url.slice(sources[at]?.length ?? 0);
  return sources.slice(at + 1).map((source) => source + rest);
}

// Whether the 404 for `url` was followed by an answer for the same file from a later source
// (`answered`: the addresses answered below 400).
export const foundLater = (url: string, sources: string[], answered: Set<string>) =>
  laterAddresses(url, sources).some((address) => answered.has(address));

// A file whose absence is itself an answer, so its 404 is no problem: a game version's list of
// packs or bundles (pages/player/data/bundles.mjs), which a data host has only for the versions
// they were made for (without packs the page takes the bundles, without those the files), and a texture's preview
// (renderer/ts/assets previews.ts), which recordings published before previews may lack in a
// bucket not given them since (the page draws the texture whole then).
export const isOptional = (url: string) =>
  /\/content\/((packs|bundles)\/[0-9a-f]{32}\.json|preview\/.+\.gz)$/.test(new URL(url).pathname);

// Whether the 404 for `url` is no problem: the file is optional, or a later source answered it.
export const notFoundCovered = (url: string, sources: string[], answered: Set<string>) =>
  isOptional(url) || foundLater(url, sources, answered);

// The line the browser logs to the console for each request answered 404, with the status's
// text where the server sent one ("404 (Not Found)") and without it over HTTP/2 ("404 ()").
export const NOT_FOUND_LINE =
  "[error] Failed to load resource: the server responded with a status of 404 ()";
const isNotFoundLine = (line: string) =>
  /^\[error\] Failed to load resource: the server responded with a status of 404 \((Not Found)?\)$/.test(
    line,
  );

// The console's `lines` less one 404 line for each of the `covered` 404s (an optional file, or
// one a later source answered).
export function withoutCovered(lines: string[], covered: number): string[] {
  let left = covered;
  return lines.filter((line) => !(isNotFoundLine(line) && left-- > 0));
}
