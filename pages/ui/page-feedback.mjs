// The feedback form a page's settings menu opens, made on first use, with this device's
// information to attach:
//   const feedback = pageFeedback();
//   mountThreadSetting(slot, {feedback: feedback.open});  feedback.remove()
// (remove: before the game's own interface, which has its own form, takes the page)

import { deviceAttachments } from "./feedback/attachments.mjs";
import { mountFeedback } from "./feedback/index.mjs";
import { mountToasts } from "./toasts.mjs";

export function mountDeviceFeedback(root) {
  const toasts = mountToasts(root);
  const form = mountFeedback(root, {
    attachments: () => deviceAttachments(globalThis),
    toast: (spec) => toasts.show(spec),
  });
  return { form, elements: [form.element, toasts.element] };
}

export function pageFeedback(root = globalThis.document?.body, mount = mountDeviceFeedback) {
  let made = null;
  return {
    open() {
      made ??= mount(root);
      made.form.set(true);
    },
    remove() {
      for (const element of made?.elements ?? []) element.remove();
      made = null;
    },
  };
}
