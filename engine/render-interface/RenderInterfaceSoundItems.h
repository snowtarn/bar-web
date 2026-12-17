// The sound item table: every sound a Sound event can name, resolved as
// the engine's sound system resolves a name (CommonDefHandler::LoadSoundFile,
// then CSound::GetSoundId): the item of gamedata/sounds.lua with that lower-case
// name, else the name as a file, else sounds/<name>.wav, a file with the
// `default` item's values. Ids are given in the order names are added; id 0 is
// "no sound". Nothing here touches the engine (the defs and the file check are
// handed in), so the native driver tests it.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <functional>
#include <map>
#include <span>
#include <string>
#include <vector>

#include "SpringSounds.h"

namespace RenderInterface {

// A sound item's keys and values as gamedata/sounds.lua gives them (LuaTable::GetMap).
using SoundItemValues = Spring::SoundItemValues;

// gamedata/sounds.lua's SoundItems, by lower-case name, and its `default` item.
using SoundDefs = Spring::SoundItemDefs;

// The record of a sound item: its values parsed as the engine's SoundItem does.
SoundItemRecord SoundItemOf(const std::string& name, const std::string& file, const SoundItemValues& values);

// One sound played: what the exporter turns into a Sound event.
struct SoundPlay {
	std::uint16_t sound = 0;                 // the sound id
	SoundChannel channel = SoundChannel::Battle;
	float volume = 1.0f;
	bool positioned = false;
	float position[3] = {0.0f, 0.0f, 0.0f};
	std::uint32_t unitId = NO_UNIT;          // the source
	std::uint8_t team = NO_TEAM;
	std::uint8_t flags = 0;                  // SOUND_EVENT_* besides POSITIONED
};

EventRecord SoundEventOf(const SoundPlay& play, std::int32_t frame);

class SoundItems {
public:
	using FileExists = std::function<bool(const std::string& path)>;

	SoundItems(SoundDefs defs, FileExists fileExists);

	// The id of a name, resolving and adding it the first time; 0 if the
	// engine would find no sound by that name.
	std::uint16_t Add(const std::string& name);
	// The id of a name added before; 0 otherwise.
	std::uint16_t Find(const std::string& name) const;
	// Records by id (record 0 is "no sound").
	std::span<const SoundItemRecord> Records() const { return records; }

private:
	bool Resolve(const std::string& name, std::string& item, std::string& file) const;
	bool IsItem(const std::string& name) const;
	std::uint16_t Record(const std::string& item, const std::string& file);

	SoundDefs defs;
	FileExists fileExists;
	std::map<std::string, std::uint16_t> ids;    // by the name as asked for
	std::map<std::string, std::uint16_t> byItem; // by the item (or plain file) it resolved to
	std::vector<SoundItemRecord> records;
};

} // namespace RenderInterface
