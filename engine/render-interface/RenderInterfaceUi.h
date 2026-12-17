// The engine side of the UI channel (docs/snapshot.md, "UI channel"): the draw list of
// LuaUI's admitted 2D panels and the bridge's statistics, which the UI bridge in LuaUI hands
// over on its draw tick, and the page's input for the panels, kept until the bridge takes it.
// The channel lies beside the block; the locator gives its address. Engine-free, so it is
// unit-tested natively; RenderInterfaceUiEngine binds it to LuaUI.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace RenderInterface {

class UiBridge {
public:
	static constexpr std::size_t MAX_KEPT_INPUT = 1024;

	UiBridge();

	// The channel the page reads (its address goes into the locator).
	UiChannel& Channel() { return *channel; }

	// Counts a draw tick the bridge recorded, its time in LuaUI and its statistics (cut to
	// UI_STATS_BYTES).
	void CountDraw(float luaMs, std::string_view stats);
	// Publishes a draw list; false (and counted) if it is too long.
	bool PublishList(std::string_view list);
	// The command the engine's GUI has chosen for the next click (0: none).
	void SetActiveCommand(std::int32_t commandId);

	// Keeps the page's input lines for the bridge; false (none kept) when MAX_KEPT_INPUT lines
	// wait already (the bridge does not run).
	bool AddInput(const std::vector<std::string>& lines);
	// The input lines kept since the last call, in order.
	std::vector<std::string> TakeInput();

private:
	std::unique_ptr<UiChannel> channel; // half a megabyte: on the heap
	std::vector<std::string> input;
	std::uint32_t taken = 0;
};

} // namespace RenderInterface
