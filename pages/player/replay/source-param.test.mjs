import assert from "node:assert/strict";
import { test } from "node:test";
import { sourceFromParams } from "./source-param.mjs";

const source = (query) => sourceFromParams(new URLSearchParams(query));

test("the dev server's content directory is the default source", () => {
  assert.deepEqual(source(""), { kind: "http", base: "/content" });
  assert.deepEqual(sourceFromParams(new URLSearchParams(), "/c"), { kind: "http", base: "/c" });
});

test("folder and OPFS sources are named in the address", () => {
  assert.deepEqual(source("source=folder"), { kind: "folder" });
  assert.deepEqual(source("source=opfs:bar-web-content/content"), {
    kind: "opfs",
    path: "bar-web-content/content",
  });
  assert.throws(() => source("source=s3"), /unknown source=s3/);
});

test("the dev source names the stores asked after its own, when the site has any", () => {
  const params = new URLSearchParams();
  assert.deepEqual(sourceFromParams(params, "/c", ["https://more.example/content/"]), {
    kind: "http",
    base: "/c",
    fallbacks: ["https://more.example/content/"],
  });
  assert.deepEqual(sourceFromParams(params, "/c", []), { kind: "http", base: "/c" });
});
