// shared/data-sources.mjs sourceFetch for an http content source, except rapid's versions.gz:
// each store lists only its own games, so the first store's index would hide the others'. The
// index is the union of the stores' indexes, gzipped as the engine reads it.

import { sourceFetch } from "../../shared/data-sources.mjs";
import { gunzip, gzipText } from "../data/gzip.mjs";
import { VERSIONS_PATH } from "../data/rapid.mjs";

const NOT_FOUND = 404;

const withoutSlash = (base) => base.replace(/\/$/, "");

export function unionOfVersions(texts) {
  const lines = texts.flatMap((text) => text.split("\n")).filter((line) => line.trim() !== "");
  return `${[...new Set(lines)].join("\n")}\n`;
}

async function only(answers, kept) {
  await Promise.all(answers.filter((a) => a !== kept).map((a) => a.body?.cancel()));
  return kept;
}

const versionsText = async (answer) => new TextDecoder().decode(await gunzip(await answer.blob()));

// A store that fails is not hidden: any answer other than a success or 404 wins.
async function unitedAnswer(answers) {
  const failed = answers.find((a) => !a.ok && a.status !== NOT_FOUND);
  if (failed) return only(answers, failed);
  const found = answers.filter((a) => a.ok);
  if (found.length === 0) return only(answers, answers.at(-1));
  await Promise.all(answers.filter((a) => !a.ok).map((a) => a.body?.cancel()));
  const text = unionOfVersions(await Promise.all(found.map(versionsText)));
  return new Response(await gzipText(text), { headers: { "content-type": "application/gzip" } });
}

export function storeFetch(source, fetchFn = fetch) {
  const fetchOne = sourceFetch(source, fetchFn);
  if (source?.kind !== "http" || !source.fallbacks?.length) return fetchOne;
  const stores = [source.base, ...source.fallbacks].map(withoutSlash);
  const indexes = stores.map((store) => `${store}/${VERSIONS_PATH}`);
  return async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url !== indexes[0] || (init?.method ?? "GET") !== "GET") return fetchOne(input, init);
    return unitedAnswer(await Promise.all(indexes.map((index) => fetchFn(index, init))));
  };
}
