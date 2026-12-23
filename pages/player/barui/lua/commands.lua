-- Commands BAR's widgets send that the headless engine answers with a line in BAR's chat panel.
-- "shadows": it has none, the page draws its own. "font": it prints nothing, the page draws BAR's
-- text. "buildfacing <side>": the Lua call sets the same side without saying so.

local Commands = {}

local FACINGS = { south = 0, east = 1, north = 2, west = 3 }
local WITHOUT_EFFECT = { shadows = true, font = true }

local function answeredHere(spring, command)
	local name, argument = command:lower():match("^(%S+)%s*(%S*)")
	if name == "buildfacing" and FACINGS[argument] then
		spring.SetBuildFacing(FACINGS[argument])
		return true
	end
	return WITHOUT_EFFECT[name] == true
end

function Commands.Install(spring)
	local send = spring.SendCommands
	-- Takes what the engine's takes: a table of commands, or one command per argument.
	spring.SendCommands = function(first, ...)
		local commands = type(first) == "table" and first or { first, ... }
		local rest = {}
		for _, command in ipairs(commands) do
			if not answeredHere(spring, command) then
				rest[#rest + 1] = command
			end
		end
		if #rest > 0 then
			send(rest)
		end
	end
end

return Commands
