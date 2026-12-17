// Where the report is posted: site.json's "feedback". A site that names none takes no
// feedback, and the form says so on Send.

import { readSite } from "../../shared/site-config.mjs";

export function resolveEndpoint(site, origin) {
  return typeof site?.feedback === "string" ? new URL(site.feedback, origin).href : null;
}

export async function loadEndpoint(origin, net = globalThis) {
  const site = await readSite(origin, (url) => net.fetch(url));
  return resolveEndpoint(site, origin);
}

// For the privacy line: "this site", or the other host's name.
export function destinationName(endpoint, origin) {
  const url = new URL(endpoint ?? origin);
  return url.origin === origin ? "this site" : url.host;
}
