// The phone's chat sheet, in place of BAR's chat panel. While closed, new messages show briefly
// as captions. The sheet stands at the top so the phone's keyboard leaves the typing line in view.

import { element } from "../../ui/dom.mjs";
import { sayLine } from "../ui/engine-chat.mjs";

const KEPT = 200; // messages kept in the sheet
const CAPTION_MS = 8000;
const CAPTIONS = 3;
const MAX_LENGTH = 200;
const AUDIENCES = [
  ["allies", "Allies"],
  ["all", "All"],
  ["spectators", "Spectators"],
];
const AUDIENCE_NAMES = { allies: "to allies", spectators: "to spectators", private: "privately" };

export function messageParts({ from, role, audience, text }) {
  const who = from ?? "Server";
  const to = AUDIENCE_NAMES[audience];
  return { who: role === "spectator" ? `${who} (spectator)` : who, to: to ?? "", text };
}

function messageElement(message, tag = "li") {
  const { who, to, text } = messageParts(message);
  return element(tag, { className: "phone-chat-line" }, [
    element("b", { textContent: who }),
    ...(to ? [element("span", { className: "phone-chat-to", textContent: ` ${to}` })] : []),
    element("span", { textContent: `: ${text}` }),
  ]);
}

function typingForm(send) {
  const audience = element(
    "select",
    { className: "phone-chat-audience", ariaLabel: "To" },
    AUDIENCES.map(([value, label]) => element("option", { value, textContent: label })),
  );
  const input = element("input", {
    type: "text",
    className: "phone-chat-input",
    maxLength: MAX_LENGTH,
    placeholder: "Message",
    autocomplete: "off",
    enterKeyHint: "send",
    ariaLabel: "Message",
  });
  const form = element("form", { className: "phone-chat-form" }, [
    audience,
    input,
    element("button", { type: "submit", className: "phone-row", textContent: "Send" }),
  ]);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (input.value.trim()) send(sayLine(input.value, audience.value));
    input.value = "";
  };
  return { form, input };
}

function mountCaptions(root) {
  const box = element("ol", { className: "phone-chat-captions", ariaHidden: "true" });
  root.append(box);
  return {
    show(message) {
      const line = messageElement(message);
      box.append(line);
      while (box.children.length > CAPTIONS) box.firstElementChild.remove();
      setTimeout(() => line.remove(), CAPTION_MS);
    },
    set hidden(on) {
      box.hidden = on;
    },
    remove: () => box.remove(),
  };
}

export function mountPhoneChat(root, { send, onUnread = () => {} }) {
  const list = element("ol", { className: "phone-chat-lines", ariaLive: "polite" });
  const { form, input } = typingForm(send);
  const close = element("button", {
    type: "button",
    className: "phone-row quiet",
    textContent: "Close",
  });
  const panel = element("div", { className: "phone-chat" }, [list, form, close]);
  const sheet = element("div", { className: "phone-sheet phone-chat-sheet", hidden: true }, [
    panel,
  ]);
  const captions = mountCaptions(root);
  const hide = () => {
    sheet.hidden = true;
    captions.hidden = false;
    input.blur();
  };
  close.onclick = hide;
  sheet.addEventListener("click", (e) => e.target === sheet && hide());
  root.append(sheet);
  return {
    open() {
      sheet.hidden = false;
      captions.hidden = true;
      onUnread(false);
      list.lastElementChild?.scrollIntoView({ block: "end" });
    },
    add(message) {
      list.append(messageElement(message));
      while (list.children.length > KEPT) list.firstElementChild.remove();
      if (sheet.hidden) {
        captions.show(message);
        onUnread(true);
      } else list.lastElementChild.scrollIntoView({ block: "end" });
    },
    stop() {
      sheet.remove();
      captions.remove();
    },
  };
}
