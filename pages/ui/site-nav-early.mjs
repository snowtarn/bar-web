// The site's header drawn before the first picture, loaded render-blocking, so it does not push
// the page down later. The page names its place as <html data-site-nav="home">.

import { readSite } from "../shared/site-config.mjs";
import { mountSiteNav } from "./site-nav.mjs";

const current = document.documentElement.dataset.siteNav;
readSite(location.href).then((site) => mountSiteNav(document.body, { site, current }));
