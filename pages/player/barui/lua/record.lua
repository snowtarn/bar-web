-- Records the 2D gl calls of BAR's admitted panels as a draw list instead of drawing them.
-- Format: docs/snapshot.md, "UI channel". Vertices go through the current matrix when recorded.
-- gl outside SUPPORTED is refused to panel code, found by Enter/Leave or else the call stack.
-- Other widgets keep the engine's gl.

local Record = {}

local floor = math.floor
local concat = table.concat

-- GL modes: points 0, lines 1, loop 2, strip 3, triangles 4, strip 5, fan 6, quads 7,
-- quad strip 8, polygon 9. Records keep the mode, draw-list.mjs triangulates.
local GL_POINTS, GL_LINE_STRIP, GL_TRIANGLES = 0, 3, 4
local GL_QUADS, GL_QUAD_STRIP, GL_POLYGON = 7, 8, 9
local GL_ONE, GL_ZERO, GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA = 1, 0, 770, 771

local ALPHA = { GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA }
local NAMED_BLENDS = {
	alpha = ALPHA,
	reset = ALPHA,
	add = { GL_ONE, GL_ONE },
	alpha_add = { GL_SRC_ALPHA, GL_ONE },
	disable = { GL_ONE, GL_ZERO },
}
local WHITE = { 1, 1, 1, 1 }
local INHERIT = -1 -- a list's texture is the caller's

local LIST_FORMAT = 4
local COLOUR_INHERIT, COLOUR_ONE, WITH_UV = 1, 2, 4 -- a primitive's flags
local GL_MODELVIEW, GL_TEXTURE = 5888, 5890
local RTT_PREFIX = "!bw"
local NO_PANEL = "-" -- counts unsupported calls outside any panel's code

-- The 2D subset an admitted panel may call. fonts.lua and input.lua implement the fonts and the view.
Record.SUPPORTED = {
	geometry = { "Color", "TexCoord", "Vertex", "BeginEnd", "Rect", "TexRect", "Shape" },
	state = { "Texture", "Blending", "BlendFunc", "BlendFuncSeparate", "LineWidth" },
	matrices = { "PushMatrix", "PopMatrix", "LoadIdentity", "Translate", "Scale", "Rotate", "MatrixMode", "Ortho" },
	clip = { "Scissor", "Clear" },
	lists = { "CreateList", "CallList", "DeleteList" },
	textures = { "CreateTexture", "DeleteTexture", "TextureInfo", "RenderToTexture" },
	fonts = { "LoadFont", "DeleteFont", "AddFallbackFont" },
	view = { "GetViewSizes" },
}

-- Passed to the engine: they draw nothing. BAR's settings window reads them.
Record.QUERIES = { "GetSun", "GetAtmosphere", "GetMapRendering", "GetWaterRendering" }

-- No-ops in 2D with these arguments. BAR's gui_keybind_info.lua turns depth testing off before each draw.
Record.NOTHING_IN_2D = {
	DepthTest = { [false] = true },
}

local function nothingIn2D(name, arg)
	local args = Record.NOTHING_IN_2D[name]
	return args ~= nil and args[arg] == true
end

local function supportedSet()
	local set = {}
	for _, names in pairs(Record.SUPPORTED) do
		for _, name in ipairs(names) do
			set[name] = true
		end
	end
	return set
end

-- Pixels to a tenth, texture coordinates and matrix scale and rotation to four places.
local function coord(x)
	return floor(x * 10 + 0.5) / 10
end

local function uv(x)
	return floor(x * 10000 + 0.5) / 10000
end

local scaleOf = uv

local function byte(c)
	return floor((c or 1) * 255 + 0.5)
end

-- Matrices are 2D affine {a, b, c, d, e, f}: x' = a x + c y + e, y' = b x + d y + f.

local function identity()
	return { 1, 0, 0, 1, 0, 0 }
end

-- m * n, n applied first.
local function multiply(m, n)
	return {
		m[1] * n[1] + m[3] * n[2],
		m[2] * n[1] + m[4] * n[2],
		m[1] * n[3] + m[3] * n[4],
		m[2] * n[3] + m[4] * n[4],
		m[1] * n[5] + m[3] * n[6] + m[5],
		m[2] * n[5] + m[4] * n[6] + m[6],
	}
