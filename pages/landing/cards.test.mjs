import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_NEEDS } from "../ui/engine-support.mjs";
import { engineOffer, factParts, tagLinks } from "./cards.mjs";

test("an engine replay runs only with its game files mirrored, on a device that can run the engine", () => {
  assert.equal(engineOffer({ playable: true }, null).run, true);
  assert.match(engineOffer({ playable: false }, null).note, /not mirrored/);
});

test("an engine replay of a version the site lacks says so", () => {
  const entry = { playable: true, engine: "2025.01.01" };
  assert.equal(
    engineOffer(entry, null, ["2026.09.03"]).note,
    "Engine 2025.01.01 is not on this site yet",
  );
  assert.equal(engineOffer({ ...entry, engine: "2026.09.03" }, null, ["2026.09.03"]).run, true);
});

test("on a device that may not run the engine the card runs and says what is missing", () => {
  const offer = engineOffer({ playable: true }, ENGINE_NEEDS.memory64);
  assert.equal(offer.run, true);
  assert.equal(offer.note, ENGINE_NEEDS.memory64);
});

test("a tag already filtered by is marked; each link adds its tag or takes it away", () => {
  const links = tagLinks(["finals", "1v1"], "http://site/replays?tag=finals,t3");
  assert.deepEqual(links, [
    { tag: "finals", href: "http://site/replays?tag=t3", active: true },
    { tag: "1v1", href: "http://site/replays?tag=finals%2Ct3%2C1v1", active: false },
  ]);
});

test("the row of counts names the watch count, and nothing when there is none", () => {
  const views = new Map([["a", 3]]);
  assert.deepEqual(
    factParts({ id: "a" }, views).map((part) => part.className),
    ["views"],
  );
  assert.deepEqual(factParts({ id: "a" }, null), []);
  assert.deepEqual(factParts({ id: "b" }, views), []);
});
