import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ORDERS_LUA } from "./luaui-orders.mjs";

// The orders chunk runs under Lua 5.1 against a stand-in engine: the build grid snaps to 16 elmos
// (a footprint of 4 x 2 squares, which sits on whole build squares), a place is blocked where
// x > 1000, and the held keys, facing and spacing are set per run. Each answer is printed as
// its places "x,z,facing,test" (or what it returns), then the formation calls, one per line.
const PRELUDE = `
UnitDefs = { [7] = { xsize = 4, zsize = 2 } }
keys = { alt = false, ctrl = false, meta = false, shift = false }
facing, spacing, invert = 0, 0, false
calls = {}
local function snap(v) return math.floor(v / 16 + 0.5) * 16 end
Spring = {
  Pos2BuildPos = function(_, x, _, z) return snap(x), 5, snap(z) end,
  TestBuildOrder = function(_, x) return x > 1000 and 0 or 3 end,
  GetModKeyState = function() return keys.alt, keys.ctrl, keys.meta, keys.shift end,
  GetInvertQueueKey = function() return invert end,
  GetBuildFacing = function() return facing end,
  GetBuildSpacing = function() return spacing end,
  GetGroundHeight = function() return 5 end,
  GetSelectedUnits = function() return {} end,
  GetUnitDefID = function() end,
}
VFS = { DirList = function() return {} end }
local function call(name) return function(...)
  local args = { name }
  for _, v in ipairs({ ... }) do args[#args + 1] = type(v) == "table" and (v[1] .. "," .. v[2] .. "," .. v[3]) or tostring(v) end
  calls[#calls + 1] = table.concat(args, " ")
  return true
end end
WG = { customformations = { StartFormation = call("start"), AddFormationNode = call("add"),
  EndFormation = call("end"), CancelFormation = call("cancel"), GetFormationCommand = function() return 10 end } }
`;

const SHOW = `
local function show(answer)
  if answer.builds then
    local parts = {}
    for _, b in ipairs(answer.builds) do parts[#parts + 1] = b[1] .. "," .. b[3] .. "," .. b[4] .. "," .. b[5] end
    if answer.snap then parts[#parts + 1] = "from " .. answer.snap[1] .. "," .. answer.snap[3] end
    return table.concat(parts, " ")
  end
  local parts = {}
  for k, v in pairs(answer) do parts[#parts + 1] = k .. "=" .. tostring(v) end
  table.sort(parts)
  return table.concat(parts, " ")
end
`;

// Runs `setup` (Lua), then each request; prints each answer, then the orders and calls made.
function run(setup, ...requests) {
  const driver = `${PRELUDE}
local REQUESTS = assert(loadfile(arg[1]))()
${SHOW}
${setup}
for i = 2, #arg do
  local name, argument = arg[i]:match("^(%S+)%s*(.*)$")
  local answer, why = REQUESTS[name](argument)
  print(answer and show(answer) or ("failed: " .. why))
end
for _, line in ipairs(calls) do print("call " .. line) end`;
  const dir = mkdtempSync(join(tmpdir(), "orders-"));
  writeFileSync(join(dir, "orders.lua"), `${ORDERS_LUA}\nreturn ORDER_REQUESTS\n`);
  writeFileSync(join(dir, "driver.lua"), driver);
  const result = spawnSync(
    "lua5.1",
    [join(dir, "driver.lua"), join(dir, "orders.lua"), ...requests],
    {
      encoding: "utf8",
    },
  );
  assert.equal(result.stderr, "");
  return result.stdout.trim().split("\n");
}

test("without the queue key a building goes where the pointer is, on the grid, tested", () => {
  assert.deepEqual(run("", "placement 7 0 0 1003 41"), ["1008,48,0,0"]);
});

test("a drag with the queue key is a line of footprints along its longer axis", () => {
  // x steps by 4 squares (32 elmos): (100 + 44.8) / 32 = 4 places, z follows the slope.
  assert.deepEqual(run("keys.shift = true", "placement 7 0 0 100 20"), [
    "0,0,0,3 32,0,0,3 64,16,0,3 96,16,0,3",
  ]);
});

test("Ctrl keeps the line straight and the facing turns the footprint", () => {
  // facing 1: the footprint is 2 x 4 squares, so x steps by 16 elmos to the snapped 48.
  assert.deepEqual(run("keys.shift, keys.ctrl, facing = true, true, 1", "placement 7 0 0 40 20"), [
    "0,0,1,3 16,0,1,3 32,0,1,3 48,0,1,3",
  ]);
});

