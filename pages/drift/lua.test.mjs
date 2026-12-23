import assert from "node:assert/strict";
import { test } from "node:test";
import {
  code,
  definesMember,
  drawCallIns,
  glNames,
  includes,
  offByDefault,
  supportedGl,
  wgDefined,
  wgKeys,
  wgMembers,
} from "./lua.mjs";

test("comments are removed, strings kept", () => {
  const lua = code('a("--x") -- gl.Old\n--[[ gl.Block ]] gl.Rect()');
  assert.deepEqual([...glNames(lua)], ["Rect"]);
  assert.match(lua, /"--x"/);
});

test("gl names include aliased ones, not other tables' fields", () => {
  assert.deepEqual([...glNames("local c = gl.Color\nself.gl.Not() gl.Rect()")], ["Color", "Rect"]);
});

test("constant includes", () => {
  assert.deepEqual([...includes('VFS.Include("a/b.lua") VFS.Include(dir .. "c")')], ["a/b.lua"]);
});

test("WG keys read and defined", () => {
  const lua = "WG.a.f = one\nfunction WG['b'].g() end\nWG.c = nil\nif WG.d == 1 then end";
  assert.deepEqual([...wgKeys(lua)], ["a", "b", "c", "d"]);
  assert.deepEqual([...wgDefined(lua)], ["a", "b"]);
});

test("WG members read directly and through an alias", () => {
  const lua = "WG.a.f()\nlocal api = WG and WG['b']\napi.g()";
  assert.deepEqual([...wgMembers(lua)], ["a.f", "b.g"]);
});

test("a member is defined by assignment or function, not by clearing it", () => {
  assert.ok(definesMember("WG.a = { f = one }", "f"));
  assert.ok(definesMember("function WG.a.f() end", "f"));
  assert.ok(!definesMember("WG.a.f = nil\nWG.a.f()", "f"));
});

test("draw call-ins and the default switch", () => {
  const lua =
    "function widget:GetInfo() return { enabled = false } end\nfunction widget:DrawWorld()";
  assert.deepEqual([...drawCallIns(lua)], ["DrawWorld"]);
  assert.ok(offByDefault(lua));
});

test("the supported gl names are read from the recorder's tables", () => {
  const record = `Record.SUPPORTED = {
\tgeometry = { "Color", "Rect" },
}
Record.QUERIES = { "GetSun" }
Record.NOTHING_IN_2D = {
\tDepthTest = { [false] = true },
}
`;
  assert.deepEqual([...supportedGl(record)], ["Color", "Rect", "GetSun", "DepthTest"]);
});
