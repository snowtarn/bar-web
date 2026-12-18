import assert from "node:assert/strict";
import { test } from "node:test";
import { amzDateOf, authorization, encodeKey, keysFromEnv } from "./s3.ts";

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
