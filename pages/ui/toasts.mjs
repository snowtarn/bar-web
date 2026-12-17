// The page's toasts: one component for every notice, warning and error shown over the game
// (rules: toast-model.mjs). They stack above the playback bar and never cover it.
//   const toasts = mountToasts(root);  toasts.show({kind, text, once})

import { element, tagEvent } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { ToastList } from "./toast-model.mjs";

function toastElement(toast, onClose) {
  const closable = toast.kind !== "info";
  const view = element(
    "div",
    {
      className: `toast ${toast.kind}`,
      role: toast.kind === "error" ? "alert" : "status",
    },
    [element("span", { className: "text", textContent: toast.text })],
  );
  if (closable)
    view.append(
      tagEvent(
        element(
          "button",
          { type: "button", className: "close", title: "Dismiss", onclick: onClose },
          [icon("close", 12)],
        ),
        "button",
        { item: "dismiss" },
      ),
    );
  if (toast.kind !== "error") view.addEventListener("click", onClose);
  return view;
}

export function mountToasts(root, { storage, now = () => performance.now() } = {}) {
  const list = new ToastList(storage);
  const box = element("div", { id: "toasts", className: "ui" });
  root.append(box);
  let timer = null;
  const render = () => {
    box.replaceChildren(...list.shown.map((t) => toastElement(t, () => dismiss(t.id))));
    clearTimeout(timer);
    const next = list.nextExpiry();
    if (Number.isFinite(next)) timer = setTimeout(expire, Math.max(0, next - now()));
  };
  const expire = () => {
    list.expire(now());
    render();
  };
  const dismiss = (id) => {
    if (list.dismiss(id)) render();
  };
  return {
    element: box,
    show(spec) {
      const toast = list.show(spec, now());
      render();
      return toast;
    },
    dismiss,
    get shown() {
      return list.shown;
    },
  };
}
