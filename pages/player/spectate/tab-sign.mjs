// A sign in front of the tab's title while the page is hidden, for someone waiting in another tab.
// It goes once the page is seen.

export function createTabSign(doc = globalThis.document) {
  let title = null; // the page's own, while the sign shows
  const clear = () => {
    if (title === null) return;
    doc.title = title;
    title = null;
  };
  const show = (text) => {
    if (doc.visibilityState !== "hidden") return;
    title ??= doc.title;
    doc.title = `${text} · ${title}`;
  };
  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState !== "hidden") clear();
  });
  return { show, clear };
}

// Signs who joins our room. To call with the room at each change.
export function signArrivals(sign) {
  let before = 0;
  return (room) => {
    const others = room.members.filter((m) => m.kind !== "ai" && m.name !== room.me);
    if (others.length > before && !room.running) sign.show(`${others.at(-1).name} joined`);
    if (others.length === 0) sign.clear();
    before = others.length;
  };
}

// Signs that a quick match found its opponent. To call with its view at each change.
export function signOpponent(sign) {
  let before = null;
  return ({ phase }) => {
    if (phase === before) return;
    before = phase;
    if (phase === "starting") sign.show("Opponent found");
    else if (phase !== "playing") sign.clear();
  };
}
