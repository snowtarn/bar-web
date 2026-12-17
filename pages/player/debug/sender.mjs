// Sends log batches to the debug endpoint, only ever on the page's own origin.

export const ENDPOINT = "/debug/log";
const REFUSED = new Set([400, 403, 404, 405, 413, 415, 501]); // not worth trying again

export class OriginError extends Error {}

export function endpointUrl(origin, endpoint, session) {
  const url = new URL(endpoint, origin);
  if (url.origin !== origin)
    throw new OriginError(`debug log: ${url.origin} is not this page's origin`);
  url.search = new URLSearchParams({ s: session }).toString();
  return url.href;
}

const HEADERS = { "content-type": "text/plain" };

export function createSender({ origin, endpoint = ENDPOINT, session, net = globalThis }) {
  const url = endpointUrl(origin, endpoint, session);
  const beacon = (text) =>
    net.navigator?.sendBeacon?.(url, new Blob([text], { type: "text/plain" }));
  return {
    url,
    async send(text) {
      try {
        const response = await net.fetch(url, {
          method: "POST",
          headers: HEADERS,
          body: text,
          keepalive: true,
          credentials: "same-origin", // a login in front of the site needs its cookie
        });
        return { ok: response.ok, status: response.status, refused: REFUSED.has(response.status) };
      } catch {
        return { ok: false, status: 0, refused: false }; // the network: the batch is lost
      }
    },
    last(text) {
      if (!beacon(text))
        net
          .fetch?.(url, { method: "POST", headers: HEADERS, body: text, keepalive: true })
          .catch(() => {});
    },
  };
}
