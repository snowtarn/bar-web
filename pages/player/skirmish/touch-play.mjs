// A finger as a mouse for the skirmish, turning gestures into the feature host's mouse presses.
//   tap               left click
//   double tap        right click
//   double tap, move  right drag, or left drag with nothing selected or an area command chosen
//   finger held       left press that follows the finger
// The first tap's left click would clear the selection a double tap's right click is meant for.
// So with units selected or an area command chosen, a tap on the world waits out `deferMs`.

export const DEFER_MS = 300;
const TOUCH_POINTER = 1000; // far from the mouse's pointer id

const LEFT = 0;
const RIGHT = 2;

// `at` is in CSS pixels from the canvas's top left.
function mouseEvent(type, button, at, canvas, keys) {
  const r = canvas.getBoundingClientRect();
  const down = type !== "pointerup";
  return new PointerEvent(type, {
    pointerId: TOUCH_POINTER,
    pointerType: "mouse",
    isPrimary: true,
    button: type === "pointermove" ? -1 : button,
    buttons: down ? (button === RIGHT ? 2 : 1) : 0,
    clientX: r.left + at[0],
    clientY: r.top + at[1],
    ...keys(),
  });
}

const inside = ([x0, y0, x1, y1], [x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

// `idle()`: no command or building is chosen. `make` lets tests build their own events.
export function createPlaySink({
  host,
  canvas,
  idle,
  selected,
  overPanel,
  areaChosen = () => false,
  dragIsLeft = () => false,
  keys = () => ({}),
  make = (type, button, at) => mouseEvent(type, button, at, canvas, keys),
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
  deferMs = DEFER_MS,
}) {
  let waiting = 0; // a tap that waits for a double tap
  let button = null; // of the press in progress
  const forgetWaiting = () => {
    clearTimeout(waiting);
    waiting = 0;
  };
  const press = (which, at) => {
    button = which;
    host.pointerDown(make("pointerdown", which, at));
  };
  const move = (at) => {
    if (button !== null) host.pointerMove(make("pointermove", button, at));
  };
  const release = (at) => {
    if (button === null) return;
    const which = button;
    button = null;
    host.pointerUp(make("pointerup", which, at));
  };
  const click = (which, at) => {
    press(which, at);
    release(at);
  };
  const defers = (at) => !overPanel(at) && ((selected() && idle()) || areaChosen());
  return {
    tap(at) {
      forgetWaiting();
      if (!defers(at)) return click(LEFT, at);
      waiting = setTimeout(() => {
        waiting = 0;
        click(LEFT, at);
      }, deferMs);
    },
    secondTap: forgetWaiting,
    rightClick(at) {
      forgetWaiting();
      click(RIGHT, at);
    },
    leftDown: (at) => press(LEFT, at),
    leftMove: move,
    leftUp: release,
    rightMove(from, to) {
      if (button === null) press(dragIsLeft() ? LEFT : RIGHT, from);
      move(to);
    },
    rightUp: release,
    cancel() {
      forgetWaiting();
      if (button === null) return;
      button = null;
      host.pointerCancel(make("pointercancel", LEFT, [0, 0]), "cancel");
    },
    stop: forgetWaiting,
  };
}

export function overPictures(pictures, at) {
  return pictures.some(({ rect }) => inside(rect, at));
}
