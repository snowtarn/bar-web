// A won or lost game stays in sight a moment before the end screen covers it, so that the last
// blast is seen. A press of a key or a button shows the end screen at once.

const WATCH_MS = 3000;
const PRESSES = ["keydown", "pointerdown"];

// The press that brought the card may still click on it: under the pointer, or on the button that
// got the focus. That click is dropped, one of a later press is not.
function dropClickOf(press, target) {
  const drop = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const over = (event) => {
    if (event === press || event.repeat) return; // still held
    target.removeEventListener("click", drop, true);
    for (const type of PRESSES) target.removeEventListener(type, over, true);
  };
  target.addEventListener("click", drop, true);
  for (const type of PRESSES) target.addEventListener(type, over, true);
}

export function afterLastBlast(show, { target = globalThis, watchMs = WATCH_MS } = {}) {
  const end = () => {
    clearTimeout(timer);
    for (const type of PRESSES) target.removeEventListener(type, pressed, true);
    show();
  };
  const pressed = (event) => {
    if (event.repeat) return; // a key held since before the end
    dropClickOf(event, target);
    end();
  };
  const timer = setTimeout(end, watchMs);
  for (const type of PRESSES) target.addEventListener(type, pressed, true);
}
