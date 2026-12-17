-- Catches BAR's music widget's Spring stream calls so the page plays the music.
-- The headless engine plays no sound. Wire format: docs/snapshot.md, "UI channel", the M line.

local Music = {}

local VOLUME_KEY = "snd_volmusic"
local DEFAULT_VOLUME = 50
-- Seconds, until the page knows the length. Until then the stream reads as just begun
-- so the widget does not pick another track.
local UNKNOWN_TOTAL = 3600

local state = {
	serial = 0, -- changes with every stream started or stopped
	file = "", -- the stream's file, "" when none
	paused = false,
	volume = 1,
	channel = DEFAULT_VOLUME * 0.01,
	played = 0,
	total = 0,
}

local function begin(file, volume)
	state.serial = state.serial + 1
	state.file = file
	state.paused = false
	state.volume = volume
	state.played = file == "" and 0 or 0.001
	state.total = file == "" and 0 or UNKNOWN_TOTAL
end

function Music.Install(spring)
	local setConfig = spring.SetConfigInt
	state.channel = spring.GetConfigInt(VOLUME_KEY, DEFAULT_VOLUME) * 0.01

	spring.PlaySoundStream = function(file, volume)
		begin(tostring(file), tonumber(volume) or 1)
		return true
	end
	spring.StopSoundStream = function()
		begin("", 1)
	end
	spring.PauseSoundStream = function()
		state.paused = not state.paused
	end
	spring.SetSoundStreamVolume = function(volume)
		state.channel = tonumber(volume) or state.channel
	end
	spring.GetSoundStreamTime = function()
		return state.played, state.total
	end
	-- (engine: Sound.cpp) reads the music channel's volume from this key
	spring.SetConfigInt = function(key, value, ...)
		if key == VOLUME_KEY and tonumber(value) then
			state.channel = tonumber(value) * 0.01
		end
		return setConfig(key, value, ...)
	end
end

-- Input line "music <serial> <played> <total>". Returns true if the line was one.
function Music.Handle(line)
	local serial, played, total = line:match("^music (%d+) ([%d.]+) ([%d.]+)$")
	if not serial then
		return false
	end
	if tonumber(serial) == state.serial then
		state.played, state.total = tonumber(played), tonumber(total)
	end
	return true
end

-- "M <serial> <volume> <paused 0|1> <file>", file last since it may hold spaces.
function Music.Text()
	local volume = state.volume * state.channel
	return string.format("M %d %.3f %d %s\n", state.serial, volume, state.paused and 1 or 0, state.file)
end

return Music
