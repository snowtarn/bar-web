import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMITS, lengthOf, validString } from "./limits.mjs";
import { bodyOf, buildReport, reportProblem, sendProblem } from "./report.mjs";

const draft = (part = {}) => ({ kind: "bug", text: "It stalls", contact: "", ...part });

test("a report is the trimmed draft with the attachments that were chosen", () => {
  const report = buildReport(draft({ text: "  It stalls \n", contact: " me " }), {
    device: "BAR",
    debug: "",
  });
  assert.deepEqual(report, {
    format: "bar-feedback",
    version: 1,
    kind: "bug",
    text: "It stalls",
    contact: "me",
    attachments: { device: "BAR" },
  });
});

test("without a contact or an attachment the report has neither", () => {
  const report = buildReport(draft());
  assert.equal("contact" in report, false);
  assert.equal("attachments" in report, false);
});

test("a built report is valid", () => {
  assert.equal(reportProblem(buildReport(draft(), { position: "frame 5" })), null);
});

test("the report's rule names what is wrong", () => {
  const good = buildReport(draft());
  assert.match(reportProblem({ ...good, kind: "idea" }) ?? "", /kind/);
  assert.match(reportProblem({ ...good, text: "" }) ?? "", /text/);
  assert.match(reportProblem({ ...good, other: 1 }) ?? "", /unknown field: other/);
  assert.match(reportProblem({ ...good, attachments: { x: "y" } }) ?? "", /unknown attachment/);
  assert.match(reportProblem(null) ?? "", /object/);
});

test("lengths count characters, not code units", () => {
  assert.equal(lengthOf("a😀"), 2);
  assert.equal(validString("😀".repeat(LIMITS.contact), LIMITS.contact), true);
  assert.equal(validString("😀".repeat(LIMITS.contact + 1), LIMITS.contact), false);
});

test("control characters and broken surrogates are not valid text, line breaks are", () => {
  assert.equal(validString("a\nb\tc\r", 10), true, "line breaks");
  assert.equal(validString("a\u0007", 10), false);
  assert.equal(validString("\ud800", 10), false);
});

test("an empty draft cannot be sent, and says what to do", () => {
  assert.match(sendProblem(buildReport(draft({ text: "  " }))) ?? "", /Write/);
});

test("a report over the body cap cannot be sent", () => {
  const big = buildReport(draft(), { device: "é".repeat(LIMITS.attachments.device) });
  const problem = sendProblem({
    ...big,
    attachments: { device: "é".repeat(7000), debug: "é".repeat(7000), position: "é".repeat(1999) },
  });
  assert.equal(problem, null, "under the cap in bytes");
  const over = {
    ...big,
    text: "é".repeat(5000),
    attachments: { device: "😀".repeat(11000), debug: "😀".repeat(11000) },
  };
  assert.ok(bodyOf(over).bytes > LIMITS.bodyBytes);
  assert.match(sendProblem(over) ?? "", /too large/);
});
