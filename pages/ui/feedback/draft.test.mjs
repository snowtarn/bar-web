import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../shared/fake-storage.mjs";
import { clearDraft, EMPTY, loadDraft, saveDraft } from "./draft.mjs";

test("with nothing kept the draft is the empty one, a feature", () => {
  assert.deepEqual(loadDraft(memoryStorage()), EMPTY);
  assert.equal(EMPTY.kind, "request");
});

test("a saved draft comes back", () => {
  const kept = memoryStorage();
  const draft = {
    kind: "bug",
    text: "A pause key",
    contact: "me",
    attached: { device: false, position: true, debug: true },
  };
  saveDraft(draft, kept);
  assert.deepEqual(loadDraft(kept), draft);
});

test("a damaged draft is replaced field by field, never trusted", () => {
  const kept = memoryStorage();
  kept.setItem(
    "bar-web.feedback-draft",
    JSON.stringify({ kind: "x", text: 5, attached: { device: "yes", debug: true } }),
  );
  assert.deepEqual(loadDraft(kept), { ...EMPTY, attached: { ...EMPTY.attached, debug: true } });
  kept.setItem("bar-web.feedback-draft", "{not json");
  assert.deepEqual(loadDraft(kept), EMPTY);
});

test("after sending, the text goes and the rest stays", () => {
  const kept = memoryStorage();
  const next = clearDraft({ ...EMPTY, kind: "bug", text: "hello", contact: "me" }, kept);
  assert.equal(next.text, "");
  assert.deepEqual(loadDraft(kept), { ...EMPTY, kind: "bug", contact: "me" });
});
