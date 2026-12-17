// What the lobby's steps share: a logged-in session, the scrubber of its log, the log, the event
// record and our name in the lobby. Node's commands make one in context.ts, a page in
// ../web/page-lobby.ts.

import type { Scrubber } from "./scrub.ts";
import type { LobbySession } from "./session.ts";

export interface Context {
  session: LobbySession;
  scrubber: Scrubber;
  log: (message: string) => void;
  event: (kind: string, data?: object) => void;
  user: string;
}
