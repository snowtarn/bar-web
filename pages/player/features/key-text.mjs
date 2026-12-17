// The text a key types, standing in for SDL's TEXTINPUT, sent to LuaUI's TextInput as a UI line
// `text <UTF-8 as hex>` (hex because a line's words are split at spaces).

import { hex } from "../data/bytes.mjs";

// Marks BAR's chat field (barui/chat-field.mjs): it types the text itself.
export const CHAT_FIELD_MARK = "barChatField";

export function isChatField(target) {
  return target?.dataset?.[CHAT_FIELD_MARK] !== undefined;
}

export function pastes(e) {
  const command = Boolean(e.ctrlKey || e.metaKey);
  return (command && e.code === "KeyV") || (e.shiftKey && e.code === "Insert");
}

export function composing(e) {
  return Boolean(e.isComposing) || e.key === "Process" || e.key === "Dead";
}

// Ctrl with Alt is AltGr, which types.
export function keyText(e) {
  const key = e.key ?? "";
  if ([...key].length !== 1 || e.metaKey || (e.ctrlKey && !e.altKey)) return null;
  return key;
}

export function textLine(text) {
  return `text ${hex(new TextEncoder().encode(text))}`;
}
