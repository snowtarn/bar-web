// The browser's own menu stays shut over a game the player plays: a right click anywhere on the
// page is the game's (an order, a drag), as in BAR. Text fields and links keep the menu.

const KEEPS_MENU = "input, textarea, select, a[href], [contenteditable]";

export function keepsMenu(target) {
  return Boolean(target?.closest?.(KEEPS_MENU));
}

// Returns stop().
export function blockContextMenu(doc = globalThis.document) {
  const block = (e) => {
    if (!keepsMenu(e.target)) e.preventDefault();
  };
  doc.addEventListener("contextmenu", block);
  return () => doc.removeEventListener("contextmenu", block);
}
