// Reads a Lua table literal, the way BAR keeps its scenarios. Anything that would have to run is
// refused, so the file is read and never executed. A table is an array when every entry is
// positional, else an object.

const ESCAPES = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'" };
const NUMBER = /^-?(0[xX][0-9a-fA-F]+|\d+\.?\d*([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?)/;
const NAME = /^[A-Za-z_]\w*/;
const LONG_OPEN = /^\[(=*)\[/;

class Reader {
  constructor(text) {
    this.text = text;
    this.at = 0;
  }

  fail(what) {
    const line = this.text.slice(0, this.at).split("\n").length;
    throw new Error(`Lua table: ${what} at line ${line}`);
  }

  rest() {
    return this.text.slice(this.at);
  }

  skip() {
    for (;;) {
      this.at += /^\s*/.exec(this.rest())[0].length;
      if (!this.rest().startsWith("--")) return;
      this.at += 2;
      const long = LONG_OPEN.exec(this.rest());
      if (long) this.longString(long);
      else this.at += /^[^\n]*/.exec(this.rest())[0].length;
    }
  }

  longString(open) {
    const close = `]${open[1]}]`;
    const start = this.at + open[0].length;
    const end = this.text.indexOf(close, start);
    if (end < 0) this.fail("a long string is not closed");
    this.at = end + close.length;
    const body = this.text.slice(start, end);
    return body.startsWith("\r\n") ? body.slice(2) : body.replace(/^\n/, "");
  }

  quoted(quote) {
    let out = "";
    this.at += 1;
    for (; this.at < this.text.length; this.at += 1) {
      const c = this.text[this.at];
      if (c === quote) {
        this.at += 1;
        return out;
      }
      if (c === "\n") this.fail("a string is not closed");
      if (c !== "\\") {
        out += c;
        continue;
      }
      this.at += 1;
      const escaped = ESCAPES[this.text[this.at]];
      if (escaped === undefined) this.fail(`unknown escape \\${this.text[this.at]}`);
      out += escaped;
    }
    return this.fail("a string is not closed");
  }

  expect(text) {
    this.skip();
    if (!this.rest().startsWith(text)) this.fail(`expected ${text}`);
    this.at += text.length;
  }

  take(text) {
    this.skip();
    if (!this.rest().startsWith(text)) return false;
    this.at += text.length;
    return true;
  }

  word() {
    return NAME.exec(this.rest())?.[0];
  }

  value() {
    this.skip();
    const rest = this.rest();
    const long = LONG_OPEN.exec(rest);
    if (long) return this.longString(long);
    if (rest[0] === '"' || rest[0] === "'") return this.quoted(rest[0]);
    if (rest[0] === "{") return this.table();
    const number = NUMBER.exec(rest);
    if (number) {
      this.at += number[0].length;
      return Number(number[0]);
    }
    return this.keyword();
  }

  keyword() {
    const word = this.word();
    const constants = { true: true, false: false, nil: null };
    if (!(word in constants)) this.fail(`cannot read ${JSON.stringify(this.rest().slice(0, 12))}`);
    this.at += word.length;
    return constants[word];
  }

  key() {
    this.skip();
    if (this.rest().startsWith("[") && !LONG_OPEN.test(this.rest())) {
      this.at += 1;
      const key = this.value();
      this.expect("]");
      this.expect("=");
      return key;
    }
    const word = this.word();
    if (!word) return undefined;
    const after = this.at + word.length;
    const next = /^\s*=(?!=)/.exec(this.text.slice(after));
    if (!next) return undefined;
    this.at = after + next[0].length;
    return word;
  }

  table() {
    this.expect("{");
    const named = {};
    const positional = [];
    while (!this.take("}")) {
      const key = this.key();
      const value = this.value();
      if (key === undefined) positional.push(value);
      else if (value !== null) named[key] = value;
      if (!this.take(",") && !this.take(";")) {
        this.expect("}");
        break;
      }
    }
    return positional.length > 0 && Object.keys(named).length === 0 ? positional : named;
  }
}

export function luaTable(text) {
  const reader = new Reader(text);
  const start = /^[ \t]*(local\s+)?[A-Za-z_]\w*\s*=\s*\{/m.exec(text);
  if (!start) throw new Error("Lua table: no table is assigned");
  reader.at = text.indexOf("{", start.index);
  return reader.table();
}
