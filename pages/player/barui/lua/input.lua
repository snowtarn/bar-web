-- Feeds the page's view size, pointer and typed text to BAR's LuaUI call-ins, one line per event.
-- A widget that takes a press owns the mouse until every button is up (engine: CMouseHandler::MousePress).
-- Keys come through the engine's own keyboard, not here.

local Input = {}

Input.view = { width = 1920, height = 1080 }
-- Where the pointer is while it is over nothing of the view: a finger lifted, or the page's own bars.
local NOWHERE = -1
-- `offscreen`: a mouse left the window. BAR's info panel then stops following the game, as in the
-- native game, so a lifted finger or a mouse that has not moved yet does not count.
Input.mouse = { x = NOWHERE, y = NOWHERE, buttons = { false, false, false }, offscreen = false }
-- `button` mirrors the engine's activeButtonIdx, which its moves name.
Input.owner = { owns = false, button = 1 }
-- {number, taken}, oldest first. `count` counts all ever given.
Input.answers = { count = 0 }

local ANSWERS_KEPT = 8
Input.hover = { kind = nil, id = nil, ground = nil }

local view, mouse, hover, owner = Input.view, Input.mouse, Input.hover, Input.owner
local answers = Input.answers

function Input.InstallView(gl)
	Spring.GetViewGeometry = function()
		return view.width, view.height, 0, 0
	end
	Spring.GetWindowGeometry = function()
		return view.width, view.height, 0, 0, 0, 0, 0, 0
	end
	Spring.GetScreenGeometry = function()
		return view.width, view.height, 0, 0
	end
	gl.GetViewSizes = function()
		return view.width, view.height
	end
	Spring.GetMouseState = function()
		local b = mouse.buttons
		return mouse.x, mouse.y, b[1], b[2], b[3], mouse.offscreen, false
	end
	Spring.TraceScreenRay = Input.TraceAtPointer(Spring.TraceScreenRay)
end

local function hoverAnswer(onlyCoords)
	if hover.kind and not onlyCoords then
		return hover.kind, hover.id
	end
	if hover.ground then
		return "ground", { hover.ground[1], hover.ground[2], hover.ground[3] }
	end
	return nil
end

-- At the pointer the page answers, since the headless engine's camera is not the page's.
function Input.TraceAtPointer(trace)
	return function(x, y, onlyCoords, ...)
		if x == mouse.x and y == mouse.y then
			return hoverAnswer(onlyCoords)
		end
		if trace then
			return trace(x, y, onlyCoords, ...)
		end
	end
end

local function call(name, ...)
	local fn = _G[name]
	if fn then
		return fn(...)
	end
end

local function moveTo(x, y)
	local dx, dy = x - mouse.x, y - mouse.y
	mouse.x, mouse.y, mouse.offscreen = x, y, false
	return dx, dy
end

-- Widgets judge presses by hover state from their last Update, and a tick's lines all arrive
-- before Update. So a press after a move first runs Update at the press (Input.RefreshHover).
local moved = true

local function refreshHover()
	if not Input.RefreshHover or not moved then
		return
	end
	moved = false
	Input.RefreshHover()
end

-- Widgets throttle hover checks by os.clock, the top bar to 33 ms. A refresh moves the clock
-- they captured forward for its duration, so the check runs.
local FRESH_SECONDS = 0.1
local skew = 0

function Input.InstallClock()
	local clock = os.clock
	os.clock = function()
		return clock() + skew
	end
end

function Input.WithFreshClock(fn)
	skew = FRESH_SECONDS
	local ok, err = pcall(fn)
	skew = 0
	if not ok then
		error(err, 0)
	end
end

local handlers = {}

function handlers.view(w)
	view.width, view.height = tonumber(w[2]) or view.width, tonumber(w[3]) or view.height
end