end

local function apply(m, x, y)
	return m[1] * x + m[3] * y + m[5], m[2] * x + m[4] * y + m[6]
end

Record.identity, Record.multiply, Record.apply = identity, multiply, apply

-- Recording targets: the screen, a display list, or a texture drawn into.

-- key -> {text, at: the newest list read that carried it}. See Record.Seen.
local held = {}

local state = {
	lists = {}, -- id -> {text, calls}
	nextList = 1,
	textures = {}, -- our texture number -> {width, height, list}
	nextTexture = 1,
	textureIds = {}, -- name -> id in the list
	textureNames = {},
	fonts = {}, -- font id -> its F record
	unsupported = {}, -- panel -> gl call -> count
	matrixMode = GL_MODELVIEW,
	uvOffset = { 0, 0 }, -- the texture matrix, only ever a translation
	panel = nil,
	admitted = {}, -- lower-case file -> the name the list gives
}
local target
local glTable
local stack = {}

local function newTarget(kind, from)
	local inherits = kind == "list"
	return {
		kind = kind,
		out = {},
		n = 0,
		calls = {},
		matrices = {},
		matrix = identity(),
		colour = (not inherits and from) and from.colour or (not inherits and WHITE or nil),
		texture = (not inherits and from) and from.texture or (inherits and INHERIT or 0),
		blend = (not inherits and from) and from.blend or (not inherits and ALPHA or nil),
		texCoord = { 0, 0 },
		pops = 0, -- lists: frames of the caller's matrix stack it pops
		scissor = false, -- textures: {x, y, w, h} in its pixels. lists: whether on
		boxes = {}, -- textures: each record's extent {x0, y0, x1, y1}, false when unknown
	}
end

