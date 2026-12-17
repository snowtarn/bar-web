import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_HOST_PORT, HOST_CDP_ENV } from "./config.ts";
import { adHocName, parseOptions } from "./options.ts";
import { SUITE } from "./suite.ts";

const HOST_ENV = { [HOST_CDP_ENV]: "http://host.example:9222" };

test("defaults to all tests in host Chrome on the fixed port", () => {
  const options = parseOptions([], HOST_ENV);
  assert.equal(options.mode, "host");
  assert.equal(options.cdpUrl, "http://host.example:9222");
  assert.equal(options.port, DEFAULT_HOST_PORT);
  assert.deepEqual(options.tests, SUITE);
});

test("--cdp overrides the environment", () => {
  assert.equal(parseOptions(["--cdp", "http://other:1"], HOST_ENV).cdpUrl, "http://other:1");
});

test("host mode without an address says which variable to set", () => {
  assert.throws(() => parseOptions([], {}), new RegExp(HOST_CDP_ENV));
  assert.equal(parseOptions(["--cdp", "http://other:1"], {}).cdpUrl, "http://other:1");
});

test("--headless needs no host address", () => {
  assert.equal(parseOptions(["--headless"], {}).cdpUrl, undefined);
});

test("--headless picks a free port", () => {
  const options = parseOptions(["--headless", "adapter-smoke"], HOST_ENV);
  assert.equal(options.mode, "headless");
  assert.equal(options.port, 0);
  assert.deepEqual(
    options.tests.map((t) => t.name),
    ["adapter-smoke"],
  );
});

test("--screenshot applies to every test", () => {
  assert.ok(parseOptions(["--screenshot"], HOST_ENV).tests.every((t) => t.screenshot));
});

test("an ad-hoc page needs both --dir and --page", () => {
  const [page] = parseOptions(["--dir", "/srv", "--page", "a/b.html?x=1"], HOST_ENV).tests;
  assert.equal(page.dir, "/srv");
  assert.equal(page.path, "a/b.html?x=1");
  assert.throws(() => parseOptions(["--dir", "/srv"], HOST_ENV), /go together/);
});

test("an ad-hoc page's name is cut to a file name's length, kept apart by a hash", () => {
  assert.equal(adHocName("a/b.html?x=1"), "a_b.html_x_1");
  const long = (x: string) => `pages/p.html?${"shot=a:point:1:2:3&".repeat(20)}x=${x}`;
  const [a, b] = [adHocName(long("1")), adHocName(long("2"))];
  assert.equal(a.length, 160);
  assert.notEqual(a, b);
});

test("rejects unknown tests and bad numbers", () => {
  assert.throws(() => parseOptions(["nope"], HOST_ENV), /unknown test "nope"/);
  assert.throws(() => parseOptions(["--port", "x"], HOST_ENV), /--port/);
});

test("--profile is resolved and needs --headless; --pass-through takes a URL path", () => {
  const options = parseOptions(
    ["--headless", "--profile", "/p", "--pass-through", "/content/"],
    HOST_ENV,
  );
  assert.equal(options.profile, "/p");
  assert.equal(options.passThrough, "/content/");
  assert.throws(() => parseOptions(["--profile", "/p"], HOST_ENV), /goes with --headless/);
  assert.equal(parseOptions([], HOST_ENV).isolation, true);
  assert.equal(parseOptions(["--no-isolation"], HOST_ENV).isolation, false);
  assert.equal(parseOptions([], HOST_ENV).debug, false);
  assert.equal(parseOptions(["--debug"], HOST_ENV).debug, true);
});

test("--browser picks Firefox or WebKit for a headless run only", () => {
  assert.equal(parseOptions(["--headless"], HOST_ENV).browser, "chromium");
  assert.equal(parseOptions(["--headless", "--browser", "firefox"], HOST_ENV).browser, "firefox");
  assert.throws(() => parseOptions(["--browser", "webkit"], HOST_ENV), /goes with --headless/);
  assert.throws(
    () => parseOptions(["--headless", "--browser", "safari"], HOST_ENV),
    /must be one of/,
  );
});

test("--drop-folder is resolved and needs headless Chromium", () => {
  const options = parseOptions(["--headless", "--drop-folder", "/bar/data"], HOST_ENV);
  assert.equal(options.dropFolder, "/bar/data");
  assert.throws(() => parseOptions(["--drop-folder", "/bar/data"], HOST_ENV), /needs --headless/);
  assert.throws(
    () => parseOptions(["--headless", "--browser", "webkit", "--drop-folder", "/d"], HOST_ENV),
    /needs --headless/,
  );
});

test("--choose-folder is resolved, in any headless browser", () => {
  const options = parseOptions(
    ["--headless", "--browser", "webkit", "--choose-folder", "/bar/data"],
    HOST_ENV,
  );
  assert.equal(options.chooseFolder, "/bar/data");
  assert.throws(() => parseOptions(["--choose-folder", "/bar/data"], HOST_ENV), /needs --headless/);
});

test("--alloc cpu and --cpu-throttle measure the page's CPU, slowed down", () => {
  const options = parseOptions(["--headless", "--alloc", "cpu", "--cpu-throttle", "4"], HOST_ENV);
  assert.equal(options.alloc, "cpu");
  assert.equal(options.cpuThrottle, 4);
  assert.equal(options.gesture, false);
  assert.throws(() => parseOptions(["--alloc", "time"], HOST_ENV), /--alloc must be/);
});

test("--cold, --net-mbit, --request-log and --storage describe a first visit over a link", () => {
  const options = parseOptions(
    [
      "--cold",
      "--net-mbit",
      "50",
      "--net-latency",
      "20",
      "--request-log",
      "/tmp/r.jsonl",
      "--storage",
    ],
    HOST_ENV,
  );
  assert.equal(options.cold, true);
  assert.equal(options.netMbit, 50);
  assert.equal(options.netLatencyMs, 20);
  assert.equal(options.requestLog, "/tmp/r.jsonl");
  assert.equal(options.storage, true);
});

test("--cold needs the host's kept profile", () => {
  assert.throws(() => parseOptions(["--headless", "--cold"], HOST_ENV), /--cold/);
});

test("--upstream stands in for a data host and needs its cache folder", () => {
  const options = parseOptions(
    ["--headless", "--upstream", "https://data.example/", "--upstream-cache", "/c"],
    HOST_ENV,
  );
  assert.deepEqual(options.upstream, { url: "https://data.example/", cache: "/c" });
  assert.throws(
    () => parseOptions(["--upstream", "https://data.example/"], HOST_ENV),
    /go together/,
  );
});
