import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlaySink, overPictures } from "./touch-play.mjs";

// A sink on a fake host that lists the presses it gets as "type button x,y"; `page` sets what it
// asks of the page. Timers are the test's own: `fire()` runs the waiting one.
function sinkOn(page = {}) {
  const heard = [];
  const note = (e) => heard.push(`${e.type} ${e.button} ${e.at}`);
  const host = {
    pointerDown: note,
    pointerMove: note,
    pointerUp: note,
    pointerCancel: (_e, why) => heard.push(`cancel ${why}`),
  };
  let timer = null;
  const sink = createPlaySink({
    host,
    canvas: null,
    idle: () => true,
    selected: () => false,
    overPanel: () => false,
    make: (type, button, at) => ({ type, button, at }),
    setTimeout: (run) => {
      timer = run;
      return 1;
    },
    clearTimeout: () => {
      timer = null;
    },
    ...page,
  });
  return { sink, heard, fire: () => timer?.(), waiting: () => timer !== null };
}

test("a tap is a left click", () => {
  const { sink, heard } = sinkOn();
  sink.tap([10, 20]);
  assert.deepEqual(heard, ["pointerdown 0 10,20", "pointerup 0 10,20"]);
});

test("a double tap is a right click", () => {
  const { sink, heard } = sinkOn();
  sink.rightClick([10, 20]);
  assert.deepEqual(heard, ["pointerdown 2 10,20", "pointerup 2 10,20"]);
});

test("with units selected a tap on the world waits, and a double tap takes its place", () => {
  const { sink, heard, waiting } = sinkOn({ selected: () => true });
  sink.tap([10, 20]);
  assert.deepEqual([heard.length, waiting()], [0, true]);
  sink.secondTap();
  sink.rightClick([10, 20]);
  assert.deepEqual(heard, ["pointerdown 2 10,20", "pointerup 2 10,20"]);
});

test("a tap that is not followed by a second touch is a left click after the wait", () => {
  const { sink, heard, fire } = sinkOn({ selected: () => true });
  sink.tap([10, 20]);
  fire();
  assert.deepEqual(heard, ["pointerdown 0 10,20", "pointerup 0 10,20"]);
});

test("a tap on a panel, or with a command chosen, is a click at once, even with a selection", () => {
  const onPanel = sinkOn({ selected: () => true, overPanel: () => true });
  onPanel.sink.tap([1, 2]);
  assert.equal(onPanel.heard.length, 2);
  const choosing = sinkOn({ selected: () => true, idle: () => false });
  choosing.sink.tap([1, 2]);
  assert.equal(choosing.heard.length, 2);
});

test("a held finger is a left press that follows the finger and ends where it lifts", () => {
  const { sink, heard } = sinkOn();
  sink.leftDown([5, 5]);
  sink.leftMove([50, 40]);
  sink.leftUp([60, 45]);
  assert.deepEqual(heard, ["pointerdown 0 5,5", "pointermove 0 50,40", "pointerup 0 60,45"]);
});

test("a double tap and move is a right drag from where the second touch began", () => {
  const { sink, heard } = sinkOn();
  sink.rightMove([5, 5], [30, 30]);
  sink.rightMove([5, 5], [60, 30]);
  sink.rightUp([60, 30]);
  assert.deepEqual(heard, [
    "pointerdown 2 5,5",
    "pointermove 2 30,30",
    "pointermove 2 60,30",
    "pointerup 2 60,30",
  ]);
});

test("with nothing selected or an area command chosen the double tap and move is the left drag", () => {
  const { sink, heard } = sinkOn({ dragIsLeft: () => true });
  sink.rightMove([5, 5], [30, 30]);
  sink.rightUp([30, 30]);
  assert.deepEqual(heard, ["pointerdown 0 5,5", "pointermove 0 30,30", "pointerup 0 30,30"]);
});

test("a cancelled press is cancelled for the host; with none in progress nothing happens", () => {
  const { sink, heard } = sinkOn();
  sink.cancel();
  assert.deepEqual(heard, []);
  sink.leftDown([5, 5]);
  sink.cancel();
  assert.deepEqual(heard.slice(1), ["cancel cancel"]);
});

test("a point is on a panel when it is inside a picture's rectangle", () => {
  const pictures = [{ rect: [0, 0, 100, 50] }, { rect: [200, 100, 300, 160] }];
  assert.equal(overPictures(pictures, [50, 25]), true);
  assert.equal(overPictures(pictures, [250, 130]), true);
  assert.equal(overPictures(pictures, [150, 80]), false);
});

test("a tap waits for a double tap while an area command is chosen, though nothing is selected", () => {
  const { sink, heard, fire } = sinkOn({ areaChosen: () => true });
  sink.tap([10, 20]);
  assert.deepEqual(heard, []);
  fire();
  assert.deepEqual(heard, ["pointerdown 0 10,20", "pointerup 0 10,20"]);
});
