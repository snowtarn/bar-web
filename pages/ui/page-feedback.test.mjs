import assert from "node:assert/strict";
import test from "node:test";
import { pageFeedback } from "./page-feedback.mjs";

// A mount that counts the forms it makes and what each was asked.
function counting() {
  const made = [];
  const mount = () => {
    const form = { opened: 0, removed: 0, set: () => form.opened++ };
    made.push(form);
    return { form, elements: [{ remove: () => form.removed++ }] };
  };
  return { made, mount };
}

test("the form is made on the first open, once", () => {
  const { made, mount } = counting();
  const feedback = pageFeedback(null, mount);
  assert.equal(made.length, 0);
  feedback.open();
  feedback.open();
  assert.equal(made.length, 1);
  assert.equal(made[0].opened, 2);
});

test("remove takes the form away; an open after it makes another", () => {
  const { made, mount } = counting();
  const feedback = pageFeedback(null, mount);
  feedback.remove(); // nothing made: nothing to take
  feedback.open();
  feedback.remove();
  assert.equal(made[0].removed, 1);
  feedback.open();
  assert.equal(made.length, 2);
});
