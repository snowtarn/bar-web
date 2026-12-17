#include "RenderInterfaceIconTypes.h"
#include "RenderInterfaceBlock.h"

#include <algorithm>

namespace RenderInterface {

namespace {

constexpr const char* DEFAULT_NAME = "default";

IconTypeRecord RecordOf(const IconType& type)
{
	IconTypeRecord record{};
	record.flags = ICON_PRESENT | (type.radiusAdjust ? ICON_RADIUS_ADJUST : 0);
	record.size = type.size;
	record.distance = type.distance;
	record.drawOrder = type.drawOrder;
	std::copy(std::begin(type.texCoords), std::end(type.texCoords), std::begin(record.texCoords));
	if (!CopyString(record.name, type.name) || !CopyString(record.bitmap, type.bitmap))
		record.flags |= ICON_TRUNCATED;
	return record;
}

} // namespace

IconType DefaultIconType()
{
	IconType type;
	type.name = DEFAULT_NAME;
	type.bitmap = "bitmaps/defaultradardot.png";
	return type;
}

IconTypes::IconTypes(std::vector<IconType> given)
	: types(std::move(given))
{
	const auto isDefault = [](const IconType& t) { return t.name == DEFAULT_NAME; };
	if (std::none_of(types.begin(), types.end(), isDefault))
		types.push_back(DefaultIconType());
	std::sort(types.begin(), types.end(), [&](const IconType& a, const IconType& b) {
		return isDefault(a) != isDefault(b) ? isDefault(a) : a.name < b.name;
	});
}

std::uint32_t IconTypes::IndexOf(const std::string& name) const
{
	const auto it = std::lower_bound(types.begin() + 1, types.end(), name,
		[](const IconType& t, const std::string& n) { return t.name < n; });
	return it != types.end() && it->name == name ? static_cast<std::uint32_t>(it - types.begin()) : 0;
}

void IconTypes::Fill(std::span<IconTypeRecord> records) const
{
	for (std::size_t i = 0; i < records.size() && i < types.size(); ++i)
		records[i] = RecordOf(types[i]);
}

} // namespace RenderInterface
