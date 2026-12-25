// A failure of the lobby with its reason as a code: the server's own text may hold a name.

export type LobbyFailure =
  | "wrong_details"
  | "unverified"
  | "inactive"
  | "banned"
  | "too_many"
  | "full"
  | "denied_other"
  | "no_connection"
  | "timeout";

export class LobbyError extends Error {
  readonly reason: LobbyFailure;

  constructor(reason: LobbyFailure, message: string) {
    super(message);
    this.name = "LobbyError";
    this.reason = reason;
  }
}

// How Teiserver's refusals of a LOGIN begin (its lib/teiserver/account/login.ex). Only the
// beginning counts: a name may follow.
const DENIALS: [RegExp, LobbyFailure][] = [
  [/^(No user found|Username is case sensitive|Invalid password)/i, "wrong_details"],
  [/^You must login via the website/i, "inactive"],
  [/^(Banned|This account is temporarily suspended|Alt account)/i, "banned"],
  [/^Flood protection/i, "too_many"],
  [/^The server is currently full/i, "full"],
];

function denialReason(text: string): LobbyFailure {
  return DENIALS.find(([start]) => start.test(text))?.[1] ?? "denied_other";
}

// The error for an answer to LOGIN other than ACCEPTED. Teiserver shows its agreement only to an
// account whose email address is not verified.
export function refusedLogin(command: string, text: string): LobbyError {
  const reason = command === "DENIED" ? denialReason(text) : "unverified";
  return new LobbyError(reason, `login failed: ${command} ${text}`);
}
