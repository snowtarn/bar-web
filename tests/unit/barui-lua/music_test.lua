local h = dofile("tests/unit/barui-lua/harness.lua")
local Music = h.load("music.lua")

local configs = {}
local spring = {
	GetConfigInt = function(key, default)
		return configs[key] or default
	end,
	SetConfigInt = function(key, value)
		configs[key] = value
	end,
}
Music.Install(spring)

local function serial()
	return tonumber(Music.Text():match("^M (%d+) "))
end

h.test("no stream: nothing is played and the time is zero", function()
	h.eq(Music.Text(), "M 0 0.500 0 \n")
	local played, total = spring.GetSoundStreamTime()
	h.eq(played, 0)
	h.eq(total, 0)
end)

h.test("a stream is kept with its file, and answers as just begun until the page says", function()
	h.eq(spring.PlaySoundStream("music/original/peace/A - B.ogg", 1), true)
	h.eq(Music.Text(), "M 1 0.500 0 music/original/peace/A - B.ogg\n")
	local played, total = spring.GetSoundStreamTime()
	h.near(played, 0.001)
	h.eq(total, 3600)
end)

h.test("the page's time is taken for the stream it is about, and for no other", function()
	h.eq(Music.Handle("music 1 12.50 193.30"), true)
	local played, total = spring.GetSoundStreamTime()
	h.near(played, 12.5)
	h.near(total, 193.3)
	Music.Handle("music 7 1.00 2.00")
	played = spring.GetSoundStreamTime()
	h.near(played, 12.5, "a time for another stream")
	h.eq(Music.Handle("seen 3"), false)
end)

h.test("the channel's volume comes from the widget's calls and the config key", function()
	spring.SetSoundStreamVolume(0.25)
	h.eq(Music.Text():match("^M %d+ (%S+)"), "0.250")
	spring.SetConfigInt("snd_volmusic", 80)
	h.eq(Music.Text():match("^M %d+ (%S+)"), "0.800")
	h.eq(configs.snd_volmusic, 80, "the engine's config is set as well")
	spring.SetConfigInt("music", 0)
	h.eq(Music.Text():match("^M %d+ (%S+)"), "0.800", "another key")
end)

h.test("pause toggles, a new stream starts unpaused, stop leaves no file", function()
	spring.PauseSoundStream()
	h.eq(Music.Text():match("^M %d+ %S+ (%d)"), "1")
	spring.PauseSoundStream()
	h.eq(Music.Text():match("^M %d+ %S+ (%d)"), "0")
	spring.PauseSoundStream()
	local before = serial()
	spring.PlaySoundStream("music/original/warhigh/C.ogg", 0.5)
	h.eq(serial(), before + 1)
	h.eq(Music.Text():match("^M %d+ %S+ (%d)"), "0")
	h.near(tonumber(Music.Text():match("^M %d+ (%S+)")), 0.4, "stream volume times channel")
	spring.StopSoundStream()
	h.eq(serial(), before + 2)
	h.eq(Music.Text():match(" (%S*)\n$"), "")
	local played, total = spring.GetSoundStreamTime()
	h.eq(played + total, 0)
end)

h.done()
