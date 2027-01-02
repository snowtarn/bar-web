// Messages between a page and a frame of ours in it, in whichever direction: what one may hold is
// written in a table, and nothing else gets through. A page brings its own table (protocol.mjs has
// the replay player's), so this file knows nothing of replays. docs/embedding.md is for the
// people at the other end.
//
// A table: {<name>: {<field>: <type>}}. A type is one of TYPES, one of them with "?" (may be null
// or absent, and is null then), or a list of records as [{<field>: <type>}, <how many at most>].
// A name or a field the table does not have is ignored, so either end may know more than the other.

const MAX_TEXT = 200;
const MAX_WORDS = 32;

const isText = (value) => typeof value === "string" && value.length <= MAX_TEXT;

const TYPES = {
  number: Number.isFinite,
  whole: Number.isSafeInteger,
  yes: (value) => typeof value === "boolean",
  text: isText,
  colour: (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value),
  words: (value) => Array.isArray(value) && value.length <= MAX_WORDS && value.every(isText),
  bytes: (value) => value instanceof ArrayBuffer,
};

/** A message that is not as its table says: `message` names the place. */
export class WrongMessage extends Error {}

function checkedField(type, value, place) {
  if (Array.isArray(type)) return checkedList(type, value, place);
  const optional = type.endsWith("?");
  if (optional && (value === null || value === undefined)) return null;
  if (TYPES[optional ? type.slice(0, -1) : type](value)) return value;
  throw new WrongMessage(`${place} is no ${type}`);
}

function checkedList([fields, most], value, place) {
  if (!Array.isArray(value)) throw new WrongMessage(`${place} is no list`);
  if (value.length > most) throw new WrongMessage(`${place} has more than ${most} entries`);
  return value.map((entry, i) => checkedRecord(fields, entry, `${place}[${i}]`));
}

function checkedRecord(fields, value, place) {
  if (typeof value !== "object" || value === null) throw new WrongMessage(`${place} is no record`);
  return Object.fromEntries(
    Object.entries(fields).map(([name, type]) => [
      name,
      checkedField(type, value[name], `${place}.${name}`),
    ]),
  );
}

/** The message with the fields of `table` alone; null for a name it does not have. */
export function checkedMessage(table, data) {
  const name = typeof data === "object" && data !== null ? data.type : null;
  if (typeof name !== "string" || !Object.hasOwn(table, name)) return null;
  return { type: name, ...checkedRecord(table[name], data, name) };
}

/**
 * One end of the conversation: gives `on[name](message)` what comes from `other` (a window) and is
 * in `hears`, and sends to it. `origin`: the other end's, "*" while it is not known: then that of
 * the first message heard. `onWrong(error)` gets the messages that break the table.
 */
export class Messages {
  constructor({ own, other, origin = "*", hears, on, onWrong = () => {} }) {
    Object.assign(this, { own, other, origin, hears, on, onWrong });
    this.listener = (event) => this.hear(event);
    own.addEventListener("message", this.listener);
  }

  send(type, fields = {}, transfer = []) {
    this.other.postMessage({ type, ...fields }, this.origin, transfer);
  }

  hear({ source, origin, data }) {
    if (source !== this.other || (this.origin !== "*" && origin !== this.origin)) return;
    try {
      const message = checkedMessage(this.hears, data);
      if (!message) return;
      // "null" is the origin of a page that has none (a file, a sandboxed frame): it cannot be named
      if (this.origin === "*" && origin !== "null") this.origin = origin;
      this.on[message.type]?.(message);
    } catch (error) {
      if (!(error instanceof WrongMessage)) throw error;
      this.onWrong(error);
    }
  }

  close() {
    this.own.removeEventListener("message", this.listener);
  }
}
