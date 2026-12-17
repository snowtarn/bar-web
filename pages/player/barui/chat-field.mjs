// A hidden text field takes the keyboard while BAR's chat is open, so pastes, IME and phone
// keyboards work. Its text goes to LuaUI's TextInput, non-typing keys still go to the engine.

import { CHAT_FIELD_MARK, textLine } from "../features/key-text.mjs";

function fieldOf(doc) {
  const field = doc.createElement("input");
  field.type = "text";
  field.className = "bar-chat-field";
  field.dataset[CHAT_FIELD_MARK] = "";
  field.setAttribute("aria-label", "Chat message");
  Object.assign(field.style, HIDDEN);
  for (const [name, value] of [
    ["autocomplete", "off"],
    ["autocapitalize", "off"],
    ["spellcheck", "false"],
  ])
    field.setAttribute(name, value);
  return field;
}

// Invisible yet focusable. 16 px keeps phones from zooming to it.
const HIDDEN = {
  position: "fixed",
  left: "0",
  bottom: "0",
  width: "1px",
  height: "1px",
  padding: "0",
  border: "0",
  opacity: "0",
  fontSize: "16px",
  pointerEvents: "none",
};

function free(doc) {
  const active = doc.activeElement;
  return (
    !active || active === doc.body || !["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)
  );
}

export function createChatField(doc, send) {
  const field = fieldOf(doc);
  doc.body.append(field);
  let open = false;
  const flush = () => {
    if (field.value === "") return;
    send(textLine(field.value));
    field.value = "";
  };
  const typed = (e) => {
    if (!e.isComposing) flush();
  };
  field.addEventListener("input", typed);
  field.addEventListener("compositionend", flush);
  return {
    element: field,
    set(typing) {
      if (typing === open) return;
      open = typing;
      if (typing && free(doc)) field.focus({ preventScroll: true });
      if (!typing) {
        field.value = "";
        field.blur();
      }
    },
    stop() {
      field.removeEventListener("input", typed);
      field.removeEventListener("compositionend", flush);
      field.remove();
    },
  };
}
