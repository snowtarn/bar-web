-- Measures each admitted panel's draws against its budget and writes the T and W statistics lines.
-- Time is budgeted on the mean, since list rebuilds spike. Size is checked on every draw.

local Budget = {}

local function round(x)
	return math.floor(x * 1000 + 0.5) / 1000
end

-- `admitted`: panel file -> {ms, bytes}.
function Budget.New(admitted)
	return { admitted = admitted, panels = {} }
end

function Budget.Add(keeper, panel, ms, bytes)
	local s = keeper.panels[panel] or { draws = 0, msTotal = 0, msMax = 0, bytesMax = 0, over = 0 }
	keeper.panels[panel] = s
	local limit = keeper.admitted[panel] or {}
	s.draws = s.draws + 1
	s.msTotal = s.msTotal + ms
	s.msMax = math.max(s.msMax, ms)
	s.bytesMax = math.max(s.bytesMax, bytes)
	if bytes > (limit.bytes or math.huge) then
		s.over = s.over + 1
	end
end

local function sortedKeys(t)
	local keys = {}
	for key in pairs(t) do
		keys[#keys + 1] = key
	end
	table.sort(keys)
	return keys
end

local function panelLine(panel, s, limit)
	return table.concat({
		"T", panel, s.draws, round(s.msTotal), round(s.msMax), s.bytesMax, limit.ms or 0, limit.bytes or 0, s.over,
	}, " ")
end

-- `unsupported`: panel -> call -> count.
function Budget.Text(keeper, unsupported)
	local lines = {}
	for _, panel in ipairs(sortedKeys(keeper.panels)) do
		lines[#lines + 1] = panelLine(panel, keeper.panels[panel], keeper.admitted[panel] or {})
	end
	for _, panel in ipairs(sortedKeys(unsupported)) do
		local calls = unsupported[panel]
		for _, call in ipairs(sortedKeys(calls)) do
			lines[#lines + 1] = table.concat({ "W", panel, call, calls[call] }, " ")
		end
	end
	return table.concat(lines, "\n")
end

return Budget
