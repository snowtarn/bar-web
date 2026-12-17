// The engine side of spring/SpringSounds.h, next to the definitions' tables in
// rts/Lua/LuaUnitDefs.cpp and LuaWeaponDefs.cpp.

#include "SpringSounds.h"

#include "Lua/LuaParser.h"
#include "Lua/LuaSyncedRead.h"
#include "Sim/Misc/GuiSoundSet.h"
#include "Sim/Objects/WorldObject.h"
#include "Sim/Units/Unit.h"
#include "Sim/Units/UnitDef.h"
#include "Sim/Units/UnitDefHandler.h"
#include "Sim/Weapons/WeaponDef.h"
#include "Sim/Weapons/WeaponDefHandler.h"
#include "System/FileSystem/FileHandler.h"
#include "System/FileSystem/VFSModes.h"
#include "System/Log/ILog.h"
#include "System/Sound/ISoundChannels.h"
#include "System/Sound/Null/NullAudioChannel.h"

#include <new>

namespace Spring {

namespace {

// The gadget's table by unit definition id: its config run as the gadget runs
// it (with UnitDefs' names; table.mergeInPlace as BAR's common functions have it),
// a definition's deactivate sound defaulting to its activate sound.
constexpr const char* UNIT_SOUNDS_CHUNK = R"lua(
table.mergeInPlace = table.mergeInPlace or function(t, o) for k, v in pairs(o) do t[k] = v end return t end
VFS.Include("luarules/configs/gui_soundeffects.lua")
local byId = {}
for id, def in pairs(UnitDefs) do
	local e = GUIUnitSoundEffects[def.name]
	if e then
		byId[id] = {
			select = e.BaseSoundSelectType,
			weapon = e.BaseSoundWeaponType,
			activate = e.BaseSoundActivate,
			deactivate = e.BaseSoundDeactivate or e.BaseSoundActivate,
		}
	end
end
return byId
)lua";

SoundSet SetOf(const GuiSoundSet& set)
{
	SoundSet sounds;
	for (std::size_t i = 0; i < set.NumSounds(); ++i) {
		const GuiSoundSetData& data = set.GetSoundData(static_cast<int>(i));
		sounds.push_back({data.name, data.volume});
	}
	return sounds;
}

// A sound or a list of sounds of the gadget's table.
std::vector<std::string> NamesOf(const LuaTable& entry, const std::string& key)
{
	std::vector<std::string> names;
	if (entry.GetType(key) == LuaTable::STRING)
		names.push_back(entry.GetString(key, ""));
	else if (entry.GetType(key) == LuaTable::TABLE) {
		const LuaTable list = entry.SubTable(key);
		for (int i = 1; list.KeyExists(i); ++i)
			names.push_back(list.GetString(i, ""));
	}
	return names;
}

// A channel that plays nothing (as the null channel it replaces) but tells the
// listener every sound set the simulation plays on it.
class CaptureChannel final : public NullAudioChannel {
public:
	CaptureChannel(SoundListener& listener, SoundChannel channel)
		: listener(listener)
		, channel(channel)
	{
	}

	void PlayRandomSample(const GuiSoundSet& set, const CWorldObject* object) override
	{
		if (object != nullptr)
			listener.Played(channel, SetOf(set), {object->pos.x, object->pos.y, object->pos.z}, SourceOf(object));
	}

	void PlayRandomSample(const GuiSoundSet& set, const float3& position, const float3&) override
	{
		listener.Played(channel, SetOf(set), {position.x, position.y, position.z}, std::nullopt);
	}

private:
	static std::optional<SoundSource> SourceOf(const CWorldObject* object)
	{
		const CUnit* unit = dynamic_cast<const CUnit*>(object);
		if (unit == nullptr)
			return std::nullopt;
		return SoundSource{unit->id, unit->team};
	}

