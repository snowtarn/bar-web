import assert from "node:assert/strict";
import { test } from "node:test";
import { violationText } from "./policy-violations.ts";

const issue = (fields: object) => ({
  violatedDirective: "script-src-elem",
  contentSecurityPolicyViolationType: "kURLViolation",
  ...fields,
});

test("a violation names what it blocked, and where", () => {
  assert.equal(
    violationText(
      issue({
        blockedURL: "https://evil.example/x.js",
        sourceCodeLocation: { url: "https://s/p.mjs" },
      }),
    ),
    "content security policy: script-src-elem blocked https://evil.example/x.js in https://s/p.mjs",
  );
});

test("a violation without an address says what kind of code it blocked", () => {
  const inline = issue({ contentSecurityPolicyViolationType: "kInlineViolation" });
  assert.equal(
    violationText(inline),
    "content security policy: script-src-elem blocked inline code",
  );
  const wasm = issue({
    violatedDirective: "script-src",
    contentSecurityPolicyViolationType: "kWasmEvalViolation",
  });
  assert.match(violationText(wasm), /script-src blocked WebAssembly compilation$/);
});
