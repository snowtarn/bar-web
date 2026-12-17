// Sound events: the sounds the engine would play, as Sound events in the
// event ring, and the sound item table they name.
//
// - Weapon fire (and any other sound set the simulation plays on the Battle or
//   General channel): in a headless engine those channels are the null sound
//   system's do-nothing channels. The exporter puts its own channel in their
//   place, also doing nothing but noting each PlayRandomSample: exactly the
//   engine's decision to play (CWeapon::Fire: per shot, or per salvo with
//   soundTrigger). Engines with real sound keep their channels (logged).
// - Explosions: the Explosion call-in, with the engine's rule for the dry or
//   wet hit sound (CGameHelper::Explosion).
// - Unit replies: BAR's gadget snd_soundeffects.lua (what it plays for a
//   spectator), with the sounds of its luarules/configs/gui_soundeffects.lua
//   (read with a LuaParser, given the unit definitions' names): a unit started
//   by a builder, a unit finished, a unit switched on or off. Flagged InView:
//   the gadget plays them only for units in the camera's view, which the page
//   decides.
// Every name is resolved once, at the start, from the weapon and unit
// definitions' sound sets; gamedata/sounds.lua is read with the engine's
// LuaParser as CGame reads it. Only reads: no engine RNG, no sound loading.
#pragma once

#include "RenderInterfaceSoundItems.h"

#include <cstdint>
#include <memory>
#include <vector>

#include "SpringProjectiles.h"
#include "SpringSounds.h"

#include <optional>

namespace RenderInterface {

class Block;
class Projectiles;

// A unit definition's sounds in BAR's unit sound effects (sound ids; empty: none).
struct UnitSoundSet {
	std::vector<std::uint16_t> select;
	std::vector<std::uint16_t> weapon;
	std::vector<std::uint16_t> activate;
	std::vector<std::uint16_t> deactivate;
	bool Any() const { return !select.empty() || !weapon.empty() || !activate.empty(); }
};

// The sound items every definition's sound set names (records for the table),
// and each unit definition's unit sound effects (also in the table).
struct DefinitionSounds {
	SoundItems items;
	std::vector<UnitSoundSet> units; // by unit definition id
};
DefinitionSounds ReadDefinitionSounds();

class Sounds final : public Spring::SoundListener {
public:
	Sounds(DefinitionSounds sounds, Projectiles& shots);
	Sounds(const Sounds&) = delete;
	Sounds& operator=(const Sounds&) = delete;

	// Writes the sound item table (once).
	void PublishTable(Block& block) const;
	// Puts the capturing channels in place of the null ones; false if the
	// engine has real sound (then weapon fire is not captured).
	bool CaptureChannels();

	void Exploded(const Spring::Explosion& explosion, std::int32_t frame);
	void Played(Spring::SoundChannel channel, const Spring::SoundSet& set, Spring::Float3 position,
		std::optional<Spring::SoundSource> unit) override;
	// BAR's unit sound effects: a unit started by a builder, finished, gone;
	// and once a frame (before the frame's events are published) units switched on or off.
	void UnitCreated(int unit, bool byBuilder, std::int32_t frame);
	void UnitFinished(int unit, std::int32_t frame);
	void UnitDestroyed(int unit);
	void PollActivation(std::int32_t frame);
	void LogSummary() const;
	void LogPlays() const; // every sound played and how often

private:
	struct WeaponSounds {
		std::uint16_t hit[2] = {0, 0}; // dry, wet
		float hitVolume[2] = {0.0f, 0.0f};
	};

	struct Tracked {
		int unitId;
		bool active;
	};

	void ExplodedImpl(const Spring::Explosion& explosion, std::int32_t frame);
	void PlayedImpl(SoundChannel channel, const Spring::SoundSet& set, Spring::Float3 position,
		std::optional<Spring::SoundSource> unit);
	void Emit(const SoundPlay& play, std::int32_t frame);
	void Reply(int unit, const std::vector<std::uint16_t>& sounds, float volume, std::int32_t frame);
	std::uint16_t Choose(const std::vector<std::uint16_t>& sounds);

	SoundItems items;
	std::vector<UnitSoundSet> units;   // by unit definition id
	std::vector<Tracked> tracked;      // finished units with on/off sounds, as the gadget tracks them
	Projectiles& shots;
	std::vector<WeaponSounds> weapons; // by weapon definition id
	std::uint32_t choices = 0;         // picks a set's sound when it has several (never an engine RNG)
	std::uint64_t fired = 0;
	std::uint64_t hits = 0;
	std::uint64_t unnamed = 0;         // sets played whose sound is not in the table
	std::uint64_t replies = 0;
	std::vector<std::uint32_t> plays;  // by sound id
	double seconds = 0.0;              // in the call-ins and the poll (the exporter's share)
};

} // namespace RenderInterface
