// An error's details as the usage statistics send them: class, message, stack frames without the
// page's origin or queries, causes, and a signature that names it across repeats. Each part is
// capped (CAPS), so that one error is a few kilobytes at most.

export const CAPS = {
  message: 1024,
  cause: 1024,
  stack: 4096,
  frames: 30,
  log: 2048,
  logLines: 20,
};
const CAUSES = 3;
const NAME = /^[A-Za-z_$][\w$.]{0,39}$/;
const FRAME = /^\s*at\s|@|^\s*\S+\s+\(?\S+:\d+:\d+\)?$/; // Chrome's "at", Firefox's and Safari's "@"

export const cap = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function withoutOrigin(text, origin) {
  const local = origin ? text.split(origin).join("") : text;
  return local.replace(/[?#][^\s:)]*(?=:\d+:\d+|\)|\s|$)/g, "");
}

// Without the message lines Chrome puts first.
export function stackFrames(stack, origin) {
  if (typeof stack !== "string") return "";
  const frames = stack
    .split("\n")
    .filter((line) => FRAME.test(line))
    .slice(0, CAPS.frames)
    .map((line) => withoutOrigin(line.trim().replace(/^at\s+/, ""), origin));
  return cap(frames.join("\n"), CAPS.stack);
}

// Undefined for a plain object or a value.
const nameOf = (error) => {
  const name = error?.name ?? error?.constructor?.name;
  return typeof name === "string" && NAME.test(name) && name !== "Object" ? name : undefined;
};

const messageOf = (error) =>
  error instanceof Error || typeof error?.message === "string"
    ? String(error.message)
    : String(error);

export function causeChain(error) {
  const chain = [];
  for (let cause = error?.cause; cause != null && chain.length < CAUSES; cause = cause.cause) {
    const name = nameOf(cause);
    chain.push(name ? `${name}: ${messageOf(cause)}` : messageOf(cause));
  }
  return chain.length > 0 ? cap(chain.join(" <- "), CAPS.cause) : undefined;
}

export function logTail(lines, origin) {
  if (!Array.isArray(lines) || lines.length === 0) return undefined;
  const tail = lines.slice(-CAPS.logLines).map((line) => withoutOrigin(String(line), origin));
  const text = tail.join("\n");
  return text.length > CAPS.log ? `…${text.slice(-(CAPS.log - 1))}` : text;
}

// FNV-1a over `text`, as 8 hex digits.
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

// Numbers are taken out of the message: an address or a count differs between repeats.
export function signature(kind, message, stack) {
  const firstFrame = stack.split("\n")[0].replace(/:\d+:\d+/g, "");
  return hash(`${kind}|${message.replace(/[0-9]+/g, "#")}|${firstFrame}`);
}

export function errorDetail(kind, error, origin) {
  const message = cap(withoutOrigin(messageOf(error ?? "unknown"), origin), CAPS.message);
  const stack = stackFrames(error?.stack, origin);
  return {
    kind,
    class: nameOf(error),
    message,
    stack: stack || undefined,
    cause: causeChain(error),
    sig: signature(kind, message, stack),
  };
}
