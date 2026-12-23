import assert from "node:assert/strict";
import { test } from "node:test";
import { tempTree } from "../../tests/browser/src/testing.ts";
import {
  relativeUrl,
  SiteBundler,
  unfollowedUrls,
  withWorkerNames,
  workerTargets,
} from "./site-bundle.ts";

const P = "pages";
const START = 'const w = new Worker(new URL("./w.mjs", import.meta.url), { type: "module" });';

test("addresses between site paths are relative", () => {
  assert.equal(relativeUrl(`${P}/watch/a.mjs`, `${P}/watch/b.mjs`), "./b.mjs");
  assert.equal(relativeUrl(`${P}/viewer/a.mjs`, `${P}/replay/b.mjs`), "../replay/b.mjs");
});

test("workers are found beside the bundle, not in comments", () => {
  const source = `// starts it: new Worker(new URL("./c.mjs", import.meta.url))\n${START}`;
  assert.deepEqual(
    [...workerTargets(source, `${P}/watch/x.mjs`)],
    [["./w.mjs", `${P}/watch/w.mjs`]],
  );
});

test("worker addresses are replaced by their bundles' names", () => {
  const replaced = withWorkerNames(START, new Map([["./w.mjs", "./w-ABCDEFGH.mjs"]]));
  assert.match(replaced, /new URL\("\.\/w-ABCDEFGH\.mjs", import\.meta\.url\)/);
});

// A small repository: a page module that starts a worker and loads a part lazily.
function repo() {
  return tempTree({
    [`${P}/p/main.mjs`]: `${START}\nexport const lazy = () => import("./part.mjs");`,
    [`${P}/p/w.mjs`]: "postMessage(1);",
    [`${P}/p/part.mjs`]: "export const part = 1;",
    [`${P}/p/style.css`]: "body {\n  color: red;\n}\n",
  });
}

test("a script, its worker and its lazy part are bundled under hashed names", async () => {
  const bundler = new SiteBundler(repo());
  const main = await bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` });
  assert.match(main, /^pages\/p\/main-[A-Z2-7]{8}\.mjs$/);
  const [worker] = bundler.started.get(`${P}/p/main.mjs`) ?? [];
  assert.match(worker ?? "", /\/p\/w-[A-Z2-7]{8}\.mjs$/);
  const code = new TextDecoder().decode(bundler.files.get(main));
  assert.ok(
    code.includes(`"./${worker?.split("/").at(-1)}"`),
    "the worker's hashed name is in the code",
  );
  assert.ok([...bundler.files.keys()].some((p) => /\/chunks\/part-[A-Z2-7]{8}\.mjs$/.test(p)));
});

test("the old browsers' note is built without the newer syntax the other scripts keep", async () => {
  const code = "export const f = (a) => a.b?.c ?? a.d;";
  const paths = [`${P}/ui/old-browser.mjs`, `${P}/ui/other.mjs`];
  const bundler = new SiteBundler(tempTree(Object.fromEntries(paths.map((p) => [p, code]))));
  const built = async (path: string) =>
    new TextDecoder().decode(bundler.files.get(await bundler.script({ source: path, out: path })));
  const [old, other] = await Promise.all(paths.map(built));
  assert.doesNotMatch(old ?? "", /\?\.|\?\?/);
  assert.match(other ?? "", /\?\..*\?\?/);
});

test("a worker's name is hashed with its policy too: a new policy, a new name", async () => {
  const workerOf = async (policy: string) => {
    const bundler = new SiteBundler(repo(), (path) => (path === `${P}/p/w.mjs` ? policy : ""));
    await bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` });
    return bundler.started.get(`${P}/p/main.mjs`)?.[0];
  };
  const before = await workerOf("connect-src 'self'");
  assert.equal(await workerOf("connect-src 'self'"), before);
  assert.notEqual(await workerOf("connect-src 'self' https://live.example"), before);
});