test("the build spacing widens the steps", () => {
  assert.deepEqual(run("keys.shift, spacing = true, 2", "placement 7 0 0 100 0"), [
    "0,0,0,3 64,0,0,3",
  ]);
});

test("Alt fills the rectangle row by row, back and forth", () => {
  assert.deepEqual(run("keys.shift, keys.alt = true, true", "placement 7 0 0 40 20"), [
    "0,0,0,3 32,0,0,3 32,16,0,3 0,16,0,3",
  ]);
});

test("Alt and Ctrl give the rectangle's edge only", () => {
  // 3 columns of 32 and 4 rows of 16 elmos to the snapped (64, 48): down, right, up, left.
  const edge = "0,16 0,32 0,48 32,48 64,48 64,32 64,16 64,0 32,0 0,0";
  assert.deepEqual(
    run("keys.shift, keys.alt, keys.ctrl = true, true, true", "placement 7 0 0 70 40"),
    [edge.replaceAll(/(\d+,\d+)/g, "$1,0,3")],
  );
});

// Building 9 (4 x 4 squares) stands as unit 50 at (320, 320), and one is queued at (640, 320);
// building 3 has the same size.
const NEIGHBOURS = `
keys.shift, keys.ctrl = true, true
UnitDefs[9], UnitDefs[3] = { xsize = 4, zsize = 4 }, { xsize = 4, zsize = 4 }
queue = { { id = -9, params = { 640, 5, 320, 0 } }, { id = 10, params = { 0, 0, 0 } } }
Spring.GetSelectedUnits = function() return { 1 } end
Spring.GetUnitCommands = function() return queue end
Spring.GetUnitDefID = function(id) return id == 50 and 9 or nil end
Spring.GetUnitPosition = function() return 320, 5, 320 end
Spring.GetUnitBuildFacing = function() return 0 end
`;

const placesIn = ([text]) => text.split(" ").length;

test("Shift and Ctrl over a unit build a ring around it, each side facing its own way", () => {
  const [ring] = run(NEIGHBOURS, "placement 3 320 320 320 320 50");
  const facings = ring.split(" ").map((place) => place.split(",")[2]);
  assert.deepEqual(facings, ["3", "3", "2", "2", "1", "1", "0", "0"]);
});

test("Shift and Ctrl over a queued building build a ring around that", () => {
  assert.equal(placesIn(run(NEIGHBOURS, "placement 3 650 330 650 330")), 8);
});

test("a ring leaves out the places that would cancel a queued building", () => {
  const queued = `${NEIGHBOURS} queue[1].params[1] = 352`; // against the unit's east side
  assert.equal(placesIn(run(queued, "placement 3 320 320 320 320 50")), 7);
});

test("a unit that is not seen has no ring", () => {
  assert.equal(placesIn(run(NEIGHBOURS, "placement 3 320 320 320 320 51")), 1);
});

test("the inverted queue key queues without Shift", () => {
  assert.deepEqual(run("invert = true", "placement 7 0 0 40 0"), ["0,0,0,3 32,0,0,3"]);
});

test("a placement that is not a building and two points is refused", () => {
  assert.deepEqual(run("", "placement 9 0 0 1 1", "placement 7 0 0"), [
    "failed: placement wants a building and two points",
    "failed: placement wants a building and two points",
  ]);
});

test("a formation is started, drawn and ended through BAR's custom formations", () => {
  assert.deepEqual(
    run("", "formation start 10 100 200", "formation add 110 200 120 205", "formation end 130 210"),
    [
      "ok=true",
      "added=2",
      "ok=true",
      "call start 100,5,200 10 false",
      "call add 110,5,200",
      "call add 120,5,205",
      "call end 130,5,210 10",
    ],
  );
});

test("a formation step that is not known, or without custom formations, is refused", () => {
  assert.deepEqual(run("", "formation turn"), [
    "failed: formation wants start, add, end or cancel",
  ]);
  assert.deepEqual(run("WG.customformations = nil", "formation cancel"), [
    "failed: no custom formations",
  ]);
});

