import assert from "node:assert/strict";
import { test } from "node:test";
import { inWords, noticeText } from "./bar-notice.mjs";

const strings = {
  ui: {
    playersList: {
      chat: {
        giveMetal: "I sent %{amount} metal to %{name}",
        takeTeam: "I took %{name}.",
      },
    },
  },
};

test("a notice says its key's text, with its values filled in", () => {
  const sent = "> :ui.playersList.chat.giveMetal:amount=200:name=Amy";
  assert.equal(noticeText(sent, strings), "I sent 200 metal to Amy");
  assert.equal(noticeText("> ui.playersList.chat.takeTeam:name=Bob", strings), "I took Bob.");
});

test("ordinary chat is no notice; a key the language file lacks shows as itself", () => {
  assert.equal(noticeText("gl hf", strings), null);
  assert.equal(
    noticeText("> ui.playersList.chat.newThing:x=1", strings),
    "ui.playersList.chat.newThing",
  );
  assert.equal(
    noticeText("> ui.playersList.chat.giveMetal", null),
    "ui.playersList.chat.giveMetal",
  );
});

test("a chat message keeps its sender and audience; a notice's text is put in words", () => {
  const share = {
    from: "Amy",
    audience: "allies",
    text: "> ui.playersList.chat.takeTeam:name=Bob",
  };
  assert.deepEqual(inWords(share, strings), { ...share, text: "I took Bob." });
  const chat = { from: "Amy", audience: "all", text: "gl hf" };
  assert.equal(inWords(chat, strings), chat);
});
