local h = dofile("tests/unit/barui-lua/harness.lua")
local Notes = h.load("notes.lua")

-- A translation table of `texts` (key -> text) as BAR's i18n has it, and the keys set on it.
local function fakeI18N(texts)
	local sets = {}
	local i18n = setmetatable({
		getLocale = function()
			return "en"
		end,
		set = function(key, value)
			sets[key] = value
			texts[(key:gsub("^en%.", ""))] = value
		end,
	}, {
		__call = function(_, key)
			return texts[key] or key
		end,
	})
	return i18n, sets
end

h.test("a key's translation gets the note, once", function()
	local i18n, sets = fakeI18N({ ["ui.vsync"] = "VSync" })
	h.eq(Notes.Mark(i18n, { "ui.vsync" }), true)
	h.eq(sets["en.ui.vsync"], "VSync\255\140\140\140  not in browser")
	h.eq(Notes.Mark(i18n, { "ui.vsync" }), false, "marked again")
end)

h.test("a key without a translation is left alone", function()
	local i18n, sets = fakeI18N({})
	h.eq(Notes.Mark(i18n, { "ui.nothing" }), false)
	h.eq(next(sets), nil)
end)

-- A VFS whose Include returns `i18n` for BAR's translations file, captured by the bridge.
local function capturedVfs(i18n)
	local vfs = {
		Include = function(path)
			return path == "modules/i18n/i18n.lua" and i18n or {}
		end,
	}
	Notes.Capture(vfs)
	return vfs
end

h.test("the window builds its rows again when a row was marked", function()
	local i18n = fakeI18N({ ["ui.a"] = "A" })
	capturedVfs(i18n).Include("modules/i18n/i18n.lua")
	local rebuilt = 0
	local wg = {
		options = {
			removeOptions = function(names)
				h.eq(#names, 0)
				rebuilt = rebuilt + 1
			end,
		},
	}
	Notes.Apply({ "ui.a" }, wg)
	Notes.Apply({ "ui.a" }, wg)
	h.eq(rebuilt, 1)
end)

h.done()
