import assert from "node:assert/strict";
import { test } from "node:test";
import { attachmentList, pageAttachments, positionText } from "./attachments.mjs";

const POSE = { x: 100.04, z: 200, distance: 900, yaw: 0.5, pitch: 1 };

test("the position says the frame, the time into the replay, the camera and the link", () => {
  const text = positionText({
    frame: 930,
    firstFrame: 30,
    perSecond: 30,
    camera: POSE,
    link: "https://x/?t=1",
  });
  assert.equal(
    text,
    [
      "Position: frame 930, 0:30 into the replay",
      "Camera: x 100, z 200, distance 900, yaw 0.5, pitch 1",
      "Link: https://x/?t=1",
    ].join("\n"),
  );
});

test("a page without a camera has no camera line", () => {
  const text = positionText({ frame: 0, firstFrame: 0, perSecond: 30, camera: null, link: "l" });
  assert.doesNotMatch(text, /Camera/);
});

test("only what exists is offered, with the debug log last", () => {
  const list = attachmentList({ device: "d", position: "p", debug: "" });
  assert.deepEqual(
    list.map((a) => a.key),
    ["device", "position"],
  );
  assert.deepEqual(
    attachmentList({ device: "d", position: "p", debug: "x" }).map((a) => a.key),
    ["device", "position", "debug"],
  );
});

test("a page's attachments are the information block, the position and the debug lines", () => {
  const list = pageAttachments({
    snapshot: () => ({ device: { userAgent: "UA" } }),
    transport: { frame: () => 60, first: 0, perSecond: 30 },
    camera: () => null,
    link: () => "link",
    debug: () => "line",
  });
  assert.match(list[0].text, /Browser: UA/);
  assert.match(list[1].text, /frame 60, 0:02/);
  assert.equal(list[2].text, "line");
});
