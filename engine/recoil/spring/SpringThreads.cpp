// The engine side of spring/SpringThreads.h.

#include "SpringThreads.h"

#include "System/Threading/ThreadPool.h"

#include <algorithm>

namespace Spring {

void ForEachInParallel(int begin, int end, int step, const std::function<void(int)>& work)
{
	for_mt(begin, end, step, work);
}

int GetWorkerThreadCount()
{
	return std::max(ThreadPool::GetMaxThreads(), 1);
}

int GetWorkerThreadNumber()
{
	return ThreadPool::GetThreadNum();
}

} // namespace Spring
