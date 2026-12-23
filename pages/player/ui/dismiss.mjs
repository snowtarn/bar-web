// A view (an element with `hidden`) that hides on any press or Escape anywhere on the page.

export function dismissOnPress(view, doc = document) {
  const close = () => {
    if (!view.hidden) view.hidden = true;
  };
  doc.addEventListener("pointerdown", close);
  // This Escape has done its work: the page's own (undo) does not see it.
  doc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || view.hidden) return;
    close();
    e.stopPropagation();
  });
}
