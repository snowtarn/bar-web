# Tests

The tests that are not a package's own (each Node package keeps its unit tests beside its code, `npm test`):

| Folder | What it holds |
| --- | --- |
| `unit/` | The scripts' unit tests (`bats tests/unit`, run by `scripts/check.sh`) |
| `browser/` | The browser tests and their test pages: the only code that launches or connects to a browser. Pages run in Chrome on the host or in headless Chromium through `scripts/browser-test.sh`; headless Chromium's own tests (WebGPU on SwiftShader, canvas presentation, missing-flag failures) run with `scripts/browser-test.sh --selftest` |
| `fixtures/` | The tests' fixtures, among them the conformance frame and its golden pictures (`scripts/renderer-page.sh conformance`) |

[docs/testing.md](../docs/testing.md) describes every check.
