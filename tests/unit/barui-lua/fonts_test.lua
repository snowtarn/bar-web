local h = dofile("tests/unit/barui-lua/harness.lua")
local Fonts = h.load("fonts.lua")

-- ---- a font file of three glyphs: none (500), A (600), B (700) in 1000 units per em ----

local function be16(n)
	n = n % 65536
	return string.char(math.floor(n / 256), n % 256)
end

local function be32(n)
	return be16(math.floor(n / 65536)) .. be16(n % 65536)
end

local function zeros(n)
	return string.rep("\0", n)
end

local function cmapTable()
	local segments = be16(4) .. be16(4) .. be16(1) .. be16(0) -- segCountX2, searchRange, selector, shift
	local arrays = be16(66) .. be16(0xFFFF) .. be16(0) .. be16(65) .. be16(0xFFFF)
		.. be16(1 - 65) .. be16(1) .. be16(0) .. be16(0)
	local sub = be16(4) .. be16(14 + #arrays + 2) .. be16(0) .. segments .. arrays
	return be16(0) .. be16(1) .. be16(3) .. be16(1) .. be32(12) .. sub
end

local function fontFile()
	local tables = {
		{ "OS/2", be16(2) .. zeros(86) .. be16(700) .. zeros(8) },
		{ "cmap", cmapTable() },
		{ "head", zeros(18) .. be16(1000) .. zeros(34) },
		{ "hhea", zeros(4) .. be16(800) .. be16(-200) .. be16(0) .. zeros(24) .. be16(3) },
		{ "hmtx", be16(500) .. be16(0) .. be16(600) .. be16(0) .. be16(700) .. be16(0) },
	}
	local offset = 12 + 16 * #tables
	local directory, body = be32(0x00010000) .. be16(#tables) .. zeros(6), ""
	for _, t in ipairs(tables) do
		directory = directory .. t[1] .. be32(0) .. be32(offset + #body) .. be32(#t[2])
		body = body .. t[2]
	end
	return directory .. body
end

local metrics = Fonts.MetricsOf(fontFile())

h.test("a character's advance is its glyph's, in ems", function()
	h.near(metrics.advance(65), 0.6, "A")
	h.near(metrics.advance(66), 0.7, "B")
	h.near(metrics.advance(67), 0.5, "a character without a glyph")
end)

h.test("the vertical metrics are the font's", function()
	h.near(metrics.ascender, 0.8, "ascender")
	h.near(metrics.descender, -0.2, "descender")
	h.near(metrics.lineHeight, 1.0, "line height")
	h.near(metrics.capHeight, 0.7, "cap height")
end)

h.test("a text's width is its widest line's, without colour codes", function()
	h.near(Fonts.TextWidth(metrics, "AB"), 1.3, "AB")
	h.near(Fonts.TextWidth(metrics, "\255\1\2\3AB\nA"), 1.3, "coloured, two lines")
end)

h.test("a text's height counts its lines and its descender", function()
	local height, descender, lines = Fonts.TextHeight(metrics, "AB")
	h.near(height, 0.7, "height")
	h.near(descender, 0, "no descender")
	h.eq(lines, 1, "lines")
	height, descender, lines = Fonts.TextHeight(metrics, "Ag\nB")
	h.near(height, 1.7, "two lines")
	h.near(descender, -0.2, "descender")
	h.eq(lines, 2, "lines")
end)

h.test("UTF-8 characters are read as their codes", function()
	local codes = Fonts.codesOf("A\226\159\181")
	h.eq(codes[1], 65)
	h.eq(codes[2], 0x27F5)
end)

h.test("text wraps at the width given in pixels", function()
	local text, lines = Fonts.Wrap(metrics, "AB AB AB", 32, 10)
	h.eq(text, "AB AB\nAB")
	h.eq(lines, 2)
end)

-- ---- printing ----

local printed = {}
local record = {
	DefineFont = function() end,
	Text = function(font, size, x, y, colour, outline, flags, text)
		printed[#printed + 1] = { x = x, y = y, size = size, flags = flags, text = text, colour = colour }
	end,
}
VFS = { LoadFile = function() return fontFile() end }
Spring = { Echo = print }

local function printOf(text, options)
	printed = {}
	local font = Fonts.Load(record, "fonts/test.otf", 20, 4, 1.5)
	font:Print(text, 100, 50, 10, options)
	return printed
end

h.test("a font measures in ems and answers its size", function()
	local font = Fonts.Load(record, "fonts/test.otf", 20, 4, 1.5)
	h.near(font:GetTextWidth("AB"), 1.3, "width")
	h.eq(font.size, 20, "size")
	h.near(font.lineheight, 1.0, "line height")
end)

h.test("printing centred moves the line left by half its width", function()
	local line = printOf("AB", "c")[1]
	h.near(line.x, 100 - 6.5, "x")
	h.near(line.y, 50, "y on the baseline")
end)

h.test("printing right-aligned and from the top", function()
	local line = printOf("AB", "rt")[1]
	h.near(line.x, 100 - 13, "x")
	h.near(line.y, 50 - 7, "y")
end)

h.test("printing with an outline flags it; each line goes down by the line height", function()
	local lines = printOf("A\nB", "o")
	h.eq(#lines, 2, "lines")
	h.eq(lines[1].flags, 1, "outline")
	h.near(lines[2].y, 40, "second line")
end)

h.test("the text colour is the font's", function()
	local font = Fonts.Load(record, "fonts/test.otf", 20, 4, 1.5)
	font:SetTextColor(0.5, 0.25, 1, 1)
	printed = {}
	font:Print("A", 0, 0, 10)
	h.near(printed[1].colour[2], 0.25, "green")
end)

h.test("text printed between Begin and End is drawn at End", function()
	local font = Fonts.Load(record, "fonts/test.otf", 20, 4, 1.5)
	printed = {}
	font:Begin()
	font:Print("A", 0, 0, 10)
	h.eq(#printed, 0, "kept")
	font:End()
	h.eq(#printed, 1, "drawn")
	font:Print("B", 0, 0, 10)
	h.eq(#printed, 2, "drawn at once after End")
end)

h.done()
