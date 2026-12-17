// Posts the report and says what happened in words for the person. Cookies go only to this
// site's own origin (a site behind a login needs them), never to another host.

import { bodyOf } from "./report.mjs";

const REASONS = {
  400: "The server did not accept the report.",
  403: "The server refused a report from this page.",
  404: "This site has no feedback address.",
  413: "The report is too large.",
  415: "The server did not accept the report's format.",
  507: "The server's feedback storage is full.",
};

const RETRY = "Your text is kept; try again.";

function refusedWords(response) {
  if (response.status === 429) {
    const wait = Number(response.headers.get("retry-after"));
    return Number.isFinite(wait) && wait > 0
      ? `Too many reports from here. Try again in ${Math.ceil(wait)} seconds.`
      : "Too many reports from here. Try again later.";
  }
  if (Object.hasOwn(REASONS, response.status)) return REASONS[response.status];
  return response.status >= 500
    ? `The server could not take the report just now. ${RETRY}`
    : `The server answered ${response.status}.`;
}

// {ok: true, id} or {ok: false, message}. Nothing is retried: the person presses Send again.
export async function sendReport(report, endpoint, net = globalThis) {
  try {
    const response = await net.fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: bodyOf(report).json,
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) return { ok: false, message: refusedWords(response) };
    const answer = await response.json().catch(() => ({}));
    return { ok: true, id: typeof answer.id === "string" ? answer.id : null };
  } catch {
    return { ok: false, message: `Could not reach the server. ${RETRY}` };
  }
}
