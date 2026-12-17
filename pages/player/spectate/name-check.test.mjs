import assert from "node:assert/strict";
import { test } from "node:test";
import { checkName, NAME_PATH } from "./name-check.mjs";

const HERE = "https://site.example/room/abc";
const answering =
  (body, ok = true) =>
  async () => ({ ok, json: async () => body });

test("a name of the wrong shape is refused without asking the site", async () => {
  const never = () => assert.fail("asked");
  assert.equal(await checkName("a;b", HERE, never), "No ; = { } [ ] or \\ in a name");
});

test("the site is asked about the words, by the name", async () => {
  const asked = [];
  const fetcher = async (url) => {
    asked.push(String(url));
    return answering({ ok: true })();
  };
  assert.equal(await checkName("Zoë", HERE, fetcher), null);
  assert.deepEqual(asked, [`https://site.example${NAME_PATH}?name=Zo%C3%AB`]);
  const refused = answering({ ok: false, problem: "Pick another name" });
  assert.equal(await checkName("x", HERE, refused), "Pick another name");
});

test("a site that cannot be asked takes the name", async () => {
  assert.equal(await checkName("Amy", HERE, answering({}, false)), null);
  assert.equal(await checkName("Amy", HERE, () => Promise.reject(new Error("offline"))), null);
});
