// The link back to us on a page of ours that another website frames. It is no part of the
// interface that can be switched off: nothing may hide, move or cover it (credit-link.css keeps a
// strip at the bottom free for it, and puts it above all else).

import { element, setFlag } from "./dom.mjs";

/** Not from the site's configuration: on a host for players alone that names no home. */
export const CREDIT_HREF = "https://bar.snowtarn.dev/";
export const CREDIT_TEXT = "BAR replay player by bar.snowtarn.dev";

export function mountCreditLink(root, { href = CREDIT_HREF, text = CREDIT_TEXT } = {}) {
  const link = element("a", {
    className: "credit-link",
    href,
    target: "_blank",
    rel: "noopener",
    textContent: text,
  });
  root.append(link);
  setFlag("credit", true);
  return link;
}
