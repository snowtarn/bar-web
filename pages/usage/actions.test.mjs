import assert from "node:assert/strict";
import { test } from "node:test";
import { fieldsOf, usedByChange, watchActions } from "./actions.mjs";

// A control as the page's DOM shows it to the observer: its tag, its data attributes and state.
function control(tagName, dataset, state = {}) {
  const element = {
    tagName,
    dataset,
    classList: { contains: (name) => (state.classes ?? []).includes(name) },
    getAttribute: (name) => state[name] ?? null,
    ...state,
  };
  element.closest = (selector) => (selector === "[data-event]" && dataset.event ? element : null);
  return element;
}

function page() {
  const listeners = {};
  const document = {
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: (type) => delete listeners[type],
  };
  const seen = [];
  const stop = watchActions(document, (name, fields) => seen.push([name, fields]));
  return { seen, stop, listeners, fire: (type, target) => listeners[type]?.({ target }) };
}

test("a clicked control with data-event is an event with its fixed fields", () => {
  const { seen, fire } = page();
  fire("click", control("BUTTON", { event: "volume", eventChannel: "master" }));
  assert.deepEqual(seen, [["volume", { channel: "master" }]]);
});

test("a control without data-event, or inside none, is nothing", () => {
  const { seen, fire } = page();
  fire("click", control("BUTTON", {}));
  fire("click", { closest: () => null });
  assert.deepEqual(seen, []);
});

test("a range is an event when changed, not when clicked", () => {
  const { seen, fire } = page();
  const range = control(
    "INPUT",
    { event: "volume", eventRead: "value", eventAs: "level" },
    { type: "range", value: "40" },
  );
  fire("click", range);
  fire("change", range);
  assert.deepEqual(seen, [["volume", { level: "40" }]]);
});

test("a button that is on or off says which, after its own handler ran", () => {
  const on = control(
    "BUTTON",
    { event: "setting", eventItem: "orders", eventRead: "on" },
    { classes: ["on"] },
  );
  assert.deepEqual(fieldsOf(on), { item: "orders", value: "on" });
  assert.deepEqual(fieldsOf(control("BUTTON", { eventRead: "on" })), { value: "off" });
});

test("a text field says its length, not its text", () => {
  const field = control(
    "INPUT",
    { event: "search", eventRead: "length", eventAs: "length" },
    { type: "search", value: "Åke" },
  );
  assert.deepEqual(fieldsOf(field), { length: 3 });
  assert.ok(usedByChange(field));
});

test("a field name in camel case is written with underscores", () => {
  assert.deepEqual(fieldsOf(control("BUTTON", { eventNeedMbit: "8" })), { need_mbit: "8" });
});

test("stopped, it listens no more", () => {
  const { stop, listeners } = page();
  stop();
  assert.deepEqual(Object.keys(listeners), []);
});

test("a panel's button says whether the panel is open: by its class, pressed or expanded", () => {
  const read = (state) =>
    fieldsOf(control("BUTTON", { eventRead: state.read, eventAs: "open" }, state));
  assert.deepEqual(read({ read: "active", classes: ["on"] }), { open: true });
  assert.deepEqual(read({ read: "active" }), { open: false });
  assert.deepEqual(read({ read: "pressed", "aria-pressed": "true" }), { open: true });
  assert.deepEqual(read({ read: "expanded", "aria-expanded": "false" }), { open: false });
});
