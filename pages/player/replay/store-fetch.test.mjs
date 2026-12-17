import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzip, gzipText } from "../data/gzip.mjs";
import { VERSIONS_PATH } from "../data/rapid.mjs";
import { storeFetch, unionOfVersions } from "./store-fetch.mjs";

const DEV = "https://dev.example/content";
const PROD = "https://prod.example/content";
const HTTP = { kind: "http", base: DEV, fallbacks: [PROD] };

const versionsLine = (n) => `byar:test-${n},md5${n},,Beyond All Reason test-${n}`;

// Stores answering from `files` (address -> text, versions.gz gzipped), else `missing`, keeping
// what they were asked.
async function stores(files, missing = 404) {
  const held = new Map();
  for (const [url, text] of Object.entries(files))
    held.set(url, url.endsWith(".gz") ? await gzipText(text) : text);
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(String(url));
    const body = held.get(String(url));
    return body === undefined ? new Response("", { status: missing }) : new Response(body);
  };
  return { fetchFn, asked };
}

const readVersions = async (answer) => new TextDecoder().decode(await gunzip(await answer.blob()));

test("the versions index lists the games of every store, the first store's first", async () => {
  const { fetchFn } = await stores({
    [`${DEV}/${VERSIONS_PATH}`]: `${versionsLine(1)}\n${versionsLine(2)}\n`,
    [`${PROD}/${VERSIONS_PATH}`]: `${versionsLine(2)}\n${versionsLine(3)}\n`,
  });
  const answer = await storeFetch(HTTP, fetchFn)(`${DEV}/${VERSIONS_PATH}`);
  assert.equal(
    await readVersions(answer),
    `${versionsLine(1)}\n${versionsLine(2)}\n${versionsLine(3)}\n`,
  );
});

test("a store without a versions index adds nothing; none at all answers 404", async () => {
  const one = await stores({ [`${PROD}/${VERSIONS_PATH}`]: `${versionsLine(3)}\n` });
  const answer = await storeFetch(HTTP, one.fetchFn)(`${DEV}/${VERSIONS_PATH}`);
  assert.equal(await readVersions(answer), `${versionsLine(3)}\n`);
  const none = await stores({});
  assert.equal((await storeFetch(HTTP, none.fetchFn)(`${DEV}/${VERSIONS_PATH}`)).status, 404);
});

test("a store that fails the versions index is the answer", async () => {
  const { fetchFn } = await stores({}, 503);
  assert.equal((await storeFetch(HTTP, fetchFn)(`${DEV}/${VERSIONS_PATH}`)).status, 503);
});

test("other files keep the 404 rule: the next store only where the first lacks it", async () => {
  const { fetchFn, asked } = await stores({ [`${PROD}/packages/a.sdp`]: "a" });
  const answer = await storeFetch(HTTP, fetchFn)(`${DEV}/packages/a.sdp`);
  assert.equal(await answer.text(), "a");
  assert.deepEqual(asked, [`${DEV}/packages/a.sdp`, `${PROD}/packages/a.sdp`]);
});

test("one store, or a folder, is read as it is", async () => {
  const { fetchFn } = await stores({});
  assert.equal(storeFetch({ kind: "http", base: DEV }, fetchFn), fetchFn);
  assert.equal(storeFetch({ kind: "folder" }, fetchFn), fetchFn);
});

test("the union keeps each line once and drops empty lines", () => {
  assert.equal(unionOfVersions(["a\nb\n", "\nb\nc"]), "a\nb\nc\n");
});
