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

// Throws the problem as a sentence's end.
export function checkedLogin(user, password) {
  const name = String(user ?? "").trim();
  if (!NAME.test(name)) throw new Error("the name is one word, as BAR's lobby shows it");
  if (!password) throw new Error("the password is missing");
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
