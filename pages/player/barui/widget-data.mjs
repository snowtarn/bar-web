// Parses BAR's saved widget data, LuaUI/Config/BYAR.lua, a Lua table literal of numbers,
// booleans, strings and tables. Unreadable text yields no widgets.

const TOKEN =
  /\s*(?:--[^\n]*|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|"((?:[^"\\]|\\.)*)"|([A-Za-z_]\w*)|(\[|\]|\{|\}|=|,|;))/gy;

function* tokens(text) {
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    if (m[1] !== undefined) yield { number: Number(m[1]) };
    else if (m[2] !== undefined) yield { text: JSON.parse(`"${m[2]}"`) };
    else if (m[3] !== undefined) yield { word: m[3] };
    else if (m[4] !== undefined) yield { punct: m[4] };
  }
}

class Reader {
  constructor(text) {
    this.list = [...tokens(text)];
    this.at = 0;
  }

  peek() {
    return this.list[this.at];
  }

  next() {
    return this.list[this.at++];
  }

  expect(punct) {
    if (this.next()?.punct !== punct) throw new Error(`expected ${punct}`);
  }

  value() {
    const t = this.next();
    if (t === undefined) throw new Error("unexpected end");
    if (t.number !== undefined) return t.number;
    if (t.text !== undefined) return t.text;
    if (t.word === "true" || t.word === "false") return t.word === "true";
    if (t.punct === "{") return this.table();
    throw new Error("unexpected token");
  }

  key() {
    const t = this.next();
    if (t?.punct !== "[") return t?.word;
    const key = this.next();
    this.expect("]");
    return key?.text ?? key?.number;
  }

  table() {
    const table = {};
    while (this.peek()?.punct !== "}") {
      const key = this.key();
      this.expect("=");
      table[key] = this.value();
      if (this.peek()?.punct === "," || this.peek()?.punct === ";") this.next();
    }
    this.next();
    return table;
  }

  file() {
    if (this.next()?.word !== "return") throw new Error("not a data file");
    this.expect("{");
    return this.table();
  }
}

function savedTable(text, name) {
  try {
    const table = new Reader(text ?? "").file()[name];
    return typeof table === "object" ? table : {};
  } catch {
    return {};
  }
}

export const widgetData = (text) => savedTable(text, "data");

// 0 for a widget switched off.
export const widgetOrder = (text) => savedTable(text, "order");

export function widgetFields(text, widget) {
  const fields = widgetData(text)[widget];
  return typeof fields === "object" ? fields : {};
}
