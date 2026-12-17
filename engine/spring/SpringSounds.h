// The render interface's reads of sounds, named after the Lua API where Lua has them: the
// definitions' sound sets as Lua lists them, the game's sound items and BAR's unit sound effects
// as the engine and BAR's gadget read them, and the sounds the simulation plays (no Lua
// counterpart: the engine plays them on its own channels). Engine-free declarations;
// engine/recoil/spring/SpringSounds.cpp reads the engine.
#pragma once

#include "SpringValues.h"

#include <map>
#include <optional>
#include <string>
#include <vector>

namespace Spring {

// One entry of a sound set, as Lua lists it: {name = ..., volume = ...}.
struct Sound {
	std::string name;
	float volume;
};
using SoundSet = std::vector<Sound>;

// UnitDefs[unitDefID].sounds: select, ok, arrived, build, repair, working, underattack, cant,
// activate and deactivate, in that order.
std::vector<SoundSet> GetUnitDefSounds(int unitDefID);

// WeaponDefs[weaponDefID].fireSound and hitSound (its first sound the dry hit, its second the wet).
struct WeaponDefSounds {
	SoundSet fireSound;
	SoundSet hitSound;
};
WeaponDefSounds GetWeaponDefSounds(int weaponDefID);

// No Lua counterpart: the game's gamedata/sounds.lua as the engine parses it for its sound system,
// SoundItems by name ("default" apart, without its file).
using SoundItemValues = std::map<std::string, std::string>;
struct SoundItemDefs {
	std::map<std::string, SoundItemValues> items;
	SoundItemValues defaults;
};
SoundItemDefs ReadSoundItemDefs();

// VFS.FileExists(path, VFS.RAW_FIRST).
bool FileExists(const std::string& path);

// No Lua counterpart: BAR's luarules/configs/gui_soundeffects.lua, run as BAR's gadget
// snd_soundeffects.lua runs it, by unit definition id (a definition's deactivate sounds default to
// its activate sounds). Definitions the config does not name are left out.
struct UnitSoundEffects {
	std::vector<std::string> select;
	std::vector<std::string> weapon;
	std::vector<std::string> activate;
	std::vector<std::string> deactivate;
};
std::map<int, UnitSoundEffects> ReadUnitSoundEffects();

// No Lua counterpart: a sound set the simulation plays on one of the engine's channels, at a
// position, from a unit or from elsewhere (a feature, an explosion, a script).
enum class SoundChannel { Battle, General };
struct SoundSource {
	int unitID;
	int team;
};
class SoundListener {
public:
	virtual void Played(SoundChannel channel, const SoundSet& set, Float3 position, std::optional<SoundSource> unit) = 0;

protected:
	~SoundListener() = default;
};
// Puts channels that play nothing but tell the listener every sound set played in place of the
// engine's null channels; false if the engine has real sound (then nothing is told).
bool CaptureSoundChannels(SoundListener& listener);

} // namespace Spring
