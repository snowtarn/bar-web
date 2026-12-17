#include "RenderInterfaceUi.h"
#include "RenderInterfaceSequence.h"

#include <algorithm>
#include <cstring>
#include <utility>

namespace RenderInterface {

UiBridge::UiBridge() : channel(std::make_unique<UiChannel>()) {}

void UiBridge::CountDraw(float luaMs, std::string_view stats)
{
	const std::size_t bytes = std::min(stats.size(), UI_STATS_BYTES);
	BeginWrite(channel->sequence);
	std::memcpy(channel->stats, stats.data(), bytes);
	StoreRelaxed(channel->statsLength, static_cast<std::uint32_t>(bytes));
	StoreRelaxed(channel->luaMsTotal, LoadRelaxed(channel->luaMsTotal) + luaMs);
	StoreRelaxed(channel->drawn, LoadRelaxed(channel->drawn) + 1);
	EndWrite(channel->sequence);
}

bool UiBridge::PublishList(std::string_view list)
{
	if (list.size() > UI_LIST_BYTES) {
		StoreRelaxed(channel->truncated, LoadRelaxed(channel->truncated) + 1);
		return false;
	}
	BeginWrite(channel->sequence);
	std::memcpy(channel->list, list.data(), list.size());
	StoreRelaxed(channel->listLength, static_cast<std::uint32_t>(list.size()));
	StoreRelaxed(channel->published, LoadRelaxed(channel->published) + 1);
	EndWrite(channel->sequence);
	return true;
}

void UiBridge::SetActiveCommand(std::int32_t commandId)
{
	StoreRelease(channel->activeCommand, commandId);
}

bool UiBridge::AddInput(const std::vector<std::string>& lines)
{
	if (input.size() + lines.size() > MAX_KEPT_INPUT)
		return false;
	input.insert(input.end(), lines.begin(), lines.end());
	return true;
}

std::vector<std::string> UiBridge::TakeInput()
{
	taken += static_cast<std::uint32_t>(input.size());
	StoreRelease(channel->inputTaken, taken);
	return std::exchange(input, {});
}

} // namespace RenderInterface
