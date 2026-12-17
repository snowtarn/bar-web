-- Stand-ins for the WG interface of BAR widgets that are not admitted.
-- Without gui_top_bar_buttons.lua the Top Bar fills WG.topbar's button half only in its own Update.
-- The chat panel updates first and calls WG.topbar.showingQuit, and BAR's handler removes the chat.

local Standins = {}

local function returnNil() end

local function returnFalse()
	return false
end

-- Ref: BAR gui_top_bar.lua provideButtonFallbacks
local NO_BUTTONS = {
	showingQuit = returnNil,
	hideWindows = returnNil,
	buttonAt = returnNil,
	GetButtonsPosition = returnNil,
	setAutoHideButtons = returnNil,
	getAutoHideButtons = returnFalse,
	getShowButtons = returnFalse,
}

Standins.BUTTONS_FILE = "gui_top_bar_buttons.lua"

-- Fills only missing names. No WG.topbar is fine, its users check for the table.
function Standins.NoButtons(wg)
	local topbar = wg and wg.topbar
	if type(topbar) ~= "table" then
		return
	end
	for name, answer in pairs(NO_BUTTONS) do
		if topbar[name] == nil then
			topbar[name] = answer
		end
	end
end

-- Returns the function of WG to run before each Update.
function Standins.For(admitted)
	if admitted[Standins.BUTTONS_FILE] then
		return function() end
	end
	return Standins.NoButtons
end

return Standins
