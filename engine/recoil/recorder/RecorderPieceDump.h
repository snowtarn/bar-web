// A test tool of the recording build, off by default: with the setting BarRecordPieceDump (comma
// separated frames), when the recording reaches each of those frames, the engine's own model-space
// transform of every piece of the units that are aiming or building, and of every tier 3 unit
// (BAR's customParams.techlevel = 3: the big walkers), goes to the engine log. A few lines of such
// a log are the renderer's fixture tests/fixtures/render-interface/engine-pieces-armflash.log: its
// tests check that what the renderer composes from the piece records is what the engine draws.
// `replay record --piece-dump FRAMES` sets it.
//
// Reads only: each piece's transform is computed again from its script values with the engine's
// own code (LocalModelPiece::CalcPieceSpaceTransformOrig, Transform::operator*), never through
// the lazily updated matrices.
#pragma once

#include <string>
#include <vector>

namespace Recorder {

// Starts the dump when the setting names frames.
void StartPieceDump();
void StopPieceDump();

// "120,4500" -> {120, 4500}, sorted; anything not a whole number is skipped.
std::vector<int> ParseFrames(const std::string& text);

} // namespace Recorder
