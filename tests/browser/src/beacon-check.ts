// Whether Cloudflare Web Analytics' beacon worked on a page: its script loaded, and it
// reported (a POST to /cdn-cgi/rum, on Cloudflare's insights host or the site's own).

import { BEACON as BEACON_SCRIPT } from "../../../pages/usage/web-analytics.mjs";

export interface SeenRequest {
  url: string;
  method: string;
  status?: number; // the answer's, when one came
}

const isReport = (r: SeenRequest) =>
  r.method === "POST" && new URL(r.url).pathname.startsWith("/cdn-cgi/rum");

// The beacon's own requests among those seen (the script and its reports), for the report.
export const beaconRequests = (seen: SeenRequest[]) =>
  seen.filter((r) => r.url.split("?")[0] === BEACON_SCRIPT || isReport(r));

// What is wrong with the beacon on a page, from the requests seen there.
export function beaconProblems(seen: SeenRequest[]): string[] {
  const problems: string[] = [];
  const script = seen.find((r) => r.url.split("?")[0] === BEACON_SCRIPT);
  if (!script) problems.push("the Web Analytics beacon was not loaded");
  else if (script.status !== undefined && script.status >= 400)
    problems.push(`the Web Analytics beacon: HTTP ${script.status}`);
  if (!seen.some(isReport)) problems.push("the Web Analytics beacon did not report");
  return problems;
}