// BAR's resource spot API, stood in for: extractor 8 (2 x 2 squares) on one metal spot at
// (400, 400), a queued building 7 at (100, 100) when `queued`; the API's calls are recorded.
const SPOTS = `
UnitDefs[8] = { xsize = 2, zsize = 2 }
queued = false
WG.resource_spot_finder = { isMetalMap = false, metalSpotsList = { { x = 400, z = 400 } }, geoSpotsList = {} }
WG.resource_spot_builder = {
  GetMexBuildings = function() return { [8] = 0.002 } end,
  GetGeoBuildings = function() return {} end,
  GetMexConstructors = function() return "mexers" end,
  GetGeoConstructors = function() return "geoers" end,
  GetSelectedBuildQueue = function() return queued and 1 or 0, { 7 }, { 100 }, { 100 }, { 0 } end,
  FindNearestValidSpotForExtractor = function(x, z, spots) return spots[1] end,
  PreviewExtractorCommand = function(_, def, spot) return { def, spot.x, 5, spot.z, facing, 0 } end,
  ApplyPreviewCmds = function(cmds, builders, shift)
    calls[#calls + 1] = "apply " .. cmds[1][2] .. "," .. cmds[1][4] .. " " .. builders .. " " .. tostring(shift)
  end,
}
Spring.SetActiveCommand = function(n) calls[#calls + 1] = "active " .. n end
`;

test("an extractor snaps to the nearest spot, drawn from the pointer's own place", () => {
  assert.deepEqual(run(SPOTS, "placement 8 0 0 350 390"), ["400,400,0,3 from 352,384"]);
});

test("an extractor does not snap on a metal map, nor over a queued building", () => {
  assert.deepEqual(
    run(`${SPOTS} WG.resource_spot_finder.isMetalMap = true`, "placement 8 0 0 350 390"),
    ["352,384,0,3"],
  );
  assert.deepEqual(run(`${SPOTS} queued = true`, "placement 8 0 0 110 100"), ["112,96,0,3"]);
});

test("other buildings do not snap", () => {
  assert.deepEqual(run(SPOTS, "placement 7 0 0 350 390"), ["352,384,0,3"]);
});

test("a click gives the snapped extractor to its builders and ends the command", () => {
  assert.deepEqual(run(SPOTS, "extractor 8 350 390"), [
    "given=true x=400 z=400",
    "call apply 400,400 mexers false",
    "call active 0",
  ]);
});

test("with Shift the extractor is queued and the command stays", () => {
  assert.deepEqual(run(`${SPOTS} keys.shift = true`, "extractor 8 350 390"), [
    "given=true x=400 z=400",
    "call apply 400,400 mexers true",
  ]);
});

test("an extractor that does not snap is not given", () => {
  assert.deepEqual(run(`${SPOTS} queued = true`, "extractor 8 110 100"), ["given=false"]);
});

test("a command's type and name come from the selection's commands", () => {
  const descs = `
Spring.GetCmdDescIndex = function(id) return id == 10100 and 3 or nil end
Spring.GetActiveCmdDesc = function(i) return { id = 10100, type = 20, name = "Area Mex", action = "areamex" } end`;
  assert.deepEqual(run(descs, "command 10100", "command 5"), [
    "action=areamex id=10100 name=Area Mex title=Area Mex type=20",
    "failed: no such command offered: 5",
  ]);
});

test("an area command's one parameter is its largest radius", () => {
  const descs = `
Spring.GetCmdDescIndex = function(id) return 3 end
Spring.GetActiveCmdDesc = function(i) return { id = 10100, type = 11, name = "Area", params = { "300" } } end`;
  assert.deepEqual(run(descs, "command 10100"), [
    "id=10100 name=Area radius=300 title=Area type=11",
  ]);
});

test("a command is titled as BAR's order menu does, from the names in its language files", () => {
  const descs = `
Spring.GetCmdDescIndex = function(id) return id == 10100 and 3 or 4 end
Spring.GetActiveCmdDesc = function(i) return i == 3 and { id = 10100, type = 11, name = "Mex", action = "areamex" } or { id = 10, type = 10, name = "M", action = "move" } end
VFS = { DirList = function() return { "a.json", "b.json" } end, LoadFile = function(file) return file end }
Json = { decode = function(file)
  if file == "b.json" then return { commands = { areamex = "Area Mex" } } end
  return { ui = { orderMenu = { move = "Move" } } }
end }`;
  assert.deepEqual(run(descs, "command 10100", "command 10"), [
    "action=areamex id=10100 name=Mex title=Area Mex type=11",
    "action=move id=10 name=M title=Move type=10",
  ]);
});

test("a command without a translation keeps its name", () => {
  const descs = `
Spring.GetCmdDescIndex = function() return 3 end
Spring.GetActiveCmdDesc = function() return { id = 9, type = 11, name = "Mex", action = "nothing" } end`;
  assert.deepEqual(run(descs, "command 9"), ["action=nothing id=9 name=Mex title=Mex type=11"]);
});