local function takeHover(w)
	hover.kind, hover.id, hover.ground = nil, nil, nil
	local i = 4
	if w[i] == "unit" or w[i] == "feature" then
		hover.kind, hover.id = w[i], tonumber(w[i + 1])
		i = i + 2
	end
	if w[i] == "ground" then
		hover.ground = { tonumber(w[i + 1]), tonumber(w[i + 2]), tonumber(w[i + 3]) }
	end
end

local function answer(number, taken)
	if not number then
		return
	end
	answers[#answers + 1] = { number, taken }
	if #answers > ANSWERS_KEPT then
		table.remove(answers, 1)
	end
	answers.count = answers.count + 1
end

-- "P <number> <1 taken|0 not> ..."
function Input.AnswerLine()
	if #answers == 0 then
		return nil
	end
	local words = { "P" }
	for _, a in ipairs(answers) do
		words[#words + 1] = a[1]
		words[#words + 1] = a[2] and 1 or 0
	end
	return table.concat(words, " ")
end

local function anyButton()
	local b = mouse.buttons
	return b[1] or b[2] or b[3]
end

-- move <x> <y> [unit|feature <id>] [ground <x> <y> <z>]. Drags reach LuaUI only while it owns the press.
function handlers.move(w)
	local x, y = tonumber(w[2]), tonumber(w[3])
	takeHover(w)
	local dx, dy = moveTo(x, y)
	moved = true
	if owner.owns then
		call("MouseMove", x, y, dx, dy, owner.button)
	end
end

-- press <x> <y> <button> [number]
function handlers.press(w)
	local x, y, button = tonumber(w[2]), tonumber(w[3]), tonumber(w[4])
	moved = moved or x ~= mouse.x or y ~= mouse.y
	moveTo(x, y)
	mouse.buttons[button] = true
	owner.button = button
	refreshHover()
	local taken = call("MousePress", x, y, button) and true or false
	owner.owns = owner.owns or taken
	answer(tonumber(w[5]), taken)
end

-- release <x> <y> <button>
function handlers.release(w)
	local x, y, button = tonumber(w[2]), tonumber(w[3]), tonumber(w[4])
	moveTo(x, y)
	mouse.buttons[button] = false
	local owned = owner.owns
	if not anyButton() then
		owner.owns = false
	end
	if owned then
		call("MouseRelease", x, y, button)
	end
end

-- wheel <x> <y> <notches> [number], up when notches > 0
function handlers.wheel(w)
	local x, y, notches = tonumber(w[2]), tonumber(w[3]), tonumber(w[4]) or 0
	moved = moved or x ~= mouse.x or y ~= mouse.y
	moveTo(x, y)
	refreshHover()
	local taken = call("MouseWheel", notches > 0, notches) and true or false
	answer(tonumber(w[5]), taken)
end

-- Hex-encoded UTF-8, "68c3a9" is "hé".
function Input.TextOf(hex)
	if not hex or #hex == 0 or #hex % 2 ~= 0 or hex:find("[^%x]") then
		return nil
	end
	return (hex:gsub("%x%x", function(h)
		return string.char(tonumber(h, 16))
	end))
end

-- text <hex>
function handlers.text(w)
	local text = Input.TextOf(w[2])
	if text then
		call("TextInput", text)
	end
end

function handlers.leave()
	mouse.x, mouse.y = NOWHERE, NOWHERE
	hover.kind, hover.id, hover.ground = nil, nil, nil
end

function handlers.offscreen()
	mouse.offscreen = true
end

function handlers.cancel()
	Spring.SetActiveCommand()
end

local function words(line)
	local out = {}
	for word in line:gmatch("%S+") do
		out[#out + 1] = word
	end
	return out
end

function Input.Handle(line)
	local w = words(line)
	local handler = w[1] and handlers[w[1]]
	if handler then
		handler(w)
	end
end

function Input.HandleAll(lines)
	for _, line in ipairs(lines) do
		local ok, err = pcall(Input.Handle, line)
		if not ok then
			Spring.Echo("[bar-web UI] input " .. line .. ": " .. tostring(err))
		end
	end
end

return Input
