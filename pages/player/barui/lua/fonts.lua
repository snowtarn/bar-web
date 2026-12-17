-- Replaces the headless engine's fonts, which measure one unit per byte and print nothing.
-- Metrics come from the font file's OpenType tables, Print records a text line. No kerning.

local Fonts = {}


local COLOUR_CODE, COLOUR_CODE_EX, COLOUR_RESET = 255, 254, 8
local MISSING_ADVANCE = 0.5 -- em, for a character the font has no glyph for
local DEFAULT_CAP_HEIGHT = 0.7
local DESCENDING = "[gjpqy,;%(%)%[%]{}|/@Q]"

-- OpenType tables are big-endian.

local function u16(s, at)
	local a, b = s:byte(at + 1, at + 2)
	return a * 256 + b
end

local function i16(s, at)
	local v = u16(s, at)
	return v >= 32768 and v - 65536 or v
end

local function u32(s, at)
	local a, b, c, d = s:byte(at + 1, at + 4)
	return ((a * 256 + b) * 256 + c) * 256 + d
end

local function tablesOf(s)
	local tables = {}
	for i = 0, u16(s, 4) - 1 do
		local record = 12 + 16 * i
		tables[s:sub(record + 1, record + 4)] = u32(s, record + 8)
	end
	return tables
end

-- The glyph of `code` in a format 4 subtable at `at`, or 0.
local function format4Glyph(s, at, code)
	local segX2 = u16(s, at + 6)
	local ends, starts = at + 14, at + 16 + segX2
	local deltas, ranges = starts + segX2, starts + 2 * segX2
	for seg = 0, segX2 - 2, 2 do
		if u16(s, ends + seg) >= code then
			local start = u16(s, starts + seg)
			if start > code then
				return 0
			end
			local delta, range = u16(s, deltas + seg), u16(s, ranges + seg)
			if range == 0 then
				return (code + delta) % 65536
			end
			local glyph = u16(s, ranges + seg + range + 2 * (code - start))
			return glyph == 0 and 0 or (glyph + delta) % 65536
		end
	end
	return 0
end

-- The glyph of `code` in a format 12 subtable at `at`, or 0.
local function format12Glyph(s, at, code)
	for i = 0, u32(s, at + 12) - 1 do
		local group = at + 16 + 12 * i
		local first, last = u32(s, group), u32(s, group + 4)
		if code >= first and code <= last then
			return u32(s, group + 8) + code - first
		end
	end
	return 0
end

-- A function from a character's code to its glyph: the Windows Unicode subtable (full or BMP).
local function glyphLookup(s, cmap)
	local best, bestFormat
	for i = 0, u16(s, cmap + 2) - 1 do
		local record = cmap + 4 + 8 * i
		local platform, encoding = u16(s, record), u16(s, record + 2)
		local at = cmap + u32(s, record + 4)
		local format = u16(s, at)
		if (platform == 3 or platform == 0) and (format == 12 or (format == 4 and bestFormat ~= 12)) then
			best, bestFormat = at, format
		end
	end
	if not best then
		return function()
			return 0
		end
	end
	local glyphOf = bestFormat == 12 and format12Glyph or format4Glyph
	return function(code)
		return glyphOf(s, best, code)
	end
end

-- All metrics in ems.
function Fonts.MetricsOf(s)
	local t = tablesOf(s)
	local upem = u16(s, t["head"] + 18)
	local hhea, hmtx = t["hhea"], t["hmtx"]
	local count = u16(s, hhea + 34)
	local glyphOf = glyphLookup(s, t["cmap"])
	local os2 = t["OS/2"]
	local capHeight = (os2 and u16(s, os2) >= 2) and i16(s, os2 + 88) / upem or DEFAULT_CAP_HEIGHT
	local cache = {}
	local function advance(code)
		local width = cache[code]
		if not width then
			local glyph = glyphOf(code)
			width = glyph == 0 and MISSING_ADVANCE or u16(s, hmtx + 4 * math.min(glyph, count - 1)) / upem
			cache[code] = width
		end
		return width
	end
	local ascender, descender = i16(s, hhea + 4) / upem, i16(s, hhea + 6) / upem
	return {
		advance = advance,
		ascender = ascender,
		descender = descender,
		lineHeight = ascender - descender + i16(s, hhea + 8) / upem,
		capHeight = capHeight > 0 and capHeight or DEFAULT_CAP_HEIGHT,
	}
