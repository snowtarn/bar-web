import assert from "node:assert/strict";
import { test } from "node:test";
import { luaTable } from "./lua-table.mjs";

test("a local table of named entries is read", () => {
  const text = 'local data = { title = "A", index = 2, hard = true, soft = false }\nreturn nil';
  assert.deepEqual(luaTable(text), { title: "A", index: 2, hard: true, soft: false });
});

test("comments are skipped, also after a value and in long form", () => {
  const text = `local d = { -- a comment
    --[[ a long
    comment ]] a = 1, -- after a value
    --b = 2,
  }`;
  assert.deepEqual(luaTable(text), { a: 1 });
});

test("long strings keep their lines and drop the first newline", () => {
  const text = "x = { s = [[\nOne\n  Two]], t = [==[a]]b]==] }";
  assert.deepEqual(luaTable(text), { s: "One\n  Two", t: "a]]b" });
});

test("quoted strings take escapes", () => {
  assert.deepEqual(luaTable(String.raw`x = { s = "a\"b\n", t = 'it\'s' }`), {
    s: 'a"b\n',
    t: "it's",
  });
});

test("positional entries make an array, nested tables nest", () => {
  const text =
    "x = { list = { { name = 'A', n = 1 }, { name = 'B', n = -2.5 } }, sides = { 'x', 'y' } }";
  assert.deepEqual(luaTable(text), {
    list: [
      { name: "A", n: 1 },
      { name: "B", n: -2.5 },
    ],
    sides: ["x", "y"],
  });
});

test("bracketed keys, semicolons and nil entries", () => {
  assert.deepEqual(luaTable('x = { ["a b"] = 1; [2] = "z"; gone = nil }'), { "a b": 1, 2: "z" });
});

test("a number may be a fraction, an exponent or hexadecimal", () => {
  assert.deepEqual(luaTable("x = { a = 0.5, b = 1e3, c = 0x10, d = .25 }"), {
    a: 0.5,
    b: 1000,
    c: 16,
    d: 0.25,
  });
});

test("anything that would have to run is refused", () => {
  assert.throws(() => luaTable("x = { a = f() }"), /cannot read/);
  assert.throws(() => luaTable("x = { a = 1 + 2 }"), /expected/);
  assert.throws(() => luaTable("x = { a = other }"), /cannot read/);
});

test("a file without a table, or with an open string, is refused with its line", () => {
  assert.throws(() => luaTable("return 1"), /no table/);
  assert.throws(() => luaTable('x = {\n a = "open\n}'), /line 2/);
});
