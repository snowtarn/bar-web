// BAR's chat notices: a line "> key:name=value:..." shown as the key's text in the game's language
// file, its %{name}s filled in (BAR gui_chat.lua). A key the file lacks shows as itself.

export const NOTICE_STRINGS = "language/en/interface.json"; // BAR's English interface texts

const NOTICE = /^> :?(.*)$/;

export function noticeText(text, strings) {
  const notice = NOTICE.exec(text);
  if (!notice) return null;
  const [key, ...pairs] = notice[1].split(":");
  const said = stringAt(strings, key);
  if (typeof said !== "string") return key;
  return fill(said, Object.fromEntries(pairs.map((pair) => pair.split("="))));
}

export function inWords(message, strings) {
  const said = noticeText(message.text, strings);
  return said === null ? message : { ...message, text: said };
}

const stringAt = (strings, key) => key.split(".").reduce((at, part) => at?.[part], strings);

const fill = (said, values) => said.replace(/%\{(\w+)\}/g, (all, name) => values[name] ?? all);
