// A local stand-in for the login in front of a hosted site (an access gateway): every
// request to the site must carry its cookie; one without it is sent to a login page on
// another origin, as the gateway does, and its path is appended to a file, so that a
// check can name every request a page made of its own origin without credentials (a
// web manifest linked without crossorigin="use-credentials" is one).
import { appendFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

// Where a request without the cookie is sent: an invented host that never resolves.
const LOGIN_PAGE = "https://login.example.invalid/";

// Whether a Cookie header carries `cookie` ("name=value") as one of its pairs.
function hasCookie(header: string | undefined, cookie: string): boolean {
  return (header ?? "").split(";").some((pair) => pair.trim() === cookie);
}

// The login page's address for a request to `url`, with the way back.
function loginRedirect(url: string): string {
  return `${LOGIN_PAGE}?redirect_url=${encodeURIComponent(url)}`;
}

export class LoginStandIn {
  private readonly cookie: string;
  private readonly refused: string;

  // cookie: "name=value", the login's; refused: the file each refused request is appended to.
  constructor(cookie: string, refused: string) {
    this.cookie = cookie;
    this.refused = refused;
  }

  // Sends a request without the cookie to the login page; false for one with it.
  handle(req: IncomingMessage, res: ServerResponse): boolean {
    if (hasCookie(req.headers.cookie, this.cookie)) return false;
    const url = `http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/"}`;
    appendFileSync(
      this.refused,
      `${req.method} ${req.url} (${req.headers["sec-fetch-dest"] ?? "unknown"})\n`,
    );
    res.writeHead(302, { location: loginRedirect(url), "cache-control": "no-store" }).end();
    return true;
  }
}
