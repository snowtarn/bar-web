// The "debug on" mark for the settings menu, with the session id to find the log by.

export function createMark(document, session) {
  const mark = document.createElement("div");
  mark.className = "debug-mark";
  mark.hidden = true;
  mark.style.cssText =
    "font:11px/1.4 ui-monospace,monospace;opacity:.75;padding:6px 8px;user-select:text;word-break:break-all";
  const show = (text) => {
    mark.textContent = text;
    mark.hidden = false;
  };
  return {
    element: mark,
    on: () => show(`debug on, session ${session}`),
    refused: (status) =>
      show(`debug on, session ${session}: the server did not take the log (${status})`),
  };
}
