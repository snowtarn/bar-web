// The credits, a dialog of the landing page (index.html #credits), opened by its link in the foot or
// by an address that ends in #credits.

import { modelCreditsAt } from "../shared/finer-models.mjs";
import { element, tagEvent } from "../ui/dom.mjs";

const HASH = "#credits";

function creditsLink(open) {
  const link = element("a", { id: "credits-link", href: HASH }, ["Credits"]);
  link.addEventListener("click", (event) => {
    event.preventDefault();
    open();
  });
  return tagEvent(link, "link", { item: "credits" });
}

function unitsLink(site) {
  const link = { id: "credits-units", href: modelCreditsAt(site), rel: "noopener" };
  return tagEvent(element("a", link, ["Authors and licences by unit"]), "link", {
    item: "credits-units",
  });
}

/** `foot`: the site's (ui/site-foot.mjs). */
export function mountCredits(foot, site, { doc = document, hash = location.hash } = {}) {
  const dialog = doc.getElementById("credits");
  const close = () => dialog.close();
  const done = doc.getElementById("credits-done");
  done.before(unitsLink(site));
  done.addEventListener("click", close);
  dialog.addEventListener("click", (event) => event.target === dialog && close());
  foot.add(creditsLink(() => dialog.showModal()));
  if (hash === HASH) dialog.showModal();
}
