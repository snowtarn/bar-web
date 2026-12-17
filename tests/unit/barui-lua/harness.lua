-- A tiny test harness for the UI bridge's Lua (run by tests/unit/barui-lua.bats with Lua 5.1):
-- loads a bridge file with the engine's globals faked, and runs named tests.
local harness = {}

local dir = arg[1] or "pages/player/barui/lua/"

function harness.load(file)
	return dofile(dir .. file)
end

local failures = 0

function harness.test(name, fn)
	local ok, err = pcall(fn)
	if ok then
		print("ok " .. name)
	else
		failures = failures + 1
		print("not ok " .. name .. ": " .. tostring(err))
	end
end

function harness.eq(actual, expected, what)
	if actual ~= expected then
		error((what or "value") .. ": expected " .. tostring(expected) .. ", got " .. tostring(actual), 2)
	end
end

function harness.near(actual, expected, what)
	if math.abs(actual - expected) > 1e-6 then
		error((what or "value") .. ": expected " .. tostring(expected) .. ", got " .. tostring(actual), 2)
	end
end

-- The lines of a draw list that start with `kind`.
function harness.records(list, kind)
	local out = {}
	for line in list:gmatch("[^\n]+") do
		if line:sub(1, #kind + 1) == kind .. " " or line == kind then
			out[#out + 1] = line
		end
	end
	return out
end

function harness.done()
	os.exit(failures == 0 and 0 or 1)
end

return harness
