import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type FailedRequest,
  isBackgroundRevalidation,
  isFetchAheadDropped,
  isObjectUrlAbort,
} from "./request-failures.ts";

const URL_A = "https://data.example/maps/a.minimap.br";
const aborted = (over: Partial<FailedRequest> = {}): FailedRequest => ({
  url: URL_A,
  errorText: "net::ERR_ABORTED",
  resourceType: "other",
  ...over,
});

test("an abort of the browser's own request for a file already answered is accepted", () => {
  assert.equal(isBackgroundRevalidation(aborted(), new Set([URL_A])), true);
});

test("an abort of a file never answered is not", () => {
  assert.equal(isBackgroundRevalidation(aborted(), new Set()), false);
});

test("an abort of the page's own fetch is not", () => {
  const failed = aborted({ resourceType: "fetch" });
  assert.equal(isBackgroundRevalidation(failed, new Set([URL_A])), false);
});

test("another failure is not", () => {
  const failed = aborted({ errorText: "net::ERR_CONNECTION_RESET" });
  assert.equal(isBackgroundRevalidation(failed, new Set([URL_A])), false);
});

test("an abort of the page's own object URL is accepted; another failure of one is not", () => {
  const blob = "blob:http://127.0.0.1:1/8bda37bd";
  assert.equal(isObjectUrlAbort(aborted({ url: blob, resourceType: "media" })), true);
  assert.equal(isObjectUrlAbort(aborted({ url: blob, errorText: "net::ERR_FAILED" })), false);
  assert.equal(isObjectUrlAbort(aborted()), false);
});

test("a fetch ahead that the landing page dropped is accepted; one that failed is not", () => {
  const fetched = (errorText: string) => aborted({ resourceType: "fetch", errorText });
  assert.equal(isFetchAheadDropped(fetched("net::ERR_ABORTED")), true);
  assert.equal(isFetchAheadDropped(fetched("net::ERR_CONNECTION_RESET")), false);
});
