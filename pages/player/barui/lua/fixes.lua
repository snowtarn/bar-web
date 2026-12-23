-- Fixes for BAR's own panels, made to a widget as BAR's handler holds it. A widget's table is
-- also its environment, so its global functions can be replaced there.

local Fixes = {}

-- BAR's players list draws names larger on screens lower than 1200 px but sizes their column
-- for the unscaled size, so a long name runs off the screen.
-- Ref: BAR gui_advplayerslist.lua, fontScaleMed in ViewResize and SetMaxPlayerNameWidth.
local function nameScale(height)
	return math.max(1, math.min(1.2, 1 + (1 - height / 1200) * 0.5))
end

local function widenNames(widget, spring)
	local width = widget.SetMaxPlayerNameWidth
	if type(width) ~= "function" then
		return
	end
	widget.SetMaxPlayerNameWidth = function()
		local _, height = spring.GetViewGeometry()
		return width() * nameScale(height)
	end
	return widget.SetModulesPositionX -- lays the panel out again
end

-- BAR's mission window lies over the middle of the map, often over the player's start box, and
-- keeps the clicks on it. Until the game starts such a click closes it, so the next one places.
local function closeOnClick(widget, spring)
	local press = widget.MousePress
	if type(press) ~= "function" then
		return
	end
	widget.MousePress = function(...)
		local taken = press(...)
		if taken and spring.GetGameFrame() < 1 then
			widget.WG.missioninfo.toggle(false)
		end
		return taken
	end
end

local PLAYERS_LIST = "gui_advplayerslist.lua"

-- The music strip hangs on the players list. Without the list it lies in the screen's corner,
-- under the phone's own buttons. BAR's setting "Music player" still shows it.
local function hideMusicStrip(widget, _, admitted)
	if not admitted[PLAYERS_LIST] and type(widget.SetConfigData) == "function" then
		widget:SetConfigData({ showGUI = false })
	end
end

local FIXES = {
	[PLAYERS_LIST] = widenNames,
	["gui_mission_info.lua"] = closeOnClick,
	["gui_advplayerslist_music_new.lua"] = hideMusicStrip,
}

local function fix(widget, fileOf, spring, admitted)
	local apply = widget and FIXES[fileOf(widget)]
	return apply and apply(widget, spring, admitted)
end

-- Widgets already loaded are laid out again, later ones are fixed before their Initialize.
function Fixes.Install(handler, fileOf, spring, admitted)
	for _, widget in ipairs(handler.widgets or {}) do
		local layOut = fix(widget, fileOf, spring, admitted)
		if layOut then
			layOut()
		end
	end
	local insert = handler.InsertWidgetRaw
	handler.InsertWidgetRaw = function(self, widget, ...)
		fix(widget, fileOf, spring, admitted)
		return insert(self, widget, ...)
	end
end

return Fixes
