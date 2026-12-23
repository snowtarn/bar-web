import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mountedFoot } from "../ui/fake-foot.mjs";

test("the 404 page's written footer is the shared one", () => {
  const { element, links } = mountedFoot();
  const html = readFileSync(new URL("index.html", import.meta.url), "utf8");
  const [, written] = /<footer class="site-foot">(.*?)<\/footer>/s.exec(html);
  const text = written.replace(/<[^>]*>/g, "").trim();
  assert.equal(text.replace(/\s+/g, " "), element.text);
  // the form is the landing page's, which opens it by the same fragment
  assert.deepEqual(
    [...written.matchAll(/href="([^"]*)"/g)].map(([, href]) => href),
    [`../landing/index.html${links[0].href}`, links[1].href],
  );
});
