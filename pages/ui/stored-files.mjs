// The stored game files in the settings panel: their size and a button that clears them, once the
// person has said yes. The store's code is fetched when the panel is first opened.

import { element } from "./dom.mjs";

const loadStore = () => import("../shared/content-store/stored-files.mjs");

const sizeText = (bytes) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`;

export const question = (size) =>
  `Delete ${sizeText(size)} of game files? They download again when you play. Your settings stay.`;
export const IN_USE = "The rest is in use by an open game.";

function button(textContent, className, onClick) {
  const made = element("button", { type: "button", className, textContent });
  made.addEventListener("click", onClick);
  return made;
}

const line = (size, ...more) =>
  element("div", { className: "stored-line" }, [
    element("span", { textContent: "Stored game files" }),
    element("span", { className: "stored-size", textContent: size }),
    ...more,
  ]);
const note = (textContent) => element("p", { className: "thread-note", textContent });

// refresh(): measures and shows the size anew, any open question gone.
export function mountStoredFiles(panel, load = loadStore) {
  const box = element("div", { className: "stored-files", role: "status", hidden: true });
  panel.append(box);
  let turn = 0; // a measurement overtaken by a later one is not shown

  const show = (...parts) => {
    box.replaceChildren(...parts);
    box.hidden = false;
  };

  function showSize(size, ...notes) {
    if (size === 0) return show(line("None"));
    const clear = button("Clear", "stored-clear", () => ask(size));
    show(line(sizeText(size), clear), ...notes);
    return clear;
  }

  function ask(size) {
    const cancel = button("Cancel", "stored-cancel", () => showSize(size).focus());
    const asked = element("p", { className: "stored-question", textContent: question(size) });
    const yes = button("Delete", "stored-delete", clearAll);
    show(asked, element("div", { className: "stored-answers" }, [yes, cancel]));
    cancel.focus();
  }

  async function measured(work) {
    const mine = ++turn;
    try {
      const store = await load();
      await work?.(store);
      const size = await store.storedBytes();
      return mine === turn ? size : null;
    } catch {
      if (mine === turn) box.hidden = true; // the browser refuses the storage
      return null;
    }
  }

  async function clearAll() {
    show(line("Deleting"));
    const left = await measured((store) => store.clearStored());
    if (left !== null) showSize(left, ...(left > 0 ? [note(IN_USE)] : []));
  }

  async function refresh() {
    const size = await measured();
    if (size !== null) showSize(size);
  }

  return { refresh };
}
