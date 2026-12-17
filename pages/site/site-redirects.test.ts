import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRedirects, redirectFor } from "./site-redirects.ts";

const RULES = parseRedirects(
  ["# old addresses", "/ /replays 302", "/old/page/* /page 301", "/fixed /page?x=1 301", ""].join(
    "\n",
  ),
);

test("a redirect file's lines, with 302 when no code is given", () => {
  assert.deepEqual(parseRedirects("/a /b"), [{ source: "/a", destination: "/b", status: 302 }]);
  assert.equal(RULES.length, 3);
});

test("an exact source matches only its path", () => {
  assert.deepEqual(redirectFor(RULES, "/", ""), { location: "/replays", status: 302 });
  assert.equal(redirectFor(RULES, "/other", ""), null);
});

test("a splat matches what starts with it, and the query goes along", () => {
  assert.deepEqual(redirectFor(RULES, "/old/page/", "?rec=/r/&t=2:00"), {
    location: "/page?rec=/r/&t=2:00",
    status: 301,
  });
  assert.equal(redirectFor(RULES, "/old/page/index.html", "")?.location, "/page");
});

test("a destination with its own query keeps it", () => {
  assert.equal(redirectFor(RULES, "/fixed", "?y=2")?.location, "/page?x=1");
});

test("a line without a destination is refused", () => {
  assert.throws(() => parseRedirects("/lonely"), /not a redirect/);
});
