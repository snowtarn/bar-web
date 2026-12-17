import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatTyping, NO_CAMERA_KEYS } from "./chat-typing.mjs";

const PLAY = { panLeft: ["arrowleft"], zoomIn: ["pagedown"] };

test("while BAR's chat input is open no key moves the camera; then the camera's keys are back", () => {
  const viewer = { cameraKeys: PLAY };
  const chat = createChatTyping(viewer);
  chat.set(true);
  assert.equal(viewer.cameraKeys, NO_CAMERA_KEYS);
  assert.equal(chat.typing(), true);
  chat.set(true);
  chat.set(false);
  assert.equal(viewer.cameraKeys, PLAY);
  assert.equal(chat.typing(), false);
  chat.set(false);
  assert.equal(viewer.cameraKeys, PLAY);
});
