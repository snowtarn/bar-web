// A view (an element with `hidden`) that hides on any press or Escape anywhere on the page.

export function dismissOnPress(view, doc = document) {
  const close = () => {
    if (!view.hidden) view.hidden = true;
  };
  doc.addEventListener("pointerdown", close);
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
}
