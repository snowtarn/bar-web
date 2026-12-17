-- Appends a grey "not in browser" to the translations of settings rows that do nothing here.
-- The i18n table is only reachable by catching its VFS.Include. Ref: BAR modules/i18n/i18n.lua

local Notes = {}

local MARK = "\255\140\140\140  not in browser"
local I18N_FILE = "modules/i18n/i18n.lua"

local i18nOf = nil

function Notes.Capture(vfs)
	local include = vfs.Include
	vfs.Include = function(path, ...)
		local result = include(path, ...)
		if path == I18N_FILE and i18nOf == nil then
			i18nOf = result
		end
		return result
	end
end

-- nil when untranslated or already marked.
local function marked(i18n, key)
	local text = i18n(key)
	if type(text) == "string" and text ~= key and not text:find(MARK, 1, true) then
		return text .. MARK
	end
end

function Notes.Mark(i18n, keys)
	local locale = i18n.getLocale and i18n.getLocale() or "en"
	local changed = false
	for _, key in ipairs(keys) do
		local text = marked(i18n, key)
		if text then
			i18n.set(locale .. "." .. key, text)
			changed = true
		end
	end
	return changed
end

-- removeOptions of nothing makes the window rebuild its rows from the translations.
function Notes.Apply(keys, wg)
	local options = wg.options
	if i18nOf and Notes.Mark(i18nOf, keys) and options and options.removeOptions then
		options.removeOptions({})
	end
end

return Notes
