// The team states and the players, read through spring/SpringTeams.h.
// Engine-free.
#pragma once

#include "generated/RenderInterfaceLayout.h"

#include <cstdint>

namespace RenderInterface {

TeamStateRecord TeamStateOf(int teamId);

// Players and spectators of the game (CPlayerHandler::ActivePlayers()).
std::uint32_t PlayerCount();
PlayerRecord PlayerRecordOf(int playerId);

} // namespace RenderInterface
