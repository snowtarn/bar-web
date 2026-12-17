import assert from "node:assert/strict";
import { test } from "node:test";
import { DetailsRequest, type DetailsSource, NO_UNIT } from "./details-request.ts";
import type { UnitDetails } from "./team-records.ts";

// A block's details request and answer: `answer(frame)` answers the latest request.
class FakeSource implements DetailsSource {
  sequence = 0;
  unitId = NO_UNIT;
  latest: UnitDetails | null = null;
  requestDetails(unitId: number): number {
    this.sequence += 2;
    this.unitId = unitId;
    return this.sequence;
  }
  readDetails(): UnitDetails | null {
    return this.latest;
  }
  answer(frame: number): void {
    this.latest = { requestSequence: this.sequence, unitId: this.unitId, frame } as UnitDetails;
  }
}

test("the answer to the standing request is given out", () => {
  const source = new FakeSource();
  const details = new DetailsRequest(source);
  details.ask(5);
  assert.equal(details.answer(), null);
  source.answer(900);
  assert.equal(details.answer()?.frame, 900);
});

test("after a restart the request is asked again and the earlier answer is not given out", () => {
  const source = new FakeSource();
  const details = new DetailsRequest(source);
  details.ask(5);
  source.answer(900);
  details.restart();
  assert.equal(source.sequence, 4);
  assert.equal(source.unitId, 5);
  assert.equal(details.answer(), null, "answered at 900, before the seek");
  source.answer(300);
  assert.equal(details.answer()?.frame, 300);
});

test("with nothing asked for, a restart asks for nothing", () => {
  const source = new FakeSource();
  new DetailsRequest(source).restart();
  assert.equal(source.sequence, 0);
});

const list = (...ids: number[]) => ({ size: ids.length, idAt: (i: number) => ids[i] as number });

test("one selected unit's details are asked for once and left standing", () => {
  const source = new FakeSource();
  const details = new DetailsRequest(source);
  details.follow(list(7));
  details.follow(list(7));
  assert.deepEqual([source.unitId, source.sequence], [7, 2]);
  details.follow(list(7, 8)); // several: the standing request stays
  assert.deepEqual([source.unitId, source.sequence], [7, 2]);
});

test("with nothing selected the selection's request is taken back, a page's own left standing", () => {
  const source = new FakeSource();
  const details = new DetailsRequest(source);
  details.follow(list(7));
  details.follow(list());
  assert.equal(source.unitId, NO_UNIT);
  details.ask(3);
  details.follow(list());
  assert.equal(source.unitId, 3);
});
