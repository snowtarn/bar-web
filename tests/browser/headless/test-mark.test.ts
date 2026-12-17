// Our tools' browsers carry the test mark in their user agent, so the site's usage statistics
// count their sessions as automated (pages/usage/events.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchHeadless, TEST_AGENT } from "../src/browser.ts";

for (const profile of [false, true])
  test(`a headless Chromium${profile ? " with a kept profile" : ""} says it is ours`, async () => {
    const dir = profile ? `${process.env.TMPDIR ?? "/tmp"}/test-mark-${process.pid}` : undefined;
    const session = await launchHeadless({ profile: dir });
    try {
      await session.page.goto("about:blank");
      const agent = await session.page.evaluate(() => navigator.userAgent);
      assert.ok(agent.endsWith(` ${TEST_AGENT}`), agent);
    } finally {
      await session.close();
    }
  });
