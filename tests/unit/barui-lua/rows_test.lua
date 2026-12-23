local h = dofile("tests/unit/barui-lua/harness.lua")
local Rows = h.load("rows.lua")

local PATH = "luaui/Include/options/rows/gfx.lua"

local function label(name)
	return { id = name, name = name, category = 1 }
end

local function row(id, more)
	local made = { id = id, name = id, type = "bool", category = 1 }
	for key, value in pairs(more or {}) do
		made[key] = value
	end
	return made
end

-- The rows as BAR's window gets them, with `ids` hidden.
local function rowsWithout(ids, rows)
	local vfs = {
		Include = function()
			return function()
				return rows
			end
		end,
	}
	Rows.Install(vfs, ids)
	return vfs.Include(PATH)({ onRebuilt = function() end })
end

local function shown(rows)
	local ids = {}
	for _, r in ipairs(rows) do
		if r.category < 3 then
			ids[#ids + 1] = r.id
		end
	end
	return table.concat(ids, " ")
end

h.test("a hidden row leaves the window and stays in BAR's list", function()
	local rows = rowsWithout({ "vsync" }, { row("preset"), row("vsync") })
	h.eq(shown(rows), "preset")
	h.eq(#rows, 2)
end)

h.test("a row under hidden ones moves up to the first shown one", function()
	local rows = rowsWithout({ "b", "c" }, {
		row("a"),
		row("b", { parent = "a" }),
		row("c", { parent = "b" }),
		row("d", { parent = "c" }),
	})
	h.eq(rows[4].parent, "a")
end)

h.test("a label with no shown row goes, one with only advanced rows is advanced", function()
	local rows = rowsWithout({ "vsync" }, {
		label("screen"),
		row("vsync"),
		label("light"),
		row("fog", { category = 2 }),
	})
	h.eq(shown(rows), "light fog")
	h.eq(rows[3].category, 2)
end)

h.test("a row BAR leaves out does not keep its label", function()
	h.eq(shown(rowsWithout({}, { row("a"), label("b"), row("c", { available = false }) })), "a c")
end)

h.test("a tab with nothing to show has no rows", function()
	h.eq(#rowsWithout({ "voice" }, { row("voice"), label("messages") }), 0)
end)

h.test("other files come through as they are", function()
	local file = function() end
	local vfs = {
		Include = function()
			return file
		end,
	}
	Rows.Install(vfs, {})
	h.eq(vfs.Include("luaui/Include/options/upkeep.lua"), file)
end)

local function switch(id, more)
	local made = row(id, more)
	made.group, made.widget = "custom", id
	return made
end

local function heading(name)
	local made = label(name)
	made.group, made.spacer = "custom", { category = 1 }
	return made
end

local function isOwn(name)
	return name:find("^Web ") ~= nil
end

-- The list once BAR's window has built it.
local function built(options)
	local model = { allOptions = options, onRebuilt = function() end }
	local vfs = {
		Include = function()
			return function()
				return {}
			end
		end,
	}
	Rows.Install(vfs, {}, isOwn)
	vfs.Include(PATH)(model)
	model.onRebuilt()
	return options
end

h.test("the page's own widgets have no switch, other widgets keep theirs", function()
	local options = built({ heading("widgets"), switch("Web pause"), switch("Player's own") })
	h.eq(shown(options), "widgets Player's own")
end)

h.test("a heading over the page's widgets alone goes with its empty line", function()
	local options = built({ heading("widgets"), switch("Web pause"), heading("options"), row("overlay", { group = "custom" }) })
	h.eq(shown(options), "options overlay")
	h.eq(options[1].spacer.category, 3)
end)

h.test("a row of another tab that switches a widget stays", function()
	local range = row("range", { group = "gfx", widget = "Web range" })
	h.eq(shown(built({ range })), "range")
end)

h.done()
