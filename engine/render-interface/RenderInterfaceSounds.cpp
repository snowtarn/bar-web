#include "RenderInterfaceSounds.h"
#include "RenderInterfaceBlock.h"
#include "RenderInterfaceProjectiles.h"

#include "SpringDefs.h"
#include "SpringGame.h"
#include "SpringSounds.h"
#include "SpringUnits.h"

#include <algorithm>
#include <chrono>

namespace RenderInterface {

namespace {

// What BAR's gadget snd_soundeffects.lua plays for a spectator (the volumes of
// its branches for units not of the local team, in view).
constexpr float CREATED_SELECT_VOLUME = 0.2f;
constexpr float CREATED_WEAPON_VOLUME = 0.05f;
constexpr float FINISHED_SELECT_VOLUME = 0.4f;
constexpr float FINISHED_WEAPON_VOLUME = 0.1f;
constexpr float SWITCHED_VOLUME = 0.5f;
constexpr float STARTED_BELOW = 0.05f; // a unit's buildProgress when its builder starts it

double Since(std::chrono::steady_clock::time_point start)
{
	return std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
}

void AddSet(SoundItems& items, const Spring::SoundSet& set)
{
	for (const Spring::Sound& sound: set)
		items.Add(sound.name);
}

// Sounds by name, as ids (added to the items).
std::vector<std::uint16_t> IdsOf(SoundItems& items, const std::vector<std::string>& names)
{
	std::vector<std::uint16_t> ids;
	for (const std::string& name: names)
		if (const std::uint16_t id = items.Add(name); id != 0)
			ids.push_back(id);
	return ids;
}

// A set's sound, or what the engine gives for an index past the set's end (GuiSoundSet::GetSoundData).
Spring::Sound SoundAt(const Spring::SoundSet& set, std::size_t index)
{
	return index < set.size() ? set[index] : Spring::Sound{"", 0.0f};
}

void CopyPosition(SoundPlay& play, const Spring::Float3& position)
{
	play.position[0] = position.x;
	play.position[1] = position.y;
	play.position[2] = position.z;
}

std::uint8_t TeamOf(int team)
{
	return team >= 0 && team < NO_TEAM ? static_cast<std::uint8_t>(team) : NO_TEAM;
}

// BAR's unit sound effects by unit definition id, their sounds added to the items.
std::vector<UnitSoundSet> ReadUnitSoundSets(SoundItems& items, std::size_t unitDefCount)
{
	std::vector<UnitSoundSet> sets(unitDefCount);
	for (const auto& [id, effects]: Spring::ReadUnitSoundEffects()) {
		if (static_cast<std::size_t>(id) < sets.size())
			sets[static_cast<std::size_t>(id)] = {IdsOf(items, effects.select), IdsOf(items, effects.weapon),
				IdsOf(items, effects.activate), IdsOf(items, effects.deactivate)};
	}
	return sets;
}

SoundChannel ChannelOf(Spring::SoundChannel channel)
{
	return channel == Spring::SoundChannel::Battle ? SoundChannel::Battle : SoundChannel::General;
}

} // namespace

DefinitionSounds ReadDefinitionSounds()
{
	SoundItems items(Spring::ReadSoundItemDefs(), Spring::FileExists);
	for (int id = 0; id < Spring::GetWeaponDefCount(); ++id) {
		const Spring::WeaponDefSounds sounds = Spring::GetWeaponDefSounds(id);
		AddSet(items, sounds.fireSound);
		AddSet(items, sounds.hitSound);
	}
	const int unitDefs = Spring::GetUnitDefCount();
	for (int id = 1; id <= unitDefs; ++id)
		for (const Spring::SoundSet& set: Spring::GetUnitDefSounds(id))
			AddSet(items, set);
	std::vector<UnitSoundSet> units = ReadUnitSoundSets(items, static_cast<std::size_t>(unitDefs) + 1);
	return {std::move(items), std::move(units)};
}

Sounds::Sounds(DefinitionSounds sounds, Projectiles& shots)
	: items(std::move(sounds.items))
	, units(std::move(sounds.units))
	, shots(shots)
{
	weapons.resize(static_cast<std::size_t>(Spring::GetWeaponDefCount()));
	for (std::size_t id = 0; id < weapons.size(); ++id) {
		const Spring::SoundSet hit = Spring::GetWeaponDefSounds(static_cast<int>(id)).hitSound;
		for (std::size_t wet = 0; wet < 2; ++wet) {
			const Spring::Sound sound = SoundAt(hit, wet);
			weapons[id].hit[wet] = this->items.Find(sound.name);
			weapons[id].hitVolume[wet] = sound.volume;
		}
	}
}

void Sounds::PublishTable(Block& block) const
{
	const auto records = block.BeginSoundItems();
	std::copy_n(items.Records().begin(), std::min(records.size(), items.Records().size()), records.begin());
	block.EndSoundItems();
}

bool Sounds::CaptureChannels()
{
	const bool captured = Spring::CaptureSoundChannels(*this);
	if (!captured)
		Spring::Echo("[RenderInterface] warning: the engine plays sound itself: weapon fire is not published as sound events");
	return captured;
}

// As CGameHelper::Explosion: a weapon's hit sound, wet in or under water.
void Sounds::Exploded(const Spring::Explosion& explosion, std::int32_t frame)
{
	const auto start = std::chrono::steady_clock::now();
	ExplodedImpl(explosion, frame);
	seconds += Since(start);
}

void Sounds::ExplodedImpl(const Spring::Explosion& explosion, std::int32_t frame)
{
	const int def = explosion.weaponDefID;
	if (def < 0 || def >= static_cast<int>(weapons.size()))
		return;
	const int wet = explosion.wet ? 1 : 0;
	const WeaponSounds& sounds = weapons[static_cast<std::size_t>(def)];
	if (sounds.hit[wet] == 0 || sounds.hitVolume[wet] <= 0.0f)
		return; // as AudioChannel::FindSourceAndPlay
	SoundPlay play;
	play.sound = sounds.hit[wet];
	play.volume = sounds.hitVolume[wet];
	play.positioned = true;
	CopyPosition(play, explosion.position);
	play.unitId = explosion.ownerID ? static_cast<std::uint32_t>(*explosion.ownerID) : NO_UNIT;
	play.team = explosion.ownerID ? TeamOf(explosion.ownerTeam) : NO_TEAM;
	Emit(play, frame);
	hits++;
}

// As AudioChannel::PlayRandomSample: one of the set's sounds, at the position.
void Sounds::Played(Spring::SoundChannel channel, const Spring::SoundSet& set, Spring::Float3 position,
	std::optional<Spring::SoundSource> unit)
{
	const auto start = std::chrono::steady_clock::now();
	PlayedImpl(ChannelOf(channel), set, position, unit);
	seconds += Since(start);
}

void Sounds::PlayedImpl(SoundChannel channel, const Spring::SoundSet& set, Spring::Float3 position,
	std::optional<Spring::SoundSource> unit)
{
	const std::size_t count = set.size();
	if (count == 0)
		return;
	const std::size_t index = count == 1 ? 0 : choices++ % count;
	const std::uint16_t sound = items.Find(set[index].name);
	if (sound == 0) {
		unnamed++;
		return;
	}
	if (set[index].volume <= 0.0f)
		return; // as AudioChannel::FindSourceAndPlay
	SoundPlay play;
	play.sound = sound;
	play.channel = channel;
	play.volume = set[index].volume;
	play.positioned = true;
	CopyPosition(play, position);
	if (unit) {
		play.unitId = static_cast<std::uint32_t>(unit->unitID);
		play.team = TeamOf(unit->team);
	}
	Emit(play, Spring::GetGameFrame());
	fired++;
}

// The Sound event, published with the frame's other events; counted by sound.
void Sounds::Emit(const SoundPlay& play, std::int32_t frame)
{
	shots.Add(SoundEventOf(play, frame));
	if (play.sound >= plays.size())
		plays.resize(items.Records().size(), 0);
	plays[play.sound]++;
}

// ---- BAR's unit sound effects (snd_soundeffects.lua) ----

std::uint16_t Sounds::Choose(const std::vector<std::uint16_t>& sounds)
{
	return sounds.empty() ? 0 : sounds[choices++ % sounds.size()];
}

// One of `sounds` at the unit, for units in the camera's view.
void Sounds::Reply(int unit, const std::vector<std::uint16_t>& sounds, float volume, std::int32_t frame)
{
	const std::uint16_t sound = Choose(sounds);
	if (sound == 0)
		return;
	SoundPlay play;
	play.sound = sound;
	play.volume = volume;
	play.positioned = true;
	play.flags = SOUND_EVENT_IN_VIEW;
	CopyPosition(play, Spring::GetUnitPosition(unit));
	play.unitId = static_cast<std::uint32_t>(unit);
	play.team = TeamOf(Spring::GetUnitTeam(unit));
	Emit(play, frame);
	replies++;
}

// The gadget's UnitCreated: a builder started it.
void Sounds::UnitCreated(int unit, bool byBuilder, std::int32_t frame)
{
	const auto def = static_cast<std::size_t>(Spring::GetUnitDefID(unit));
	if (!byBuilder || def >= units.size() || Spring::GetUnitHealth(unit).buildProgress >= STARTED_BELOW)
		return;
	const auto start = std::chrono::steady_clock::now();
	Reply(unit, units[def].select, CREATED_SELECT_VOLUME, frame);
	Reply(unit, units[def].weapon, CREATED_WEAPON_VOLUME, frame);
	seconds += Since(start);
}

// The gadget's UnitFinished; a unit with on/off sounds is watched from then on (as off).
void Sounds::UnitFinished(int unit, std::int32_t frame)
{
	const auto def = static_cast<std::size_t>(Spring::GetUnitDefID(unit));
	if (def >= units.size())
		return;
	const auto start = std::chrono::steady_clock::now();
	Reply(unit, units[def].select, FINISHED_SELECT_VOLUME, frame);
	Reply(unit, units[def].weapon, FINISHED_WEAPON_VOLUME, frame);
	if (!units[def].activate.empty())
		tracked.push_back({unit, false});
	seconds += Since(start);
}

void Sounds::UnitDestroyed(int unit)
{
	std::erase_if(tracked, [&](const Tracked& t) { return t.unitId == unit; });
}

// The gadget's GameFrame: a watched unit switched on or off.
void Sounds::PollActivation(std::int32_t frame)
{
	const auto start = std::chrono::steady_clock::now();
	for (Tracked& t: tracked) {
		if (!Spring::ValidUnitID(t.unitId) || Spring::GetUnitIsActive(t.unitId) == t.active)
			continue;
		t.active = !t.active;
		const UnitSoundSet& set = units[static_cast<std::size_t>(Spring::GetUnitDefID(t.unitId))];
		Reply(t.unitId, t.active ? set.activate : set.deactivate, SWITCHED_VOLUME, frame);
	}
	seconds += Since(start);
}

void Sounds::LogSummary() const
{
	Spring::Echo("[RenderInterface] sounds: %zu items, %llu played from channels, %llu explosions, %llu unit replies, "
		"%llu not in the table; %.3f s in call-ins",
		items.Records().size() - 1, static_cast<unsigned long long>(fired), static_cast<unsigned long long>(hits),
		static_cast<unsigned long long>(replies), static_cast<unsigned long long>(unnamed), seconds);
}

// Every sound played so far and how often (for the sizes a page downloads), a few per line.
void Sounds::LogPlays() const
{
	constexpr std::size_t PER_LINE = 12;
	std::string line;
	std::size_t inLine = 0;
	for (std::size_t id = 1; id < plays.size(); ++id) {
		if (plays[id] == 0)
			continue;
		line += " " + std::string(items.Records()[id].file) + "=" + std::to_string(plays[id]);
		if (++inLine == PER_LINE || id + 1 == plays.size()) {
			Spring::Echo("[RenderInterface] sounds played:%s", line.c_str());
			line.clear();
			inLine = 0;
		}
	}
	if (!line.empty())
		Spring::Echo("[RenderInterface] sounds played:%s", line.c_str());
}

} // namespace RenderInterface
