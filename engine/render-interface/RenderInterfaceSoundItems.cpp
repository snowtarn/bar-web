#include "RenderInterfaceSoundItems.h"
#include "RenderInterfaceBlock.h"

#include <algorithm>
#include <cctype>
#include <cfloat>
#include <limits>
#include <sstream>

namespace RenderInterface {

namespace {

constexpr std::size_t MAX_SOUND_ITEMS = std::numeric_limits<std::uint16_t>::max(); // ids fit an event's u16

std::string Lower(std::string s)
{
	std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
	return s;
}

// The extension in lower case ("" if none), as FileSystem::GetExtensionLowerCase.
std::string ExtensionOf(const std::string& name)
{
	const std::size_t dot = name.find_last_of('.');
	const std::size_t slash = name.find_last_of("/\\");
	if (dot == std::string::npos || (slash != std::string::npos && dot < slash))
		return "";
	return Lower(name.substr(dot + 1));
}

bool IsSoundExtension(const std::string& extension)
{
	return extension == "wav" || extension == "ogg"; // CommonDefHandler's soundExts
}

// As SoundItem's MapEntryValExtract: a value that does not parse becomes 0.
template <class T> void Extract(const SoundItemValues& values, const char* key, T& value)
{
	const auto it = values.find(key);
	if (it == values.end())
		return;
	std::istringstream stream(it->second);
	stream >> value;
}

} // namespace

SoundItemRecord SoundItemOf(const std::string& name, const std::string& file, const SoundItemValues& values)
{
	float gain = 1.0f, gainMod = 0.0f, pitch = 1.0f, pitchMod = 0.0f, rolloff = 1.0f, maxDist = FLT_MAX;
	int priority = 0;
	unsigned maxConcurrent = 16;
	bool in3d = true;
	Extract(values, "gain", gain);
	Extract(values, "gainmod", gainMod);
	Extract(values, "pitch", pitch);
	Extract(values, "pitchmod", pitchMod);
	Extract(values, "priority", priority);
	Extract(values, "maxconcurrent", maxConcurrent);
	Extract(values, "maxdist", maxDist);
	Extract(values, "rolloff", rolloff);
	Extract(values, "in3d", in3d);

	SoundItemRecord record{};
	record.flags = SOUND_ITEM_PRESENT | (in3d ? SOUND_ITEM_IN3D : 0);
	record.gain = gain;
	record.gainMod = std::clamp(gainMod, 0.0f, 1.0f);
	record.pitch = pitch;
	record.pitchMod = std::clamp(pitchMod, 0.0f, 1.0f);
	record.rolloff = rolloff;
	record.maxDist = maxDist >= FLT_MAX ? 0.0f : maxDist;
	record.priority = priority;
	record.maxConcurrent = maxConcurrent;
	const bool wholeName = CopyString(record.name, name);
	const bool wholeFile = CopyString(record.file, Lower(file));
	if (!wholeName || !wholeFile)
		record.flags |= SOUND_ITEM_TRUNCATED;
	return record;
}

EventRecord SoundEventOf(const SoundPlay& play, std::int32_t frame)
{
	EventRecord event{};
	event.frame = frame;
	event.type = static_cast<std::uint8_t>(EventType::Sound);
	event.kind = static_cast<std::uint8_t>(play.channel);
	event.weaponDefId = play.sound;
	std::copy_n(play.position, 3, event.position);
	event.radius = play.volume;
	event.unitId = play.unitId;
	event.team = play.team;
	event.flags = static_cast<std::uint8_t>(play.flags | (play.positioned ? SOUND_EVENT_POSITIONED : 0));
	return event;
}

SoundItems::SoundItems(SoundDefs defs, FileExists fileExists)
	: defs(std::move(defs))
	, fileExists(std::move(fileExists))
	, records(1, SoundItemRecord{})
{
}

bool SoundItems::IsItem(const std::string& name) const
{
	return defs.items.contains(Lower(name));
}

// Which item (empty: a plain file with the default values) and which file a
// name plays; false if none.
bool SoundItems::Resolve(const std::string& name, std::string& item, std::string& file) const
{
	if (name.empty())
		return false;
	const std::string extension = ExtensionOf(name);
	std::string path = name;
	if (!(IsSoundExtension(extension) && fileExists(name)) && !IsItem(name)) {
		path = "sounds/" + name + (extension.empty() ? ".wav" : "");
		if (!fileExists(path))
			return false;
	}
	if (IsItem(path)) {
		item = Lower(path);
		const auto it = defs.items.at(item).find("file");
		file = it == defs.items.at(item).end() ? "" : it->second;
		return !file.empty() && fileExists(file);
	}
	item.clear();
	file = path;
	return fileExists(file);
}

std::uint16_t SoundItems::Add(const std::string& name)
{
	if (const std::uint16_t id = Find(name); id != 0 || ids.contains(name))
		return id;
	std::string item, file;
	std::uint16_t id = 0;
	if (Resolve(name, item, file))
		id = Record(item, file);
	ids.emplace(name, id);
	return id;
}

// The id of a resolved item (or plain file), making its record the first time.
std::uint16_t SoundItems::Record(const std::string& item, const std::string& file)
{
	const std::string key = item.empty() ? Lower(file) : item;
	if (const auto it = byItem.find(key); it != byItem.end())
		return it->second;
	if (records.size() >= MAX_SOUND_ITEMS)
		return 0;
	const SoundItemValues& values = item.empty() ? defs.defaults : defs.items.at(item);
	records.push_back(SoundItemOf(item.empty() ? file : item, file, values));
	const auto id = static_cast<std::uint16_t>(records.size() - 1);
	byItem.emplace(key, id);
	return id;
}

std::uint16_t SoundItems::Find(const std::string& name) const
{
	const auto it = ids.find(name);
	return it == ids.end() ? 0 : it->second;
}

} // namespace RenderInterface
