// Test driver for the command ring's engine side, built natively:
// engine/render-interface/RenderInterfaceCommandInbox.cpp (taking messages,
// publishing the selection), RenderInterfaceChannel.cpp (reading them as
// actions) and RenderInterfaceClick.cpp (a click's order parameters).
//   command-driver empty      prints a new ring
//   command-driver take       a select, a move with Shift and an unknown kind, taken at once
//   command-driver again      takes twice with nothing written between
//   command-driver missing    `written` names a message its slot does not hold
//   command-driver overrun    more messages written than the ring holds before a take
//   command-driver malformed  messages with counts or a mode out of range
//   command-driver actions    action messages: one action, a key's list, empty lines, too long
//   command-driver clicks     click messages: default and chosen, on a unit, a feature, the ground
//   command-driver requests   luaRequest messages: with its number, empty, too long
//   command-driver selection  the engine's selection published, unchanged, changed, and the last click
//   command-driver params     a click's order parameters for each use of a command
//   command-driver ui         UI input messages, and the UI channel (RenderInterfaceUi.cpp): draw
//                             ticks with their statistics, a draw list published, one too long
//   command-driver ui-input   the page's UI input kept and taken, and refused when too much waits
//   command-driver keys       key messages: press, repeat, release; an unknown edge
//   command-driver key-report the last key press's actions published under their sequence, cut
//                             at a line that does not fit

#include "RenderInterfaceChannel.h"
#include "RenderInterfaceClick.h"
#include "RenderInterfaceCommandInbox.h"
#include "RenderInterfaceUi.h"

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <initializer_list>
#include <string>
#include <variant>

using namespace RenderInterface;

