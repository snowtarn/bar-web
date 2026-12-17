// The feedback form in a real browser, end to end against the dev server's
// endpoint: nothing is posted until Send; what is shown in an attachment is what is
// written; the draft survives closing the dialog; keys typed in the form stay in it; a
// refusal shows an error toast and keeps the text; Escape closes; a site without the
// endpoint says it takes no feedback.
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { launchHeadless } from "../src/browser.ts";
import { FEEDBACK_FOLDER } from "../src/feedback.ts";
import { startServer } from "../src/static-server.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

const PAGE = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/pages/ui/ui.css">
<script type="module">
  import { mountFeedback } from "/pages/ui/feedback/index.mjs";
  import { deviceAttachments } from "/pages/ui/feedback/attachments.mjs";
  import { mountToasts } from "/pages/ui/toasts.mjs";
  const toasts = mountToasts(document.body);
  window.keys = [];
  addEventListener("keydown", (e) => window.keys.push(e.key));
  window.feedback = mountFeedback(document.body, {
    attachments: () => deviceAttachments(globalThis),
    toast: (spec) => toasts.show(spec),
  });
  window.ready = true;
</script>`;

function makeSite(): string {
  const root = mkdtempSync(join(tmpdir(), "feedback-site-"));
  symlinkSync(join(REPO, "pages"), join(root, "pages"));
  writeFileSync(join(root, "index.html"), PAGE);
  return root;
}

const reports = (root: string) => {
  try {
    return readdirSync(join(root, FEEDBACK_FOLDER)).map((name) =>
      JSON.parse(readFileSync(join(root, FEEDBACK_FOLDER, name), "utf8")),
    );
  } catch {
    return [];
  }
};

async function withForm(
  fn: (page: Page, root: string) => Promise<void>,
  postsPerWindow = 100,
  endpoint = true,
): Promise<void> {
  const root = makeSite();
  const server = await startServer(root, 0, undefined, {
    feedback: endpoint ? { limits: { postsPerWindow } } : undefined,
  });
  const session = await launchHeadless();
  try {
    await session.page.goto(`http://localhost:${server.port}/index.html`);
    await session.page.waitForFunction(() => (window as { ready?: boolean }).ready);
    await session.page.evaluate(() => localStorage.clear());
    await session.page.evaluate(() => (window as unknown as Opener).feedback.set(true));
    await fn(session.page, root);
  } finally {
    await session.close();
    await server.close();
    rmSync(root, { recursive: true });
  }
}

interface Opener {
  feedback: { set(on: boolean): void; open: boolean };
}

const toastText = async (page: Page) =>
  (await page.locator("#toasts .toast").first().textContent()) ?? "";

test("a report is posted only on Send, and what is written is what was shown", async () => {
  await withForm(async (page, root) => {
    await page.getByLabel("Feature").check({ force: true });
    await page.fill("#feedback textarea", "Please add a <b>pause</b> key");
    await page.fill("#feedback input.contact", "me@example.org");
    await page.waitForTimeout(300);
    assert.equal(reports(root).length, 0, "nothing is sent while typing");
    const shown = await page.locator("#feedback details.attachment pre").first().textContent();
    await page.click("#feedback .send");
    await page.waitForSelector("#toasts .toast");
    assert.match(await toastText(page), /sent/);
    const [saved] = reports(root);
    assert.equal(saved.report.kind, "request");
    assert.equal(saved.report.text, "Please add a <b>pause</b> key");
    assert.equal(saved.report.contact, "me@example.org");
    assert.equal(saved.report.attachments.device, shown);
    assert.equal(await page.evaluate(() => (window as unknown as Opener).feedback.open), false);
  });
});

test("an unticked attachment is not sent", async () => {
  await withForm(async (page, root) => {
    await page.fill("#feedback textarea", "x");
    await page.uncheck('#feedback [data-attachment="device"]');
    await page.click("#feedback .send");
    await page.waitForSelector("#toasts .toast");
    assert.equal("attachments" in reports(root)[0].report, false);
  });
});

test("the draft survives closing the dialog, and a reload", async () => {
  await withForm(async (page) => {
    await page.fill("#feedback textarea", "half a thought");
    await page.click("#feedback .close");
    await page.evaluate(() => (window as unknown as Opener).feedback.set(true));
    assert.equal(await page.inputValue("#feedback textarea"), "half a thought");
    await page.reload();
    await page.waitForFunction(() => (window as { ready?: boolean }).ready);
    await page.evaluate(() => (window as unknown as Opener).feedback.set(true));
    assert.equal(await page.inputValue("#feedback textarea"), "half a thought");
  });
});

test("keys typed in the form do not reach the page, and Escape closes it", async () => {
  await withForm(async (page) => {
    await page.click("#feedback textarea");
    await page.keyboard.type("wasd m");
    assert.deepEqual(await page.evaluate(() => (window as { keys?: string[] }).keys), []);
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => (window as unknown as Opener).feedback.open), false);
  });
});

test("a refusal shows an error and keeps the text", async () => {
  await withForm(async (page, root) => {
    await page.fill("#feedback textarea", "first");
    await page.click("#feedback .send");
    await page.waitForSelector("#toasts .toast.info");
    await page.evaluate(() => (window as unknown as Opener).feedback.set(true));
    await page.fill("#feedback textarea", "second");
    await page.click("#feedback .send");
    await page.waitForSelector("#toasts .toast.error");
    assert.match(
      (await page.locator("#toasts .toast.error").textContent()) ?? "",
      /Too many reports/,
    );
    assert.equal(await page.inputValue("#feedback textarea"), "second");
    assert.equal(reports(root).length, 1);
  }, 1);
});

test("an empty text is not posted", async () => {
  await withForm(async (page, root) => {
    await page.click("#feedback .send");
    assert.match((await page.locator("#feedback .problem").textContent()) ?? "", /Write/);
    assert.equal(reports(root).length, 0);
  });
});

test("by keyboard alone: type into the focused text, send with Enter on the button", async () => {
  await withForm(async (page, root) => {
    await page.keyboard.type("typed without a mouse"); // the text has the focus on opening
    await page.focus("#feedback .send");
    await page.keyboard.press("Enter");
    await page.waitForSelector("#toasts .toast.info");
    assert.equal(reports(root)[0].report.text, "typed without a mouse");
  });
});

test("a site that names no feedback address says so and keeps the text", async () => {
  await withForm(
    async (page) => {
      await page.fill("#feedback textarea", "kept");
      await page.click("#feedback .send");
      await page.waitForSelector("#toasts .toast.error");
      assert.match(await toastText(page), /does not take feedback/);
      assert.equal(await page.inputValue("#feedback textarea"), "kept");
    },
    100,
    false,
  );
});

test("the form offers a feature and a bug, a feature first and chosen", async () => {
  await withForm(async (page) => {
    const labels = await page.locator("#feedback .kinds label").allTextContents();
    assert.deepEqual(labels, ["Feature", "Bug"]);
    assert.equal(await page.getByLabel("Feature").isChecked(), true);
  });
});

test("a bug is sent as the kind bug", async () => {
  await withForm(async (page, root) => {
    await page.getByLabel("Bug").check({ force: true });
    await page.fill("#feedback textarea", "It stalls");
    await page.click("#feedback .send");
    await page.waitForSelector("#toasts .toast");
    assert.equal(reports(root)[0].report.kind, "bug");
  });
});
