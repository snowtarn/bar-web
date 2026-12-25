import assert from "node:assert/strict";
import { test } from "node:test";
import { refuseStorage } from "../../shared/fake-storage.mjs";
import { ONLINE } from "../../usage/catalogue.mjs";
import {
  checkedLogin,
  clientIdOf,
  endOfLogin,
  forgetLogin,
  forgetSessionLogin,
  keepSessionLogin,
  LOGIN_PROBLEMS,
  loginProblem,
  loginReason,
  loginRetryMs,
  refusedForGood,
  rememberedLogin,
  rememberLogin,
  sessionLogin,
} from "./login.mjs";

function storage() {
  const kept = new Map();
  return {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, String(v)),
    removeItem: (k) => kept.delete(k),
    kept,
  };
}

test("a login is one word and a password", () => {
  assert.deepEqual(checkedLogin(" Tester ", "pw"), { user: "Tester", password: "pw" });
  assert.throws(() => checkedLogin("two words", "pw"), /one word/);
  assert.throws(() => checkedLogin("", "pw"), /one word/);
  assert.throws(() => checkedLogin("ann@example.com", "pw"), /not your email address/);
  assert.throws(() => checkedLogin("Tester", ""), /password/);
});

test("only the name and the hash are remembered, and only until forgotten", () => {
  const kept = storage();
  assert.equal(rememberedLogin(kept), null);
  rememberLogin("Tester", "Xr4ilOzQ4PCOq3aQ0qbuaQ==", kept);
  assert.deepEqual(rememberedLogin(kept), { user: "Tester", hash: "Xr4ilOzQ4PCOq3aQ0qbuaQ==" });
  assert.equal([...kept.kept.values()].join().includes("secret"), false);
  forgetLogin(kept);
  assert.equal(rememberedLogin(kept), null);
});

test("the client ID is made once and kept", () => {
  const kept = storage();
  const id = `${"a".repeat(32)} ${"b".repeat(16)}`;
  assert.equal(
    clientIdOf(() => id, kept),
    id,
  );
  assert.equal(
    clientIdOf(() => "other", kept),
    id,
  );
});

test("the session's login is kept apart from the remembered one, until forgotten", () => {
  const tab = storage();
  keepSessionLogin("Tester", "hash", tab);
  assert.deepEqual(sessionLogin(tab), { user: "Tester", hash: "hash" });
  assert.equal(rememberedLogin(tab), null);
  forgetSessionLogin(tab);
  assert.equal(sessionLogin(tab), null);
});

test("a login refused by flood protection or an old session is tried again; a wrong password is not", () => {
  const flood = "login failed: DENIED Flood protection - Please wait 20 seconds and try again.";
  assert.equal(loginRetryMs(flood), 21000);
  assert.equal(loginRetryMs("login failed: DENIED already logged in"), 5000);
  assert.equal(loginRetryMs("login failed: DENIED Invalid password"), null);
});

const failure = (reason, message = "") => Object.assign(new Error(message), { reason });

test("the form says why a login failed, in our words and never the server's", () => {
  const wrong = failure("wrong_details", "login failed: DENIED No user found for 'Ann'");
  assert.equal(loginReason(wrong), "wrong_details");
  assert.match(loginProblem(wrong), /name or the password is wrong/);
  assert.doesNotMatch(loginProblem(wrong), /Ann/);
  assert.match(loginProblem(failure("no_connection")), /not about your name or password/);
});

test("a failure of the page itself is told apart from the lobby's", () => {
  assert.equal(loginReason(new Error("no engine to play with")), "page_error");
  assert.match(loginProblem(new Error("no engine to play with")), /Reload/);
});

test("the usage statistics know every reason", () => {
  assert.deepEqual(["none", ...Object.keys(LOGIN_PROBLEMS)], ONLINE.login.fields.reason);
});

test("a kept login is given up only when trying again cannot help", () => {
  assert.equal(refusedForGood(failure("wrong_details")), true);
  assert.equal(refusedForGood(failure("full")), false);
  assert.equal(refusedForGood(failure("no_connection")), false);
  assert.equal(refusedForGood(failure("denied_other", "DENIED already logged in")), false);
});

test("a login the server ended is not taken back by itself, a dropped connection's is", () => {
  const taken = endOfLogin("the lobby closed the connection", true);
  assert.equal(taken.comeBack, false);
  assert.match(taken.text, /logged in somewhere else/);
  const dropped = endOfLogin("the lobby closed the connection", false);
  assert.equal(dropped.comeBack, true);
  assert.equal(dropped.text, "The lobby connection ended: the lobby closed the connection.");
});

test("with blocked site data the login lasts as long as the page", (t) => {
  refuseStorage(t);
  keepSessionLogin("Ann", "hash");
  rememberLogin("Bo", "other");
  assert.deepEqual(sessionLogin(), { user: "Ann", hash: "hash" });
  assert.deepEqual(rememberedLogin(), { user: "Bo", hash: "other" });
  const made = `${"a".repeat(32)} ${"b".repeat(16)}`;
  assert.equal(
    clientIdOf(() => made),
    made,
  );
  assert.equal(
    clientIdOf(() => "another"),
    made,
  );
  forgetLogin();
  forgetSessionLogin();
  assert.equal(rememberedLogin() ?? sessionLogin(), null);
});
