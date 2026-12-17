// The interface's controls as events, observed in one place. A control carries its event in
// its own attributes:
//   data-event="name"           the catalogue's event (catalogue.mjs)
//   data-event-<field>="value"  a field with a fixed value (data-event-channel="master")
//   data-event-read="source"    a field read from the control when used (a key of `readers`),
//                               named by data-event-as (default "value")
// Listeners at the document run after the control's own handlers, so they read the new state.
// Fields and ranges count on change, so that a drag or typing is one event.

const CHANGED = new Set(["SELECT", "TEXTAREA"]);
const CHANGED_INPUT_TYPES = new Set(["range", "checkbox", "radio", "search", "text"]);
const READ_AS = "eventAs";
const READ = "eventRead";
const KEYS = new Set([READ_AS, READ, "event"]);

export function usedByChange(element) {
  if (CHANGED.has(element.tagName)) return true;
  return element.tagName === "INPUT" && CHANGED_INPUT_TYPES.has(element.type);
}

const readers = {
  value: (e) => e.value,
  checked: (e) => e.checked,
  on: (e) => (e.classList.contains("on") ? "on" : "off"),
  active: (e) => e.classList.contains("on"),
  pressed: (e) => e.getAttribute("aria-pressed") === "true",
  expanded: (e) => e.getAttribute("aria-expanded") === "true",
  length: (e) => [...(e.value ?? "")].length,
};

// "eventChannel" is the field "channel"; "eventNeedMbit" would be "need_mbit".
function fieldName(key) {
  return key
    .slice("event".length)
    .replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
    .replace(/^_/, "");
}

export function fieldsOf(element) {
  const fields = {};
  for (const [key, value] of Object.entries(element.dataset)) {
    if (key.startsWith("event") && !KEYS.has(key)) fields[fieldName(key)] = value;
  }
  const read = readers[element.dataset[READ]];
  if (read) fields[element.dataset[READ_AS] ?? "value"] = read(element);
  return fields;
}

export function watchActions(document, add) {
  const seen = (type) => (event) => {
    const control = event.target?.closest?.("[data-event]");
    if (!control || (type === "change") !== usedByChange(control)) return;
    add(control.dataset.event, fieldsOf(control));
  };
  const onClick = seen("click");
  const onChange = seen("change");
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  return () => {
    document.removeEventListener("click", onClick);
    document.removeEventListener("change", onChange);
  };
}
