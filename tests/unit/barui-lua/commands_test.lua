local h = dofile("tests/unit/barui-lua/harness.lua")
local Commands = h.load("commands.lua")

local function install()
	local sent, facings = {}, {}
	local spring = {
		SendCommands = function(commands)
			for _, command in ipairs(commands) do
				sent[#sent + 1] = command
			end
		end,
		SetBuildFacing = function(facing)
			facings[#facings + 1] = facing
		end,
	}
	Commands.Install(spring)
	return spring, sent, facings
end

h.test("shadows and font commands never reach the engine", function()
	local spring, sent = install()
	spring.SendCommands("shadows 1 2048")
	spring.SendCommands("Shadows 0 1024")
	spring.SendCommands("font Exo2-SemiBold.otf")
	h.eq(#sent, 0)
end)

h.test("a named build facing is set by the Lua call instead", function()
	local spring, sent, facings = install()
	spring.SendCommands({ "buildfacing east" })
	h.eq(facings[1], 1)
	h.eq(#sent, 0)
end)

h.test("turning the facing by a step stays the engine's", function()
	local spring, sent = install()
	spring.SendCommands("buildfacing inc")
	h.eq(sent[1], "buildfacing inc")
end)

h.test("other commands pass in order, however they were given", function()
	local spring, sent = install()
	spring.SendCommands({ "water 4", "shadows 1", "snd_volmaster 0" })
	spring.SendCommands("pause", "speedup")
	h.eq(table.concat(sent, ","), "water 4,snd_volmaster 0,pause,speedup")
end)

h.done()