namespace {

constexpr std::int32_t MOVE = 10;
constexpr std::uint8_t SHIFT = 32;

CommandMessage& Slot(CommandInbox& inbox, std::uint32_t sequence)
{
	return inbox.Ring().messages[(sequence - 1) % COMMAND_SLOTS];
}

CommandMessage SelectMessage(SelectMode mode, std::initializer_list<std::uint32_t> ids)
{
	CommandMessage m{};
	m.kind = static_cast<std::uint8_t>(CommandKind::Select);
	m.mode = static_cast<std::uint8_t>(mode);
	m.unitCount = static_cast<std::uint16_t>(ids.size());
	std::copy(ids.begin(), ids.end(), m.unitIds);
	return m;
}

CommandMessage MoveMessage(std::uint8_t options, float x, float y, float z)
{
	CommandMessage m{};
	m.kind = static_cast<std::uint8_t>(CommandKind::Order);
	m.options = options;
	m.commandId = MOVE;
	m.paramCount = 3;
	m.params[0] = x;
	m.params[1] = y;
	m.params[2] = z;
	return m;
}

CommandMessage ActionMessage(const std::string& text, std::uint8_t options = 0, CommandKind kind = CommandKind::Action)
{
	CommandMessage m{};
	m.kind = static_cast<std::uint8_t>(kind);
	m.options = options;
	m.textLength = static_cast<std::uint16_t>(std::min(text.size(), MAX_COMMAND_TEXT));
	std::memcpy(m.text, text.data(), m.textLength);
	return m;
}

CommandMessage RequestMessage(std::int32_t number, const std::string& text, std::uint8_t options = 0)
{
	CommandMessage m = ActionMessage(text, options);
	m.kind = static_cast<std::uint8_t>(CommandKind::LuaRequest);
	m.commandId = number;
	return m;
}

CommandMessage ClickMessage(CommandKind kind, TargetKind target, std::uint32_t id, std::int32_t commandId = 0)
{
	CommandMessage m{};
	m.kind = static_cast<std::uint8_t>(kind);
	m.commandId = commandId;
	m.options = 16; // the right button
	m.targetKind = static_cast<std::uint8_t>(target);
	m.targetId = id;
	m.paramCount = 3;
	m.params[0] = 10.0f;
	m.params[1] = 2.0f;
	m.params[2] = 30.0f;
	return m;
}

// Writes message `sequence` as the renderer does: the message, then `written`.
void Write(CommandInbox& inbox, std::uint32_t sequence, CommandMessage message)
{
	message.sequence = sequence;
	Slot(inbox, sequence) = message;
	inbox.Ring().written = sequence;
}

struct PrintAction {
	void operator()(const RefusedAction&) const { std::printf("refused\n"); }
	void operator()(const SelectAction& a) const
	{
		std::printf("select mode=%u ids=", static_cast<unsigned>(a.mode));
		for (const std::uint32_t id: a.unitIds)
			std::printf("%u,", id);
		std::printf("\n");
	}
	void operator()(const OrderAction& a) const
	{
		std::printf("order id=%d options=%u params=", a.commandId, a.options);
		for (const float p: a.params)
			std::printf("%g,", p);
		std::printf("\n");
	}
	void operator()(const KeyActions& a) const
	{
		std::printf("actions options=%u", a.options);
		for (const std::string& line: a.lines)
			std::printf(" [%s]", line.c_str());
		std::printf("\n");
	}
	void operator()(const KeyEvent& a) const
	{
		std::printf("key edge=%u key=%d scan=%d options=%u\n", static_cast<unsigned>(a.edge), a.keyCode, a.scanCode,
			a.options);
	}
	void operator()(const LuaRequest& a) const { std::printf("request id=%u options=%u [%s]\n", a.id, a.options, a.text.c_str()); }
	void operator()(const UiInputAction& a) const
	{
		std::printf("ui input");
		for (const std::string& line: a.lines)
			std::printf(" [%s]", line.c_str());
		std::printf("\n");
	}
	void operator()(const ClickAction& a) const
	{
		if (a.commandId)
			std::printf("click command=%d", *a.commandId);
		else
			std::printf("click default");
		std::printf(" options=%u target=%u id=%u ground=%g,%g,%g\n", a.options,
			static_cast<unsigned>(a.target.kind), a.target.id, a.target.ground[0], a.target.ground[1],
			a.target.ground[2]);
	}
};

void PrintActions(const std::vector<CommandMessage>& messages)
{
	for (const CommandMessage& m: messages)
		std::visit(PrintAction{}, ActionOf(m));
}

void PrintRing(CommandInbox& inbox)
{
	const CommandRing& ring = inbox.Ring();
	std::printf("written=%u applied=%u refused=%u selected=%u slots=%u messageBytes=%u\n", ring.written,
		ring.applied, ring.refused, ring.selectedCount, ring.slotCount, ring.messageBytes);
}

void PrintSelection(CommandInbox& inbox)
{
	const CommandRing& ring = inbox.Ring();
	std::printf("sequence=%u click=%d ids=", ring.selectionSequence, ring.clickCommand);
	for (std::uint32_t i = 0; i < std::min<std::uint32_t>(ring.selectedCount, MAX_SELECTION_IDS); ++i)
		std::printf("%u,", ring.selectedUnits[i]);
	std::printf("\n");
}

void PrintParams(const char* name, const std::optional<std::vector<float>>& params)
{
	std::printf("%s=", name);
	if (!params) {
		std::printf("none\n");
		return;
	}
	for (const float p: *params)
		std::printf("%g,", p);
	std::printf("\n");
}

int Empty()
{
	CommandInbox inbox;
	PrintRing(inbox);
	return 0;
}

int Take()
{
	CommandInbox inbox;
	Write(inbox, 1, SelectMessage(SelectMode::Set, {3, 7}));
	Write(inbox, 2, MoveMessage(SHIFT, 100.0f, 20.5f, 300.0f));
	CommandMessage unknown{};
	unknown.kind = 9;
	Write(inbox, 3, unknown);
	PrintActions(inbox.Take());
	inbox.Refuse(1);
	inbox.Publish({3, 7});
	PrintRing(inbox);
	return 0;
}

int Again()
{
	CommandInbox inbox;
	Write(inbox, 1, SelectMessage(SelectMode::Add, {5}));
	std::printf("first=%zu\n", inbox.Take().size());
	std::printf("second=%zu\n", inbox.Take().size());
	return 0;
}

int Missing()
{
	CommandInbox inbox;
	inbox.Ring().written = 1; // slot 1 still holds nothing
	std::printf("taken=%zu\n", inbox.Take().size());
	inbox.Publish({});
	PrintRing(inbox);
	return 0;
}

int Overrun()
{
	CommandInbox inbox;
	for (std::uint32_t n = 1; n <= COMMAND_SLOTS + 3; ++n)
		Write(inbox, n, SelectMessage(SelectMode::Add, {n}));
	const std::vector<CommandMessage> taken = inbox.Take();
	std::printf("taken=%zu first=%u last=%u\n", taken.size(), taken.front().sequence, taken.back().sequence);
	inbox.Publish({});
	PrintRing(inbox);
	return 0;
}

int Malformed()
{
	CommandMessage tooManyUnits = SelectMessage(SelectMode::Set, {1});
	tooManyUnits.unitCount = MAX_COMMAND_UNITS + 1;
	CommandMessage unknownMode = SelectMessage(SelectMode::Set, {1});
	unknownMode.mode = 3;
	CommandMessage tooManyParams = MoveMessage(0, 1.0f, 2.0f, 3.0f);
	tooManyParams.paramCount = MAX_COMMAND_PARAMS + 1;
	CommandMessage removeAll = SelectMessage(SelectMode::Remove, {});
	PrintActions({tooManyUnits, unknownMode, tooManyParams, removeAll});
	return 0;
}

int Actions()
{
	PrintActions({
		ActionMessage("group set 1", 64),
		ActionMessage("select AllMap++_ClearSelection_SelectNum_0+\nquitmessage\n"),
		ActionMessage("\n\n"),
		ActionMessage(""),
	});
	CommandMessage tooLong = ActionMessage("stop");
	tooLong.textLength = MAX_COMMAND_TEXT + 1;
	PrintActions({tooLong});
	return 0;
}

CommandMessage KeyMessage(KeyEdge edge, std::int32_t key, std::uint32_t scan, std::uint8_t options = 0)
{
	CommandMessage m{};
	m.kind = static_cast<std::uint8_t>(CommandKind::Key);
	m.mode = static_cast<std::uint8_t>(edge);
	m.commandId = key;
	m.targetId = scan;
	m.options = options;
	return m;
}

int Keys()
{
	CommandMessage unknownEdge = KeyMessage(KeyEdge::Press, 97, 4);
	unknownEdge.mode = 3;
	PrintActions({
		KeyMessage(KeyEdge::Press, 97, 4, 64),
		KeyMessage(KeyEdge::Repeat, 97, 4, 64),
		KeyMessage(KeyEdge::Release, 27, 41),
		unknownEdge,
	});
	return 0;
}

void PrintKey(CommandInbox& inbox)
{
	const CommandRing& ring = inbox.Ring();
	std::string text(ring.keyActions, ring.keyActionsLength);
	for (char& c: text)
		c = c == '\n' ? '|' : c;
	std::printf("sequence=%u message=%u micros=%u actions=%s\n", ring.keySequence, ring.keyMessage, ring.keyMicros,
		text.c_str());
}

int KeyReport()
{
	CommandInbox inbox;
	PrintKey(inbox);
	inbox.PublishKey(3, 120, {"select AllMap++_ClearSelection_SelectNum_0+", "quitmessage"});
	PrintKey(inbox);
	inbox.PublishKey(4, 7, {});
	PrintKey(inbox);
	inbox.PublishKey(5, 9, {"a", std::string(MAX_COMMAND_TEXT - 2, 'b'), "c"});
	std::printf("length=%u\n", inbox.Ring().keyActionsLength);
	return 0;
}

int Requests()
{
	CommandMessage tooLong = RequestMessage(5, "defs");
	tooLong.textLength = MAX_COMMAND_TEXT + 1;
	PrintActions({RequestMessage(7, "defs"), RequestMessage(8, "spots extra", 32), RequestMessage(9, ""), tooLong});
	return 0;
}

int Clicks()
{
	CommandMessage noGround = ClickMessage(CommandKind::DefaultClick, TargetKind::Unit, 5);
	noGround.paramCount = 0;
	CommandMessage unknownTarget = ClickMessage(CommandKind::DefaultClick, TargetKind::Unit, 5);
	unknownTarget.targetKind = 3;
	PrintActions({
		ClickMessage(CommandKind::DefaultClick, TargetKind::Unit, 5),
		ClickMessage(CommandKind::CommandClick, TargetKind::Feature, 12, 90),
		ClickMessage(CommandKind::CommandClick, TargetKind::Ground, 0, 20),
		noGround,
		unknownTarget,
	});
	return 0;
}

int Selection()
{
	CommandInbox inbox;
	PrintSelection(inbox);
	inbox.Publish({4, 9});
	PrintSelection(inbox);
	inbox.Publish({4, 9}); // unchanged: the sequence stays
	PrintSelection(inbox);
	inbox.NoteClick(20);
	inbox.Publish({9});
	PrintSelection(inbox);
	std::vector<std::uint32_t> many(MAX_SELECTION_IDS + 5);
	for (std::uint32_t i = 0; i < many.size(); ++i)
		many[i] = i;
	inbox.Publish(many);
	const CommandRing& ring = inbox.Ring();
	std::printf("count=%u last=%u\n", ring.selectedCount, ring.selectedUnits[MAX_SELECTION_IDS - 1]);
	return 0;
}

int Params()
{
	constexpr std::uint32_t MAX_UNITS = 1000;
	const ClickTarget unit{TargetKind::Unit, 5, {10.0f, 2.0f, 30.0f}};
	const ClickTarget feature{TargetKind::Feature, 12, {10.0f, 2.0f, 30.0f}};
	const ClickTarget ground{TargetKind::Ground, 0, {10.0f, 2.0f, 30.0f}};
	const ClickRules byDefault{false, false, true};
	const ClickRules chosen{true, true, true};
	const ClickRules resurrect{true, false, false};
	PrintParams("icon", ClickParams(ClickUse::None, unit, byDefault, MAX_UNITS));
	PrintParams("map", ClickParams(ClickUse::Ground, unit, byDefault, MAX_UNITS));
	PrintParams("unit-on-ground", ClickParams(ClickUse::Unit, ground, byDefault, MAX_UNITS));
	PrintParams("unit-or-map-on-unit", ClickParams(ClickUse::UnitOrGround, unit, byDefault, MAX_UNITS));
	PrintParams("unit-or-map-on-feature", ClickParams(ClickUse::UnitOrGround, feature, byDefault, MAX_UNITS));
	PrintParams("reclaim-on-feature", ClickParams(ClickUse::UnitFeatureOrArea, feature, byDefault, MAX_UNITS));
	PrintParams("reclaim-on-unit", ClickParams(ClickUse::UnitFeatureOrArea, unit, byDefault, MAX_UNITS));
	PrintParams("reclaim-on-ground", ClickParams(ClickUse::UnitFeatureOrArea, ground, byDefault, MAX_UNITS));
	PrintParams("resurrect-on-unit", ClickParams(ClickUse::UnitFeatureOrArea, unit, resurrect, MAX_UNITS));
	PrintParams("area-attack-chosen", ClickParams(ClickUse::Area, unit, chosen, MAX_UNITS));
	PrintParams("rectangle-on-ground", ClickParams(ClickUse::UnitOrRectangle, ground, byDefault, MAX_UNITS));
	PrintParams("rectangle-chosen", ClickParams(ClickUse::UnitOrRectangle, ground, chosen, MAX_UNITS));
	PrintParams("building", ClickParams(ClickUse::Refused, ground, chosen, MAX_UNITS));
	return 0;
}

void PrintUi(const UiChannel& ui)
{
	std::printf("sequence=%u published=%u truncated=%u drawn=%u ms=%.1f taken=%u stats=%.*s list=%.*s\n", ui.sequence,
		ui.published, ui.truncated, ui.drawn, ui.luaMsTotal, ui.inputTaken, static_cast<int>(ui.statsLength), ui.stats,
		static_cast<int>(ui.listLength), reinterpret_cast<const char*>(ui.list));
}

int Ui()
{
	PrintActions({
		ActionMessage("view 800 600\npress 10 20 1\n", 0, CommandKind::UiInput),
		ActionMessage("\n", 0, CommandKind::UiInput),
	});
	UiBridge ui;
	ui.CountDraw(0.5f, "T grid 1 0.5");
	ui.PublishList("U 1 800 600");
	PrintUi(ui.Channel());
	ui.CountDraw(0.25f, "T grid 2 0.75");
	std::printf("too long=%d\n", ui.PublishList(std::string(UI_LIST_BYTES + 1, 'x')));
	PrintUi(ui.Channel());
	ui.CountDraw(0.0f, std::string(UI_STATS_BYTES + 10, 's'));
	std::printf("stats bytes=%u\n", ui.Channel().statsLength);
	return 0;
}

int UiInput()
{
	UiBridge ui;
	ui.AddInput({"view 800 600", "press 10 20 1"});
	ui.AddInput({"release 10 20 1"});
	std::printf("taken=%zu then=%zu counted=%u\n", ui.TakeInput().size(), ui.TakeInput().size(),
		ui.Channel().inputTaken);
	const std::vector<std::string> many(UiBridge::MAX_KEPT_INPUT, "move 1 2");
	std::printf("kept=%d", ui.AddInput(many));
	std::printf(" full=%d\n", ui.AddInput({"move 3 4"}));
	return 0;
}

} // namespace

int main(int argc, char** argv)
{
	const std::string command = argc > 1 ? argv[1] : "";
	if (command == "empty") return Empty();
	if (command == "take") return Take();
	if (command == "again") return Again();
	if (command == "missing") return Missing();
	if (command == "overrun") return Overrun();
	if (command == "malformed") return Malformed();
	if (command == "actions") return Actions();
	if (command == "requests") return Requests();
	if (command == "clicks") return Clicks();
	if (command == "selection") return Selection();
	if (command == "params") return Params();
	if (command == "ui") return Ui();
	if (command == "ui-input") return UiInput();
	if (command == "keys") return Keys();
	if (command == "key-report") return KeyReport();
	std::fprintf(stderr,
		"usage: %s empty|take|again|missing|overrun|malformed|actions|requests|clicks|selection|params|ui|ui-input|keys|key-report\n",
		argv[0]);
	return 2;
}
