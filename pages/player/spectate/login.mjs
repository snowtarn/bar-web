// Login to BAR's lobby. Only the password's hash leaves the page (Ref: tools/bar-net passwordHash).
// The hash is as good as the password for the lobby. "Remember me" keeps it in localStorage,
// otherwise sessionStorage keeps it so a reload can log in and rejoin. The client ID is no secret.

import { CLIENT_KEY, LOGIN_KEY, SESSION_LOGIN_KEY } from "../../shared/online-use.mjs";
import { pageStorage, tabStorage } from "../../shared/storage.mjs";

// The lobby protocol separates words by spaces.
const NAME = /^[^\s\p{Cc}]{1,40}$/u;

const FLOOD = /flood protection.*?wait (\d+) seconds?/i;
const ALREADY = /already logged in/i;
const ALREADY_MS = 5000;

// null: refused for good. BAR's lobby floods out a reload right after a login, and may refuse
// while the old session has not gone yet.
export function loginRetryMs(message) {
  const flood = FLOOD.exec(String(message));
  if (flood) return (Number(flood[1]) + 1) * 1000;
  return ALREADY.test(String(message)) ? ALREADY_MS : null;
}

// After the lobby's connection ended: what the login form says, and whether the page may log in
// again by itself. A login the server ended was most likely taken by another tab or device, and
// taking it back would make the two take it from each other in turn.
export function endOfLogin(reason, byServer) {
  if (!byServer) return { text: `The lobby connection ended: ${reason}.`, comeBack: true };
  return {
    text: "You were logged out. This account has probably logged in somewhere else. Log in to use it here.",
    comeBack: false,
  };
}

const TRY_LATER = "This is not about your name or password. Try again in a few minutes.";

// What the login form says for each reason a login failed (tools/bar-net lobby-error.ts, and
// page_error for a failure of the page itself).
export const LOGIN_PROBLEMS = {
  wrong_details:
    "The account name or the password is wrong. Use your name in the game, not your email address. Capital letters count.",
  unverified:
    "This account is not verified yet. Log in once in the game and enter the code from the email you got. Then log in here.",
  inactive:
    "This account is not active. Log in once on the Beyond All Reason website to turn it on. Then log in here.",
  banned:
    "This account is not allowed to log in. It may be suspended, banned or seen as a second account. Ask for help on the Beyond All Reason Discord.",
  too_many: "There were too many tries in a short time. Wait a minute, then try again.",
  full: "The game server is full right now. Try again in a few minutes.",
  denied_other:
    "The game server refused this login. Check that you can log in with this account in the game.",
  no_connection: `The game server cannot be reached. ${TRY_LATER}`,
  timeout: `The game server did not answer. ${TRY_LATER}`,
  page_error: "Something went wrong on this page. Reload it, then log in again.",
};

export const loginReason = (error) =>
  Object.hasOwn(LOGIN_PROBLEMS, error.reason ?? "") ? error.reason : "page_error";

export const loginProblem = (error) => LOGIN_PROBLEMS[loginReason(error)];

// Refusals that stay until the user does something: the page does not keep such a login.
const FOR_GOOD = new Set(["wrong_details", "unverified", "inactive", "banned", "denied_other"]);

export const refusedForGood = (error) =>
  FOR_GOOD.has(loginReason(error)) && loginRetryMs(error.message) === null;

// Throws the problem as the login form says it.
export function checkedLogin(user, password) {
  const name = String(user ?? "").trim();
  if (!NAME.test(name)) throw new Error("The account name is one word without spaces.");
  if (name.includes("@")) throw new Error("Use your name in the game, not your email address.");
  if (!password) throw new Error("Enter your password.");
  return { user: name, password };
}

function keptLogin(storage, key) {
  try {
    const kept = JSON.parse(storage.getItem(key) ?? "null");
    return kept && NAME.test(kept.user) && typeof kept.hash === "string" ? kept : null;
  } catch {
    return null;
  }
}

export const rememberedLogin = (storage = pageStorage()) => keptLogin(storage, LOGIN_KEY);

export const sessionLogin = (storage = tabStorage()) => keptLogin(storage, SESSION_LOGIN_KEY);

export function keepSessionLogin(user, hash, storage = tabStorage()) {
  storage.setItem(SESSION_LOGIN_KEY, JSON.stringify({ user, hash }));
}

export function forgetSessionLogin(storage = tabStorage()) {
  storage.removeItem(SESSION_LOGIN_KEY);
}

export function rememberLogin(user, hash, storage = pageStorage()) {
  storage.setItem(LOGIN_KEY, JSON.stringify({ user, hash }));
}

export function forgetLogin(storage = pageStorage()) {
  storage.removeItem(LOGIN_KEY);
}

export function clientIdOf(make, storage = pageStorage()) {
  const kept = storage.getItem(CLIENT_KEY);
  if (kept && /^[0-9a-f]{32} [0-9a-f]{16}$/.test(kept)) return kept;
  const made = make();
  storage.setItem(CLIENT_KEY, made);
  return made;
}