local function push(kind)
	stack[#stack + 1] = target
	target = newTarget(kind, target)
	return target
end

-- As in GL, a display list's state changes persist after it is called, matrix stack included.
local function effectOf(list)
	return {
		colour = list.colour,
		texture = list.texture ~= INHERIT and list.texture or nil,
		blend = list.blend,
		pops = list.pops,
		pushed = list.matrices,
		matrix = list.matrix,
	}
end

-- The union of a list's extents in its own coordinates, or false when one is unknown.
local function extentOfAll(boxes)
	local x0, y0, x1, y1 = math.huge, math.huge, -math.huge, -math.huge
	for i = 1, #boxes do
		local box = boxes[i]
		if not box then
			return false
		end
		x0, y0, x1, y1 = math.min(x0, box[1]), math.min(y0, box[2]), math.max(x1, box[3]), math.max(y1, box[4])
	end
	return #boxes > 0 and { x0, y0, x1, y1 }
end

local function pop()
	local done = target
	target = stack[#stack]
	stack[#stack] = nil
	local lines, boxes = {}, {}
	for i = 1, done.n do
		lines[i], boxes[i] = done.out[i], done.boxes[i]
	end
	return {
		text = concat(lines, "\n"),
		calls = done.calls,
		lines = lines,
		boxes = boxes,
		-- what a list draws after popping its caller's matrix lies elsewhere
		extent = done.kind == "list" and done.pops == 0 and extentOfAll(boxes),
		effect = done.kind == "list" and effectOf(done) or nil,
	}
end

-- `box` lets a texture's records be cleared by area.
local function emit(line, box)
	target.n = target.n + 1
	target.out[target.n] = line
	target.boxes[target.n] = box or false
end

local function extentOf(vertices)
	local x0, y0, x1, y1 = math.huge, math.huge, -math.huge, -math.huge
	for i = 1, #vertices do
		local x, y = vertices[i][1], vertices[i][2]
		x0, y0, x1, y1 = math.min(x0, x), math.min(y0, y), math.max(x1, x), math.max(y1, y)
	end
	return { x0, y0, x1, y1 }
end

local function unsupported(what, panel)
	panel = panel or state.panel or NO_PANEL
	local calls = state.unsupported[panel] or {}
	state.unsupported[panel] = calls
	calls[what] = (calls[what] or 0) + 1
end

local function rttNumber(name)
	if type(name) ~= "string" or name:sub(1, #RTT_PREFIX) ~= RTT_PREFIX then
		return nil
	end
	return tonumber(name:sub(#RTT_PREFIX + 1))
end

-- BAR names a unit's build picture "#<unitDefID>".
local function gameTextureName(name)
	local unitDefID = name:match("^#(%d+)$")
	local def = unitDefID and UnitDefs and UnitDefs[tonumber(unitDefID)]
	if def and def.buildpicname then
		return "unitpics/" .. def.buildpicname
	end
	return name
end

local function textureId(name)
	if name == false or name == nil or name == 0 then
		return 0
	end
	if name == INHERIT then
		return INHERIT
	end
	local id = state.textureIds[name]
	if not id then
		id = #state.textureNames + 1
		state.textureIds[name] = id
		state.textureNames[id] = gameTextureName(name)
	end
	return id
end

local function blendFields()
	local blend = target.blend
	if not blend then
		return 0, 0
	end
	return blend[1], blend[2]
end

local function vertex(x, y)
	local tx, ty = apply(target.matrix, x, y)
	local s, t = target.texCoord[1], target.texCoord[2]
	if target.kind ~= "list" then -- lists get the texture matrix when called
		s, t = s + state.uvOffset[1], t + state.uvOffset[2]
	end
	return { tx, ty, s, t, target.colour }
end

local function fewestVertices(mode)
	if mode == GL_QUADS or mode == GL_QUAD_STRIP then
		return 4
	end
	return mode >= GL_TRIANGLES and 3 or 2
end

local function inheritsColour(vertices)
	for i = 1, #vertices do
		if vertices[i][5] then
			return false
		end
	end
	return true
end

local function sameColour(a, b)
	if a == b then
		return true
	end
	a, b = a or WHITE, b or WHITE
	for i = 1, 4 do
		if byte(a[i]) ~= byte(b[i]) then
			return false
		end
	end
	return true
end

-- COLOUR_INHERIT: the list caller's. COLOUR_ONE: written once. 0: one per vertex.
local function colourFlag(vertices)
	if target.kind == "list" and inheritsColour(vertices) then
		return COLOUR_INHERIT
	end
	for i = 2, #vertices do
		if not sameColour(vertices[1][5], vertices[i][5]) then
			return 0
		end
	end
	return COLOUR_ONE
end

local function putColour(parts, colour)
	colour = colour or WHITE
	parts[#parts + 1] = byte(colour[1])
	parts[#parts + 1] = byte(colour[2])
	parts[#parts + 1] = byte(colour[3])
	parts[#parts + 1] = byte(colour[4])
end

-- <kind> <fields...> <flags> <mode> <count> [colour], then vertices x y [s t] [colour].
local function primitiveRecord(fields, mode, vertices, withUv)
	local colours = colourFlag(vertices)
	local parts = fields
	parts[#parts + 1] = colours + (withUv and WITH_UV or 0)
	parts[#parts + 1] = mode
	parts[#parts + 1] = #vertices
	if colours == COLOUR_ONE then
		putColour(parts, vertices[1][5])
	end
	for i = 1, #vertices do
		local v = vertices[i]
		parts[#parts + 1] = coord(v[1])
		parts[#parts + 1] = coord(v[2])
		if withUv then
			parts[#parts + 1] = uv(v[3])
			parts[#parts + 1] = uv(v[4])
		end
		if colours == 0 then
			putColour(parts, v[5])
		end
	end
	return concat(parts, " ")
end

local function emitPrimitive(mode, vertices)
	if mode == GL_POINTS or mode > GL_POLYGON then
		unsupported("BeginEnd(" .. tostring(mode) .. ")")
		return
	end
	if #vertices < fewestVertices(mode) then
		return
	end
	local src, dst = blendFields()
	if mode <= GL_LINE_STRIP then
		emit(primitiveRecord({ "L", src, dst, state.lineWidth or 1 }, mode, vertices, false), extentOf(vertices))
	else
		local texture = textureId(target.texture)
		emit(primitiveRecord({ "G", texture, src, dst }, mode, vertices, texture ~= 0), extentOf(vertices))
	end
end

-- The extent of a box drawn through a matrix.
local function through(m, box)
	local corners = {}
	for _, x in ipairs({ box[1], box[3] }) do
		for _, y in ipairs({ box[2], box[4] }) do
			corners[#corners + 1] = { apply(m, x, y) }
		end
	end
	return extentOf(corners)
end

-- `extra` applies before the current matrix. `extent` is the list's own, if known.
local function emitCall(key, extra, extent)
	local m = extra and multiply(target.matrix, extra) or target.matrix
	local src, dst = blendFields()
	local parts = { "K", key, scaleOf(m[1]), scaleOf(m[2]), scaleOf(m[3]), scaleOf(m[4]) }
	parts[#parts + 1] = coord(m[5])
	parts[#parts + 1] = coord(m[6])
	parts[#parts + 1] = textureId(target.texture)
	parts[#parts + 1] = src
	parts[#parts + 1] = dst
	putColour(parts, target.colour)
	if target.kind == "list" and not target.colour then
		parts[#parts - 3], parts[#parts - 2], parts[#parts - 1], parts[#parts] = -1, -1, -1, -1
	end
	local offset = state.uvOffset
	if target.kind ~= "list" and (offset[1] ~= 0 or offset[2] ~= 0) then
		parts[#parts + 1] = uv(offset[1])
		parts[#parts + 1] = uv(offset[2])
	end
	target.calls[key] = true
	emit(concat(parts, " "), extent and through(m, extent))
end

function Record.DefineFont(id, file, px, outlinePx, outlineWeight)
	state.fonts[id] = concat({ "F", id, file, px, outlinePx, outlineWeight }, " ")
end

-- x, y is the baseline's left end. Flags: 1 outline, 2 shadow.
function Record.Text(font, size, x, y, colour, outline, flags, text)
	if not target then
		return
	end
	local m = target.matrix
	local tx, ty = apply(m, x, y)
	local scale = math.sqrt(math.abs(m[1] * m[4] - m[2] * m[3]))
	local parts = { "P", font, coord(size * scale), coord(tx), coord(ty) }
	putColour(parts, colour)
	putColour(parts, outline)
	parts[#parts + 1] = flags
	parts[#parts + 1] = #text
	emit(concat(parts, " ") .. "\n" .. text, { tx, ty, tx, ty }) -- extent is the start point
end

local gl_ = {}
local building -- inside BeginEnd: {mode, vertices}

local function colourOf(r, g, b, a)
	if type(r) == "table" then
		return { r[1] or 1, r[2] or 1, r[3] or 1, r[4] or 1 }
	end
	return { r or 1, g or 1, b or 1, a or 1 }
end

function gl_.Color(r, g, b, a)
	target.colour = colourOf(r, g, b, a)
end

function gl_.TexCoord(s, t)
	if type(s) == "table" then
		s, t = s[1], s[2]
	end
	target.texCoord = { s or 0, t or 0 }
end

function gl_.Vertex(x, y)
	if type(x) == "table" then
		x, y = x[1], x[2]
	end
	if building then
		building.vertices[#building.vertices + 1] = vertex(x, y)
	end
end

function gl_.BeginEnd(mode, fn, ...)
	local outer = building
	building = { mode = mode, vertices = {} }
	local ok, err = pcall(fn, ...)
	local done = building
	building = outer
	if not ok then
		error(err, 0)
	end
	emitPrimitive(done.mode, done.vertices)
end

local function quad(x1, y1, x2, y2, s1, t1, s2, t2)
	local saved = target.texCoord
	local vertices = {}
	local corners = { { x1, y1, s1, t1 }, { x2, y1, s2, t1 }, { x2, y2, s2, t2 }, { x1, y2, s1, t2 } }
	for i = 1, 4 do
		local c = corners[i]
		target.texCoord = { c[3], c[4] }
		vertices[i] = vertex(c[1], c[2])
	end
	target.texCoord = saved
	emitPrimitive(GL_QUADS, vertices)
end

function gl_.Rect(x1, y1, x2, y2)
	local texture = target.texture
	target.texture = 0
	quad(x1, y1, x2, y2, 0, 0, 0, 0)
	target.texture = texture
end

-- (engine: LuaOpenGL::TexRect)
local function texRectCoords(s1, t1, s2, t2, count)
	if count > 6 then
		return s1, t1, s2, t2
	end
	local flipS, flipT = s1, t1
	local a, b, c, d = 0, 1, 1, 0
	if flipS then
		a, c = 1, 0
	end
	if flipT then
		b, d = 0, 1
	end
	return a, b, c, d
end

-- The texture's list is in its pixels, which map to s = x / width.
local function rttCall(number, x1, y1, x2, y2, s1, t1, s2, t2)
	local texture = state.textures[number]
	if not (texture and texture.list) or s1 == s2 or t1 == t2 then
		return
	end
	local sx, sy = (x2 - x1) / (s2 - s1), (y2 - y1) / (t2 - t1)
	local toRect = { sx / texture.width, 0, 0, sy / texture.height, x1 - s1 * sx, y1 - t1 * sy }
	local saved = target.texture
	target.texture = 0
	emitCall("t" .. number, toRect)
	target.texture = saved
end

function gl_.TexRect(x1, y1, x2, y2, ...)
	local count = 4 + select("#", ...)
	local s1, t1, s2, t2 = texRectCoords(select(1, ...), select(2, ...), select(3, ...), select(4, ...), count)
	local number = rttNumber(target.texture)
	if number then
		rttCall(number, x1, y1, x2, y2, s1, t1, s2, t2)
	else
		quad(x1, y1, x2, y2, s1, t1, s2, t2)
	end
end

function gl_.Shape(mode, vertices)
	local saved = { target.colour, target.texCoord }
	local recorded = {}
	for i = 1, #vertices do
		local v = vertices[i]
		if v.c then
			target.colour = colourOf(v.c)
		end
		target.texCoord = v.t and { v.t[1], v.t[2] } or { 0, 0 }
		recorded[i] = vertex(v.v[1], v.v[2])
	end
	target.colour, target.texCoord = saved[1], saved[2]
	emitPrimitive(mode, recorded)
end

function gl_.Texture(a, b)
	local name = a
	if type(a) == "number" then
		if a ~= 0 then
			return true -- texture units other than the first are not recorded
		end
		name = b
	end
	if name == nil or name == false then
		target.texture = 0
	else
		target.texture = name
	end
	return true
end

function gl_.Blending(a, b)
	if type(a) == "number" then
		target.blend = { a, b }
	elseif type(a) == "string" then
		target.blend = NAMED_BLENDS[a] or ALPHA
	elseif a == false then
		target.blend = NAMED_BLENDS.disable
	end
end

function gl_.BlendFunc(src, dst)
	target.blend = { src, dst }
end

function gl_.BlendFuncSeparate(src, dst)
	if target.kind ~= "texture" then
		target.blend = { src, dst }
	end
end

function gl_.LineWidth(width)
	state.lineWidth = width
end

-- Only a translating texture matrix is supported, for scrolling glows. It is kept as an offset.
local function textureMatrix(what)
	if state.matrixMode == GL_MODELVIEW then
		return false
	end
	if state.matrixMode ~= GL_TEXTURE or target.kind == "list" then
		local where = state.matrixMode == GL_TEXTURE and "texture matrix in a list" or "projection"
		unsupported(what .. "(" .. where .. ")")
	elseif what ~= "Translate" and what ~= "LoadIdentity" then
		unsupported(what .. "(texture matrix)")
	end
	return true
end

function gl_.MatrixMode(mode)
	state.matrixMode = mode
end

function gl_.PushMatrix()
	if textureMatrix("PushMatrix") then
		return
	end
	target.matrices[#target.matrices + 1] = target.matrix
end

-- A list that pops past its own frames pops the caller's when called. Its matrix is then relative to it.
local function popMatrix()
	local n = #target.matrices
	if n > 0 then
		target.matrix = target.matrices[n]
		target.matrices[n] = nil
	elseif target.kind == "list" then
		target.pops = target.pops + 1
		target.matrix = identity()
	end
end

function gl_.PopMatrix()
	if textureMatrix("PopMatrix") then
		return
	end
	popMatrix()
end

function gl_.LoadIdentity()
	if textureMatrix("LoadIdentity") then
		state.uvOffset = { 0, 0 }
		return
	end
	target.matrix = target.base and { unpack(target.base) } or identity()
end

function gl_.Translate(x, y)
	if textureMatrix("Translate") then
		state.uvOffset = { state.uvOffset[1] + (x or 0), state.uvOffset[2] + (y or 0) }
		return
	end
	target.matrix = multiply(target.matrix, { 1, 0, 0, 1, x or 0, y or 0 })
end

function gl_.Scale(x, y)
	if textureMatrix("Scale") then
		return
	end
	target.matrix = multiply(target.matrix, { x or 1, 0, 0, y or 1, 0, 0 })
end

function gl_.Rotate(degrees, x, y, z)
	if textureMatrix("Rotate") then
		return
	end
	if (x or 0) ~= 0 or (y or 0) ~= 0 then
		unsupported("Rotate(3D)")
		return
	end
	local r = math.rad(degrees) * ((z or 1) < 0 and -1 or 1)
	local c, s = math.cos(r), math.sin(r)
	target.matrix = multiply(target.matrix, { c, s, -s, c, 0, 0 })
end

-- In a texture, Ortho maps BAR's backdrop rectangle onto the texture's clip space.
-- On the screen only the screen's own projection is allowed, as a no-op.
local function orthoMatrix(left, right, bottom, top)
	local w, h = right - left, top - bottom
	return { 2 / w, 0, 0, 2 / h, -(right + left) / w, -(top + bottom) / h }
end

local function isScreenProjection(left, right, bottom, top)
	local width, height = glTable.GetViewSizes()
	return left == 0 and bottom == 0 and right == width and top == height
end

function gl_.Ortho(left, right, bottom, top)
	if state.matrixMode ~= GL_MODELVIEW then
		unsupported("Ortho(" .. (state.matrixMode == GL_TEXTURE and "texture matrix" or "projection") .. ")")
	elseif type(left) ~= "number" or left == right or bottom == top then
		unsupported("Ortho(empty)")
	elseif target.kind == "texture" then
		target.matrix = multiply(target.matrix, orthoMatrix(left, right, bottom, top))
	elseif not isScreenProjection(left, right, bottom, top) then
		unsupported("Ortho(not the screen's)")
	end
end

function gl_.Scissor(x, y, w, h)
	if target.kind == "texture" then
		target.scissor = type(x) == "number" and { x, y, w, h } or false
		return
	end
	if target.kind ~= "screen" then
		target.scissor = x ~= false and x ~= nil
		return
	end
	if type(x) == "number" then
		emit(concat({ "S", coord(x), coord(y), coord(w), coord(h) }, " "))
	elseif x == false then
		emit("S")
	end
end

local function inside(box, x0, y0, x1, y1)
	local e = 1e-6
	return box and box[1] >= x0 - e and box[3] <= x1 + e and box[2] >= y0 - e and box[4] <= y1 + e
end

-- Drops records wholly inside the rectangle. One of unknown extent stays.
local function clearArea(rect)
	local x0, y0, x1, y1 = rect[1], rect[2], rect[1] + rect[3], rect[2] + rect[4]
	local out, boxes, n = {}, {}, 0
	for i = 1, target.n do
		if not inside(target.boxes[i], x0, y0, x1, y1) then
			n = n + 1
			out[n], boxes[n] = target.out[i], target.boxes[i]
		end
	end
	target.out, target.boxes, target.n = out, boxes, n
end

function gl_.Clear()
	if target.kind ~= "texture" then
		return
	end
	if target.scissor then
		clearArea(target.scissor)
		return
	end
	target.out, target.boxes, target.n, target.calls = {}, {}, 0, {}
end

function gl_.CreateList(fn, ...)
	local id = state.nextList
	state.nextList = id + 1
	push("list")
	local ok, err = pcall(fn, ...)
	state.lists[id] = pop()
	if not ok then
		error(err, 0)
	end
	return id
end

local function applyEffect(effect)
	for _ = 1, effect.pops do
		popMatrix()
	end
	for i = 1, #effect.pushed do
		target.matrices[#target.matrices + 1] = multiply(target.matrix, effect.pushed[i])
	end
	target.matrix = multiply(target.matrix, effect.matrix)
	target.colour = effect.colour or target.colour
	target.texture = effect.texture or target.texture
	target.blend = effect.blend or target.blend
end

function gl_.CallList(id)
	local list = state.lists[id]
	if list then
		emitCall("d" .. id, nil, list.extent)
		applyEffect(list.effect)
	end
end

function gl_.DeleteList(id)
	if id then
		state.lists[id] = nil
		held["d" .. id] = nil
	end
	return nil
end

local original = {}

function gl_.CreateTexture(width, height, options)
	local number = state.nextTexture
	state.nextTexture = number + 1
	state.textures[number] = { width = width, height = height, options = options }
	return RTT_PREFIX .. number
end

function gl_.DeleteTexture(name)
	local number = rttNumber(name)
	if number then
		state.textures[number] = nil
		held["t" .. number] = nil
		return true
	end
	return original.DeleteTexture and original.DeleteTexture(name)
end

function gl_.TextureInfo(name)
	local number = rttNumber(name)
	local texture = number and state.textures[number]
	if texture then
		return { xsize = texture.width, ysize = texture.height }
	end
	return original.TextureInfo and original.TextureInfo(name)
end

function gl_.RenderToTexture(name, fn, ...)
	local number = rttNumber(name)
	local texture = number and state.textures[number]
	if not texture then
		return
	end
	local into = push("texture")
	-- Maps clip space -1 .. 1 to pixels, so numbers round to tenths of a pixel.
	into.width, into.height = texture.width, texture.height
	into.base = { texture.width / 2, 0, 0, texture.height / 2, texture.width / 2, texture.height / 2 }
	into.matrix = { unpack(into.base) }
	local kept = texture.list -- kept until cleared
	if kept then
		into.n = #kept.lines
		for i = 1, into.n do
			into.out[i], into.boxes[i] = kept.lines[i], kept.boxes[i]
		end
		for key in pairs(kept.calls) do
			into.calls[key] = true
		end
	end
	local ok, err = pcall(fn, ...)
	texture.list = pop()
	if not ok then
		error(err, 0)
	end
end

function Record.Install(gl)
	glTable = gl
	original.DeleteTexture, original.TextureInfo = gl.DeleteTexture, gl.TextureInfo
	for name, fn in pairs(gl_) do
		gl[name] = fn
	end
	target = newTarget("screen")
end

local function panelOnStack(level)
	while true do
		local info = debug.getinfo(level, "S")
		if not info then
			return nil
		end
		local file = info.source:match("([^/\\]+%.[Ll][Uu][Aa])$")
		local panel = file and state.admitted[file:lower()]
		if panel then
			return panel
		end
		level = level + 1
	end
end

Record.PanelOnStack = panelOnStack

local function refusedInPanels(name, fn)
	return function(...)
		local panel = state.panel or panelOnStack(3)
		if panel then
			if not nothingIn2D(name, (...)) then
				unsupported(name, panel)
			end
			return
		end
		return fn(...)
	end
end

-- Runs after the subset is installed and before BAR loads any panel. Returns the subset names `gl` lacks.
function Record.Guard(gl, admitted)
	for file in pairs(admitted or {}) do
		state.admitted[file:lower()] = file
	end
	local supported = supportedSet()
	for _, name in ipairs(Record.QUERIES) do
		supported[name] = true
	end
	for name, fn in pairs(gl) do
		if type(fn) == "function" and not supported[name] then
			gl[name] = refusedInPanels(name, fn)
		end
	end
	local missing = {}
	for name in pairs(supportedSet()) do
		if type(gl[name]) ~= "function" then
			missing[#missing + 1] = name
		end
	end
	table.sort(missing)
	return missing
end

function Record.Enter(panel)
	local outer = state.panel
	state.panel = panel
	return outer
end

function Record.Leave(outer)
	state.panel = outer
end

-- For non-gl calls, such as a font's.
function Record.Refuse(what)
	unsupported(what, state.panel or panelOnStack(3))
end

function Record.Unsupported()
	return state.unsupported
end

local panels -- this frame's, in draw order: {name, from, to, calls}

function Record.BeginFrame()
	stack = {}
	target = newTarget("screen")
	panels = {}
	state.matrixMode, state.uvOffset = GL_MODELVIEW, { 0, 0 }
end

function Record.BeginPanel(name)
	target.calls = {}
	panels[#panels + 1] = { name = name, from = target.n + 1, calls = target.calls }
	emit("W " .. name)
end

function Record.EndPanel()
	panels[#panels].to = target.n
end

local function listOf(key)
	local kind, id = key:sub(1, 1), tonumber(key:sub(2))
	if kind == "d" then
		return state.lists[id]
	end
	local texture = state.textures[id]
	return texture and texture.list
end

-- Definitions go in full (D .. E) until the page has read a list carrying them unchanged,
-- then as "= key". The page reads only the newest list, so it may skip some.

local REFERENCE_WITHIN = 300 -- draw-list.mjs keeps a definition for 600

local number = 0
local carried = {} -- list number -> {key -> text}, for lists not yet read
local frameKeys = {}

function Record.Seen(n)
	local keys = carried[n]
	if not keys then
		return
	end
	for key, text in pairs(keys) do
		held[key] = { text = text, at = n }
	end
	for k in pairs(carried) do
		if k <= n then
			carried[k] = nil
		end
	end
end

local function pageHolds(key, text)
	local has = held[key]
	return has and has.text == text and number + 1 - has.at <= REFERENCE_WITHIN
end

local function putDefinition(out, key, list)
	frameKeys[key] = list.text
	if pageHolds(key, list.text) then
		out[#out + 1] = "= " .. key
		return
	end
	out[#out + 1] = "D " .. key
	if list.text ~= "" then
		out[#out + 1] = list.text
	end
	out[#out + 1] = "E"
end

-- Callees first, each once.
local function definitions(calls, out, reached)
	local bytes = 0
	for key in pairs(calls) do
		if not reached[key] then
			reached[key] = true
			local list = listOf(key)
			if list then
				bytes = bytes + definitions(list.calls, out, reached) + #key + #list.text + 6
				putDefinition(out, key, list)
			end
		end
	end
	return bytes
end

local function header()
	local out = { "U" }
	for id = 1, #state.textureNames do
		out[#out + 1] = "X " .. id .. " " .. state.textureNames[id]
	end
	for _, line in pairs(state.fonts) do
		out[#out + 1] = line
	end
	return out
end

local function bytesOf(lines, from, to)
	local bytes = 0
	for i = from, to do
		bytes = bytes + #lines[i] + 1
	end
	return bytes
end

-- Bytes count definitions in full even when sent as references: the budget is of what a panel draws.
local function panelDefinitions(screen, out)
	local reached, bytes = {}, {}
	for _, panel in ipairs(panels) do
		local own = bytesOf(screen, panel.from, panel.to or #screen)
		bytes[panel.name] = (bytes[panel.name] or 0) + own + definitions(panel.calls, out, reached)
	end
	return bytes
end

local last = { lines = {}, list = nil }

-- Skips the first line. Lua interns strings, so comparing is cheap.
local function sameLines(a, b)
	if #a ~= #b then
		return false
	end
	for i = 2, #a do
		if a[i] ~= b[i] then
			return false
		end
	end
	return true
end

-- An unchanged frame reuses the last list string, sparing LuaUI's collector a list-sized garbage each draw.
function Record.EndFrame(width, height)
	local screen = target.out
	local n = target.n
	for i = n + 1, #screen do
		screen[i] = nil
	end
	target = newTarget("screen")
	local out = header()
	frameKeys = {}
	local bytes = panelDefinitions(screen, out)
	for i = 1, n do
		out[#out + 1] = screen[i]
	end
	out[#out + 1] = "" -- the list ends with a newline
	if not (last.list and sameLines(out, last.lines) and last.width == width and last.height == height) then
		number = number + 1
		carried[number] = frameKeys
		carried[number - REFERENCE_WITHIN] = nil -- too old to refer to once read
		out[1] = concat({ "U", LIST_FORMAT, width, height, number }, " ")
		last.lines, last.list, last.width, last.height = out, concat(out, "\n"), width, height
	end
	return last.list, bytes
end

return Record
