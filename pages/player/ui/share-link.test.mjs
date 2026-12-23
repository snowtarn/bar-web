import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCamera, linkTo, parseCamera, readLink } from "./share-link.mjs";

test("a camera reads with or without its angles, and refuses nonsense", () => {
  assert.deepEqual(parseCamera("100,200,1500"), { x: 100, z: 200, distance: 1500 });
  assert.deepEqual(parseCamera("100,200,1500,0.5,1.1"), {
    x: 100,
    z: 200,
    distance: 1500,
    yaw: 0.5,
    pitch: 1.1,
  });
  assert.equal(parseCamera("1,2"), null);
  assert.equal(parseCamera("1,2,x"), null);
  assert.equal(parseCamera("1,2,0"), null);
});

test("a camera is written in whole units and two-decimal angles", () => {
  assert.equal(
    formatCamera({ x: 100.4, z: 2.6, distance: 1499.5, yaw: 0.123, pitch: 1 }),
    "100,3,1500,0.12,1.00",
  );
});

test("a link keeps the page's parameters and adds the time and camera", () => {
  const href = linkTo("https://example.test/watch/?rec=/r/&content=/c/", {
    frame: 754 * 30,
    camera: { x: 1, z: 2, distance: 3 },
  });
  const params = new URL(href).searchParams;
  assert.equal(params.get("rec"), "/r/");
  assert.deepEqual(readLink(params), {
    frame: 754 * 30,
    camera: { x: 1, z: 2, distance: 3 },
    graph: null,
    fog: null,
    follow: null,
  });
});

test("the graph's metric is kept in the link, and only a plain name is read", () => {
  const href = linkTo("https://x/watch?rec=a", { frame: 30, camera: null, graph: "metal" });
  assert.equal(new URL(href).searchParams.get("graph"), "metal");
  assert.equal(readLink(new URLSearchParams("graph=metal")).graph, "metal");
  assert.equal(readLink(new URLSearchParams("graph=<x>")).graph, null);
});

test("a link to the whole map names no camera, whatever the page's address had", () => {
  const near = linkTo("https://x/watch", { frame: 30, camera: { x: 1, z: 2, distance: 3 } });
  const whole = linkTo(near, { frame: 30, camera: null });
  assert.equal(new URL(whole).searchParams.has("cam"), false);
});

const paramsOf = (href) => new URL(href).searchParams;

test("a team's fog and a followed player are kept in the link, and dropped when off", () => {
  const on = linkTo("https://x/watch?rec=a", { frame: 30, camera: null, fog: 2, follow: 9 });
  assert.deepEqual([paramsOf(on).get("fog"), paramsOf(on).get("follow")], ["2", "9"]);
  const off = linkTo(on, { frame: 30, camera: null });
  assert.deepEqual([paramsOf(off).has("fog"), paramsOf(off).has("follow")], [false, false]);
});

test("the fog reads as a team's number from 1, the followed player from 0", () => {
  const read = (query) => readLink(new URLSearchParams(query));
  assert.deepEqual([read("fog=2").fog, read("fog=0").fog, read("fog=x").fog], [2, null, null]);
  assert.deepEqual([read("follow=0").follow, read("follow=-1").follow], [0, null]);
});