test("source maps are kept apart, one per bundle", async () => {
  const bundler = new SiteBundler(repo());
  const main = await bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` });
  assert.ok(bundler.maps.has(`${main}.map`));
  assert.ok(![...bundler.files.keys()].some((p) => p.endsWith(".map")));
  assert.doesNotMatch(new TextDecoder().decode(bundler.files.get(main)), /sourceMappingURL/);
});

test("an inline script is bundled as if it stood at its page", async () => {
  const bundler = new SiteBundler(repo());
  const code = 'import { lazy } from "./main.mjs"; lazy();';
  assert.match(await bundler.script({ code, out: `${P}/p/p-1.mjs` }), /\/p\/p-1-[A-Z2-7]{8}\.mjs$/);
});

test("a stylesheet is minified under a hashed name", async () => {
  const bundler = new SiteBundler(repo());
  const css = await bundler.style(`${P}/p/style.css`);
  assert.match(css, /\/p\/style-[A-Z2-7]{8}\.css$/);
  assert.equal(new TextDecoder().decode(bundler.files.get(css)).trim(), "body{color:red}");
});

test("a chunk made for an unused lazy import is not kept: nothing would reach it", async () => {
  const bundler = new SiteBundler(
    tempTree({
      [`${P}/p/main.mjs`]: 'import { unused } from "./lib.mjs";\nexport const x = 1;\nvoid unused;',
      [`${P}/p/lib.mjs`]:
        'export const unused = 1;\nexport const never = () => import("./part.mjs");',
      [`${P}/p/part.mjs`]: "export const part = 1;",
    }),
  );
  await bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` });
  const reached = (name: string) => [...bundler.files.keys()].some((p) => p.includes(name));
  assert.equal(reached("part-"), false);
});

test("a file the code fetches beside itself is copied under its hashed name, which the code names", async () => {
  const bundler = new SiteBundler(
    tempTree({
      [`${P}/p/main.mjs`]: 'import { url } from "../q/lib.mjs";\nconsole.log(url);',
      [`${P}/q/lib.mjs`]: 'export const url = new URL("./lua/a.lua", import.meta.url).href;',
      [`${P}/q/lua/a.lua`]: "return 1\n",
    }),
  );
  const main = await bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` });
  const copy = [...bundler.files.keys()].find((p) => /^pages\/q\/lua\/a-[A-Z2-7]{8}\.lua$/.test(p));
  assert.ok(copy, "copied");
  assert.equal(new TextDecoder().decode(bundler.files.get(copy)), "return 1\n");
  assert.ok(
    new TextDecoder().decode(bundler.files.get(main)).includes(`"${relativeUrl(main, copy)}"`),
  );
});

test("a fetched file that is not there fails the build", async () => {
  const bundler = new SiteBundler(
    tempTree({ [`${P}/p/main.mjs`]: 'console.log(new URL("./gone.lua", import.meta.url));' }),
  );
  await assert.rejects(
    bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` }),
    /not there/,
  );
});

// Source text with an address made from a template literal, which the bundler cannot see.
// biome-ignore lint/suspicious/noTemplateCurlyInString: the text of a template literal
const DYNAMIC = "export const at = (f) => new URL(`./lua/${f}`, import.meta.url);";

test("an address the bundler cannot see is found; literal ones and other uses are not", () => {
  const dynamic = DYNAMIC;
  assert.deepEqual(unfollowedUrls(dynamic), [dynamic]);
  assert.deepEqual(unfollowedUrls('new URL(name + ".lua", import.meta.url)'), [
    'new URL(name + ".lua", import.meta.url)',
  ]);
  assert.deepEqual(unfollowedUrls('new URL("./lua/a.lua", import.meta.url)'), []);
  assert.deepEqual(unfollowedUrls(START), []);
  assert.deepEqual(unfollowedUrls("if (import.meta.url === main) run();"), []);
  assert.deepEqual(unfollowedUrls(`// ${DYNAMIC}`), []);
});

test("a file named by an address the bundler cannot see fails the build", async () => {
  const bundler = new SiteBundler(
    tempTree({
      [`${P}/p/main.mjs`]: DYNAMIC,
      [`${P}/p/lua/a.lua`]: "return 1\n",
    }),
  );
  await assert.rejects(
    bundler.script({ source: `${P}/p/main.mjs`, out: `${P}/p/main.mjs` }),
    /cannot follow/,
  );
});
