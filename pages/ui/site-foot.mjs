// The site's footer outside a game: a way to the page's feedback form and the mail address, at the
// end of the page's content. The 404 page, which runs no script, has it written out.

import { element, tagEvent } from "./dom.mjs";

const MAIL = "hello@snowtarn.dev";

function feedbackLink(open) {
  const link = element("a", { id: "feedback-link", href: "#feedback" }, ["Send feedback"]);
  link.addEventListener("click", (event) => {
    event.preventDefault();
    open();
  });
  return tagEvent(link, "feedback", { step: "open", kind: "none" });
}

const mailLink = () =>
  tagEvent(element("a", { href: `mailto:${MAIL}` }, [MAIL]), "link", { item: "contact" });

function dot() {
  const e = element("span", {}, ["·"]);
  e.setAttribute("aria-hidden", "true");
  return e;
}

// `feedback` opens the page's own form (page-feedback.mjs).
export function mountSiteFoot(parent, { feedback }) {
  const foot = element("footer", { className: "site-foot" }, [
    feedbackLink(feedback),
    dot(),
    mailLink(),
  ]);
  parent.append(foot);
  return {
    add: (link) => foot.append(dot(), link),
    remove: () => foot.remove(),
  };
}
