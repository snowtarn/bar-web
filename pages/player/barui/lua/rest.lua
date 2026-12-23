-- Tells when LuaUI rests: the simulation stands still and nothing stirred it for a while.
-- BAR's panels animate even then (the top bar's wind blades and glow), so each of their draws is
-- a new list for the page to read and paint. Resting, the bridge draws them less often.

local Rest = {}

-- Long enough for a slow game's next frame, a hover's fade and a menu's opening.
local AWAKE_MS = 500

function Rest.New(now, msSince, frameOf)
	local rest = {}
	local stirredAt, frame = now(), nil

	function rest.Stir()
		stirredAt = now()
	end

	function rest.Resting()
		local current = frameOf()
		if current ~= frame then
			frame = current
			rest.Stir()
		end
		return msSince(stirredAt) >= AWAKE_MS
	end

	return rest
end

return Rest
