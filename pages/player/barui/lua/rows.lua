-- Hides the settings rows that do nothing in the page, and the switches of the page's own widgets.
-- A hidden row gets BAR's developer category, which its window leaves out, so BAR's code still
-- finds the row. Ref: BAR luaui/Include/options/model.lua showOption, rows/

local Rows = {}

local ROWS_PATH = "^luaui/include/options/rows/%w+%.lua$"
local HIDDEN = 3 -- model.lua types.dev

local function isLabel(row)
	return row.type == nil and row.name ~= nil
end

-- The children of a hidden row stand on its level.
local function visibleParent(row, hidden, parentOf)
	local parent = row.parent
	while parent and hidden[parent] do
		parent = parentOf[parent]
	end
	return parent
end

local function hideRows(rows, hidden)
	local parentOf = {}
	for _, row in ipairs(rows) do
		if row.id then
			parentOf[row.id] = row.parent
		end
	end
	for _, row in ipairs(rows) do
		if hidden[row.id] then
			row.category = HIDDEN
		else
			row.parent = visibleParent(row, hidden, parentOf)
		end
	end
end

-- A label shows only when a row below it does.
local function fitLabels(rows)
	local least = HIDDEN
	for i = #rows, 1, -1 do
		local row = rows[i]
		if isLabel(row) then
			row.category = math.max(row.category or 1, least)
			least = HIDDEN
		elseif row.type and row.available ~= false then
			least = math.min(least, row.category or 1)
		end
	end
end

local function allHidden(rows)
	for _, row in ipairs(rows) do
		if row.category ~= HIDDEN then
			return false
		end
	end
	return true
end

-- A tab without rows gets no entry in the window's column.
function Rows.Hide(rows, hidden)
	hideRows(rows, hidden)
	fitLabels(rows)
	return allHidden(rows) and {} or rows
end

-- The Plugins tab has a switch for every widget that is not the game's. Switching one of the
-- page's own off breaks the page. BAR ignores GetInfo's `hidden` outside the game's archive.
-- Ref: BAR luaui/Include/options/model.lua "add user widgets"
function Rows.HideWidgets(options, isOwn)
	local plugins, own = {}, {}
	for _, row in ipairs(options) do
		if row.group == "custom" then
			plugins[#plugins + 1] = row
			if row.widget and isOwn(row.widget) then
				own[row.id] = true
			end
		end
	end
	Rows.Hide(plugins, own)
	for _, row in ipairs(plugins) do
		-- The empty line below a label.
		if row.spacer then
			row.spacer.category = row.category
		end
	end
end

-- BAR's window adds the widgets' switches after the rows files have run, and calls
-- model.onRebuilt once the list is whole.
local function watchRebuilds(model, isOwn)
	if model.barWebWatched then
		return
	end
	model.barWebWatched = true
	local rebuilt = model.onRebuilt
	model.onRebuilt = function(...)
		Rows.HideWidgets(model.allOptions, isOwn)
		return rebuilt(...)
	end
end

-- Each rows file returns a function that makes its tab's rows anew.
function Rows.Install(vfs, ids, isOwn)
	local hidden = {}
	for _, id in ipairs(ids) do
		hidden[id] = true
	end
	local include = vfs.Include
	vfs.Include = function(path, ...)
		local made = include(path, ...)
		if type(made) ~= "function" or not path:lower():find(ROWS_PATH) then
			return made
		end
		return function(model, ...)
			watchRebuilds(model, isOwn)
			return Rows.Hide(made(model, ...), hidden)
		end
	end
end

return Rows
