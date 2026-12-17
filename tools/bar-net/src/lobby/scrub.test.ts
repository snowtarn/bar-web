import assert from "node:assert/strict";
import { test } from "node:test";
import { Scrubber } from "./scrub.ts";

test("replaces every secret, the longest first", () => {
  const scrubber = new Scrubber(["ab", "abc"]);
  scrubber.add("pw1");
  assert.equal(scrubber.scrub("abc ab pw1 x"), "<redacted> <redacted> <redacted> x");
});

test("ignores empty secrets", () => {
  assert.equal(new Scrubber([""]).scrub("text"), "text");
});

test("also replaces the letters-and-digits form of a secret", () => {
  assert.equal(new Scrubber(["a.b@c.de"]).scrub("no user abcde"), "no user <redacted>");
});
