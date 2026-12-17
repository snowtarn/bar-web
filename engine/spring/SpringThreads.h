// The engine's worker threads, for work the render interface splits up. No Lua counterpart: engine
// infrastructure (System/Threading/ThreadPool). Engine-free declarations; engine/recoil/spring/
// SpringThreads.cpp is the engine side.
#pragma once

#include <functional>

namespace Spring {

// Runs work(i) for i = begin, begin + step, ... below end on the engine's worker threads (for_mt),
// and returns when all are done. Each i is one task.
void ForEachInParallel(int begin, int end, int step, const std::function<void(int)>& work);

// The number of the engine's worker threads (at least 1).
int GetWorkerThreadCount();

// The worker thread this runs on: 0 .. GetWorkerThreadCount() - 1.
int GetWorkerThreadNumber();

} // namespace Spring