end

-- Skips BAR's colour codes.
local function codesOf(text)
	local codes, i, n = {}, 1, #text
	while i <= n do
		local c = text:byte(i)
		if c == COLOUR_CODE then
			i = i + 4
		elseif c == COLOUR_CODE_EX then
			i = i + 9
		elseif c == COLOUR_RESET then
			i = i + 1
		else
			local length = c < 0x80 and 1 or c < 0xE0 and 2 or c < 0xF0 and 3 or 4
			local code = length == 1 and c or c % (2 ^ (7 - length))
			for k = 1, length - 1 do
				code = code * 64 + (text:byte(i + k) or 0) % 64
			end
			codes[#codes + 1] = code
			i = i + length
		end
	end
	return codes
end

local function splitLines(text)
	local lines = {}
	for line in (text .. "\n"):gmatch("(.-)\r?\n") do
		lines[#lines + 1] = line
	end
	return lines
end

local function lineWidth(metrics, line)
	local width = 0
	for _, code in ipairs(codesOf(line)) do
		width = width + metrics.advance(code)
	end
	return width
end

function Fonts.TextWidth(metrics, text)
	local widest = 0
	for _, line in ipairs(splitLines(text)) do
		widest = math.max(widest, lineWidth(metrics, line))
	end
	return widest
end

-- Like the engine's font: height, descender as negative or 0, lines, in ems.
function Fonts.TextHeight(metrics, text)
	local lines = splitLines(text)
	local descender = text:find(DESCENDING) and metrics.descender or 0
	return metrics.capHeight + (#lines - 1) * metrics.lineHeight, descender, #lines
end

-- The engine's vertical alignment for Print's options, in ems.
local function verticalShift(metrics, options, height, descender)
	if options:find("x") then
		return 0
	elseif options:find("d") then
		return -metrics.descender
	elseif options:find("v") then
		return -(0.5 * height + 0.5 * descender)
	elseif options:find("t") then
		return -height
	elseif options:find("a") then
		return -(metrics.descender + 1)
	elseif options:find("b") then
		return -descender
	end
	return 0
end

local function horizontalShift(options, width)
	if options:find("c") then
		return -0.5 * width
	elseif options:find("r") then
		return -width
	end
	return 0
end

function Fonts.Wrap(metrics, text, maxWidth, size)
	local out = {}
	local limit = maxWidth / size
	for _, line in ipairs(splitLines(text)) do
		local current, width = "", 0
		for word in line:gmatch("%S+") do
			local w = lineWidth(metrics, word)
			local space = current == "" and 0 or metrics.advance(32)
			if current ~= "" and width + space + w > limit then
				out[#out + 1] = current
				current, width = word, w
			else
				current = current == "" and word or current .. " " .. word
				width = width + space + w
			end
		end
		out[#out + 1] = current
	end
	return table.concat(out, "\n"), #out
end

local metricsByFile = {}
local nextFont = 1

local function metricsOf(file)
	local metrics = metricsByFile[file]
	if metrics == nil then
		local bytes = VFS.LoadFile(file)
		local ok, read = pcall(Fonts.MetricsOf, bytes or "")
		metrics = ok and read or false
		if not ok then
			Spring.Echo("[bar-web UI] no metrics for font " .. tostring(file) .. ": " .. tostring(read))
		end
		metricsByFile[file] = metrics
	end
	return metrics or nil
end

local FALLBACK_METRICS = {
	advance = function()
		return MISSING_ADVANCE
	end,
	ascender = 0.9,
	descender = -0.25,
	lineHeight = 1.25,
	capHeight = DEFAULT_CAP_HEIGHT,
}

local function colourOf(r, g, b, a)
	if type(r) == "table" then
		return { r[1] or 1, r[2] or 1, r[3] or 1, r[4] or 1 }
	end
	return { r or 1, g or 1, b or 1, a or 1 }
end

local Font = {}
Font.__index = function(font, key)
	if Font[key] then
		return Font[key]
	end
	local m = font.metrics
	local fields = {
		size = font.px,
		height = m.lineHeight,
		lineheight = m.lineHeight,
		descender = m.descender,
		outlinewidth = font.outlinePx,
		outlineweight = font.outlineWeight,
		family = font.file,
		style = "",
		path = font.file,
	}
	return fields[key]
end

function Font:Print(text, x, y, size, options)
	text = tostring(text or "")
	size = size or self.px
	options = options or ""
	local m = self.metrics
	local height, descender = Fonts.TextHeight(m, text)
	local flags = (options:find("[oO]") and 1 or 0) + (options:find("s") and 2 or 0)
	local baseline = y + size * verticalShift(m, options, height, descender)
	for i, line in ipairs(splitLines(text)) do
		local lx = x + size * horizontalShift(options, lineWidth(m, line))
		local ly = baseline - (i - 1) * size * m.lineHeight
		self:draw({ self.id, size, lx, ly, self.textColour, self.outlineColour, flags, line })
	end
end

-- Between Begin and End the engine batches text, so draws before End lie under it.
function Font:draw(text)
	if self.batch then
		self.batch[#self.batch + 1] = text
	else
		self.record.Text(unpack(text))
	end
end

function Font:SubmitBuffered()
	for _, text in ipairs(self.batch or {}) do
		self.record.Text(unpack(text))
	end
	if self.batch then
		self.batch = {}
	end
end

function Font:Begin()
	self.batch = self.batch or {}
end

function Font:End()
	self:SubmitBuffered()
	self.batch = nil
end

function Font:GetTextWidth(text)
	return Fonts.TextWidth(self.metrics, tostring(text or ""))
end

function Font:GetTextHeight(text)
	return Fonts.TextHeight(self.metrics, tostring(text or ""))
end

function Font:WrapText(text, maxWidth, _, size)
	return Fonts.Wrap(self.metrics, tostring(text or ""), maxWidth, size or self.px)
end

function Font:SetTextColor(r, g, b, a)
	self.textColour = colourOf(r, g, b, a)
end

function Font:SetOutlineColor(r, g, b, a)
	self.outlineColour = colourOf(r, g, b, a)
end

function Font:SetAutoOutlineColor() end
-- World text and the font's own texture are not in the 2D subset: refused, and counted.
function Font:PrintWorld()
	self.record.Refuse("font:PrintWorld")
end

function Font:BindTexture()
	self.record.Refuse("font:BindTexture")
end

function Fonts.Load(record, file, px, outlinePx, outlineWeight)
	local font = setmetatable({
		id = nextFont,
		file = file,
		px = px or 14,
		outlinePx = outlinePx or 0,
		outlineWeight = outlineWeight or 0,
		metrics = metricsOf(file) or FALLBACK_METRICS,
		textColour = { 1, 1, 1, 1 },
		outlineColour = { 0.05, 0.05, 0.05, 0.95 },
		record = record,
	}, Font)
	nextFont = nextFont + 1
	record.DefineFont(font.id, file, font.px, font.outlinePx, font.outlineWeight)
	return font
end

function Fonts.Install(gl, record)
	gl.LoadFont = function(file, px, outlinePx, outlineWeight)
		return Fonts.Load(record, file, px, outlinePx, outlineWeight)
	end
	gl.DeleteFont = function() end
	gl.AddFallbackFont = function()
		return true -- the page's fonts fall back by themselves
	end
end

Fonts.codesOf, Fonts.splitLines = codesOf, splitLines

return Fonts
