// The lobby page's steps into a game, one at a time. Each first asks whether the page reloads for
// a newer release (fresh-build.mjs), and a press during that wait is dropped.

// reloadsFor(step): true when the page reloads and takes the step afterwards. session(): the lobby
// we are logged in to, or null. A step is not taken in another session than it was pressed in.
// onPending(pending): shows the wait.
export function stepTaker({ reloadsFor, session, perform, onPending }) {
  let pending = false;
  const show = (value) => {
    pending = value;
    onPending(value);
  };
  return async (step) => {
    const asked = session();
    if (pending || !asked) return;
    show(true);
    if (await reloadsFor(step)) return; // still pending: the page is on its way out
    show(false);
    if (session() === asked) perform(step);
  };
}
