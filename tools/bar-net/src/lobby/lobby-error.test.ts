import assert from "node:assert/strict";
import { test } from "node:test";
import { refusedLogin } from "./lobby-error.ts";

const denied = (text: string) => refusedLogin("DENIED", text).reason;

test("each refusal the lobby server gives has its reason", () => {
  assert.equal(denied("No user found for 'tester'"), "wrong_details");
  assert.equal(denied("Username is case sensitive, try 'Tester'"), "wrong_details");
  assert.equal(denied("Invalid password"), "wrong_details");
  assert.equal(denied("You must login via the website to activate this account"), "inactive");
  assert.equal(denied("Banned, please see the discord channel"), "banned");
  assert.equal(denied("This account is temporarily suspended. You can"), "banned");
  assert.equal(denied("Alt account detected. We do not allow alt accounts."), "banned");
  assert.equal(denied("Flood protection"), "too_many");
  assert.equal(denied("The server is currently full, please try again"), "full");
});

test("an agreement in answer to a login means the account is not verified", () => {
  assert.equal(refusedLogin("AGREEMENT", "A verification code has been sent").reason, "unverified");
});

test("an unknown refusal is told as such, and a name in the text does not decide", () => {
  assert.equal(denied("LobbyHash/UserID missing in login"), "denied_other");
  assert.equal(denied("No user found for 'Banned'"), "wrong_details");
});