	SoundListener& listener;
	SoundChannel channel;
};

// Where the capturing channels live: as the engine's own channels, in static
// memory, so that ISound::Shutdown's SafeDestruct may end them.
alignas(CaptureChannel) std::byte battleMemory[sizeof(CaptureChannel)];
alignas(CaptureChannel) std::byte generalMemory[sizeof(CaptureChannel)];

bool Capture(IAudioChannel*& slot, std::byte* memory, SoundListener& listener, SoundChannel channel)
{
	if (dynamic_cast<NullAudioChannel*>(slot) == nullptr)
		return false;
	slot = new (memory) CaptureChannel(listener, channel);
	return true;
}

} // namespace

std::vector<SoundSet> GetUnitDefSounds(int unitDefID)
{
	const UnitDef::SoundStruct& s = unitDefHandler->GetUnitDefByID(unitDefID)->sounds;
	return {SetOf(s.select), SetOf(s.ok), SetOf(s.arrived), SetOf(s.build), SetOf(s.repair), SetOf(s.working),
		SetOf(s.underattack), SetOf(s.cant), SetOf(s.activate), SetOf(s.deactivate)};
}

WeaponDefSounds GetWeaponDefSounds(int weaponDefID)
{
	const WeaponDef& def = weaponDefHandler->GetWeaponDefsVec()[weaponDefID];
	return {SetOf(def.fireSound), SetOf(def.hitSound)};
}

// As CGame::LoadDefs parses it for the sound system.
SoundItemDefs ReadSoundItemDefs()
{
	LuaParser parser("gamedata/sounds.lua", SPRING_VFS_MOD_BASE, SPRING_VFS_MOD_BASE); // unsynced (the default)
	parser.GetTable("Spring");
	parser.AddFunc("GetModOptions", LuaSyncedRead::GetModOptions);
	parser.AddFunc("GetMapOptions", LuaSyncedRead::GetMapOptions);
	parser.EndTable();
	SoundItemDefs defs;
	if (!parser.Execute() || !parser.IsValid()) {
		LOG_L(L_WARNING, "[RenderInterface] gamedata/sounds.lua: %s", parser.GetErrorLog().c_str());
		return defs;
	}
	const LuaTable items = parser.GetRoot().SubTable("SoundItems");
	std::vector<std::string> names;
	items.GetKeys(names);
	for (const std::string& name: names) {
		spring::unordered_map<std::string, std::string> values;
		items.SubTable(name).GetMap(values);
		SoundItemValues& item = name == "default" ? defs.defaults : defs.items[name];
		item.insert(values.begin(), values.end());
	}
	defs.defaults.erase("file");
	return defs;
}

bool FileExists(const std::string& path)
{
	return CFileHandler::FileExists(path, SPRING_VFS_RAW_FIRST);
}

std::map<int, UnitSoundEffects> ReadUnitSoundEffects()
{
	const auto& defs = unitDefHandler->GetUnitDefsVec();
	// unsynced (the default): its math.random is the parser's dummy, never the synced RNG
	LuaParser parser(std::string(UNIT_SOUNDS_CHUNK), SPRING_VFS_MOD_BASE);
	parser.GetTable("UnitDefs");
	for (const UnitDef& def: defs) {
		if (def.id <= 0)
			continue;
		parser.GetTable(def.id);
		parser.AddString("name", def.name);
		parser.EndTable();
	}
	parser.EndTable();
	std::map<int, UnitSoundEffects> effects;
	if (!parser.Execute() || !parser.IsValid()) {
		LOG_L(L_WARNING, "[RenderInterface] unit sound effects (gui_soundeffects.lua): %s", parser.GetErrorLog().c_str());
		return effects;
	}
	const LuaTable root = parser.GetRoot();
	for (std::size_t id = 1; id < defs.size(); ++id) {
		const LuaTable entry = root.SubTable(static_cast<int>(id));
		if (!entry.IsValid())
			continue;
		effects[static_cast<int>(id)] = {NamesOf(entry, "select"), NamesOf(entry, "weapon"),
			NamesOf(entry, "activate"), NamesOf(entry, "deactivate")};
	}
	return effects;
}

bool CaptureSoundChannels(SoundListener& listener)
{
	const bool battle = Capture(Channels::Battle, battleMemory, listener, SoundChannel::Battle);
	const bool general = Capture(Channels::General, generalMemory, listener, SoundChannel::General);
	return battle && general;
}

} // namespace Spring
