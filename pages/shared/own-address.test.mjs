import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AddressRefused,
  allowedAddress,
  allowedOrigins,
  allowedOrNull,
  MAX_ADDRESS_LENGTH,
  ownOrigin,
} from "./own-address.mjs";

const HERE = "https://bar.example/landing/";
const SITE = { data: "https://data.example/" };
const ORIGINS = allowedOrigins(HERE, SITE);
const char = (code) => String.fromCharCode(code);

const allowed = (value, rule = {}) => allowedAddress(value, HERE, { origins: ORIGINS, ...rule });
const refused = (value, rule = {}) => assert.throws(() => allowed(value, rule), AddressRefused);

test("the allowed origins are the page's own and those site.json names", () => {
  const versions = [{ version: "2026.09.03", build: "https://build.example/e/" }];
  const site = { ...SITE, engine: { versions, index: "/replays/e.json" } };
  assert.deepEqual(allowedOrigins(HERE, site), [
    "https://bar.example",
    "https://data.example",
    "https://build.example",
  ]);
  assert.deepEqual(allowedOrigins(HERE, {}), ["https://bar.example"]);
  assert.deepEqual(ownOrigin(HERE), ["https://bar.example"]);
});

test("site.json cannot name a script scheme or a login as an origin", () => {
  const versions = [{ build: "https://u:p@build.example/" }];
  const site = { data: "javascript:alert(1)//", engine: { versions } };
  assert.deepEqual(allowedOrigins(HERE, site), ["https://bar.example"]);
});

test("paths and whole addresses on allowed origins are taken, made whole", () => {
  assert.equal(allowed("/recordings/a/"), "https://bar.example/recordings/a/");
  assert.equal(allowed("../watch/index.html"), "https://bar.example/watch/index.html");
  assert.equal(allowed("https://data.example/content/"), "https://data.example/content/");
  assert.equal(allowed("/r/?t=1:00"), "https://bar.example/r/?t=1:00");
});

const HOSTILE = [
  ["a script link", "javascript:alert(document.domain)//"],
  ["a script link in capitals", "JavaScript:alert(1)"],
  ["a data address", "data:text/html,<script>alert(1)</script>"],
  ["a blob on our own origin", "blob:https://bar.example/0b4c5d2e"],
  ["a file", "file:///etc/passwd"],
  ["another origin", "https://evil.example/m.json"],
  ["a protocol-relative address", "//evil.example/m.json"],
  ["another port", "https://bar.example:8443/x"],
  ["plain http to our own host", "http://bar.example/x"],
  ["a user name before our host", "https://bar.example@evil.example/"],
  ["our host as a user name", "https://data.example:pw@evil.example/"],
  ["credentials on our own origin", "https://user:pw@bar.example/"],
  ["an encoded at sign", "https://bar.example%40evil.example/"],
  ["backslashes", "/\\evil.example/x"],
  ["a backslash scheme trick", "https:\\\\evil.example"],
  ["a tab inside the scheme", `java${char(9)}script:alert(1)`],
  ["a newline inside the scheme", `java${char(10)}script:alert(1)`],
  ["leading whitespace", ` ${char(1)}javascript:alert(1)`],
  ["a space in a path", "/recordings/a b/"],
  ["a no-break space", `/x${char(0xa0)}/`],
  ["a line separator", `/x${char(0x2028)}/`],
  ["a byte order mark", `${char(0xfeff)}javascript:alert(1)`],
  ["a NUL", `/x${char(0)}/`],
  ["nothing", ""],
  ["not a string", undefined],
  ["too long", `/${"a".repeat(MAX_ADDRESS_LENGTH)}`],
  ["a scheme-relative host with a port", "//bar.example:1/"],
];

for (const [name, value] of HOSTILE)
  test(`refused: ${name}`, () => {
    refused(value);
  });

test("an encoded script scheme stays a path on our origin", () => {
  assert.equal(
    allowed("%6Aavascript:alert(1)"),
    "https://bar.example/landing/%6Aavascript:alert(1)",
  );
});

test("a shape refuses an address of the wrong kind", () => {
  refused("/recordings/a", { shape: "directory" });
  refused("/m.js", { shape: "json" });
  refused("/engine/x.wasm", { shape: "script" });
  assert.equal(allowed("/engine/x.mjs", { shape: "script" }), "https://bar.example/engine/x.mjs");
  assert.equal(allowed("/m.json?v=1", { shape: "json" }), "https://bar.example/m.json?v=1");
});

test("own origin only: the data origin is refused", () => {
  const rule = { origins: ownOrigin(HERE) };
  assert.throws(() => allowedAddress("https://data.example/x.mjs", HERE, rule), AddressRefused);
});

test("a refusal names what and why, not the address", () => {
  assert.throws(
    () => allowed("https://evil.example/", { what: "rec=" }),
    (error) =>
      error.what === "rec=" && error.message === "rec= refused: the origin https://evil.example",
  );
});

test("allowedOrNull answers a refused address with null", () => {
  const rule = { origins: ownOrigin(HERE) };
  assert.equal(allowedOrNull("/views", HERE, rule), "https://bar.example/views");
  assert.equal(allowedOrNull("https://other.example/views", HERE, rule), null);
  assert.equal(allowedOrNull(undefined, HERE, rule), null);
});
