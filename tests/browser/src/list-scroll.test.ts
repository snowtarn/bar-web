import assert from "node:assert/strict";
import { test } from "node:test";
import { LIST_FILE, type ScrollReport, scrollProblem } from "./list-scroll.ts";

const report = (over: Partial<ScrollReport>): ScrollReport => ({
  cardsBefore: 24,
  cardsAfter: 120,
  pagesBefore: 1,
  pagesAfter: 2,
  pagesInView: 3,
  ...over,
});

test("a scroll that fetched a second page and added cards is fine", () => {
  assert.equal(scrollProblem(report({})), null);
});

test("no second page fetched, or no card added, is a problem", () => {
  assert.match(scrollProblem(report({ pagesAfter: 1 })) ?? "", /no second page/);
  assert.match(scrollProblem(report({ cardsAfter: 24 })) ?? "", /no cards/);
});

test("a view of one page has nothing more to fetch", () => {
  assert.equal(scrollProblem(report({ pagesInView: 1, pagesAfter: 1, cardsAfter: 24 })), null);
});

test("a list file is a page or search file under replays/pages/", () => {
  assert.ok(LIST_FILE.test("https://d.example/replays/pages/0123456789abcdef-a1b2c3.json"));
  assert.ok(!LIST_FILE.test("https://d.example/replays/list.json"));
});
