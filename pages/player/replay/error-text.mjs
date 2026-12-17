// An error as text for the page's result. Engines differ: V8's stack starts with
// "Name: message", but Safari's and Firefox's stacks hold frames only.
export function errorText(error) {
  if (!(error instanceof Error) && !error?.stack) return String(error);
  const head = `${error.name}: ${error.message}`;
  return error.stack?.startsWith(head) ? error.stack : `${head}\n${error.stack ?? ""}`.trimEnd();
}
