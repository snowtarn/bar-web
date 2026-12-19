import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amzDateOf,
  authorization,
  encodeKey,
  getObject,
  hasObject,
  keysFromEnv,
  putObject,
} from "./s3.ts";

// AWS's own example of a signed request (Signature Version 4 for S3, "GET Object").
const EXAMPLE_KEYS = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};
const EMPTY_HASH = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

test("a request is signed as AWS's example is", () => {
  const header = authorization(
    {
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      headers: { range: "bytes=0-9" },
      payloadHash: EMPTY_HASH,
      amzDate: "20130524T000000Z",
      region: "us-east-1",
    },
    EXAMPLE_KEYS,
  );
  assert.equal(
    header,
    "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
  );
});

test("a key's segments are encoded, its slashes kept", () => {
  assert.equal(encodeKey("replays/a b/x(1).json"), "replays/a%20b/x%281%29.json");
});

test("the time is the signature's basic ISO form", () => {
  assert.equal(amzDateOf(new Date("2013-05-24T00:00:00.000Z")), "20130524T000000Z");
});

test("missing keys are named, never shown", () => {
  assert.throws(() => keysFromEnv({}), /AWS_ACCESS_KEY_ID is not set/);
  assert.throws(() => keysFromEnv({ AWS_ACCESS_KEY_ID: "a" }), /AWS_SECRET_ACCESS_KEY is not set/);
});

const BUCKET = { endpoint: "https://account.example", bucket: "data", region: "auto" };

// A bucket stand-in: answers by method and records the requests.
function bucket(answer: (method: string) => Response) {
  const asked: { url: string; method: string; headers: Record<string, string> }[] = [];
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    const method = init.method ?? "GET";
    asked.push({ url: url.href, method, headers: init.headers as Record<string, string> });
    return answer(method);
  }) as typeof fetch;
  return asked;
}

test("a write names its encoding and cache lifetime, and signs them", async () => {
  const asked = bucket(() => new Response(""));
  await putObject(BUCKET, EXAMPLE_KEYS, "a/h.bin.br", Uint8Array.of(1), {
    contentType: "application/octet-stream",
    contentEncoding: "br",
    cacheControl: "public, max-age=60",
  });
  const { url, headers } = asked[0] as (typeof asked)[0];
  assert.equal(url, "https://account.example/data/a/h.bin.br");
  assert.equal(headers["content-encoding"], "br");
  assert.equal(headers["cache-control"], "public, max-age=60");
  assert.match(headers.authorization as string, /SignedHeaders=cache-control;content-encoding;/);
});

test("an object that is not there is null, one that is comes with whether it was encoded", async () => {
  bucket(() => new Response("", { status: 404 }));
  assert.equal(await getObject(BUCKET, EXAMPLE_KEYS, "x"), null);
  assert.equal(await hasObject(BUCKET, EXAMPLE_KEYS, "x"), false);
  bucket(() => new Response("{}"));
  assert.deepEqual(await getObject(BUCKET, EXAMPLE_KEYS, "x"), {
    bytes: new TextEncoder().encode("{}"),
    encoded: false,
  });
  assert.equal(await hasObject(BUCKET, EXAMPLE_KEYS, "x"), true);
});
