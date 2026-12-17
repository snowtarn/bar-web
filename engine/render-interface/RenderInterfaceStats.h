// Summaries of per-frame byte counts for the exporter's log: mean and percentiles.
// Engine-free.
#pragma once

#include <algorithm>
#include <cstdint>
#include <numeric>
#include <vector>

namespace RenderInterface {

// The value at rank p (0..1) of `values` (a copy: it is partly sorted).
inline std::uint32_t Percentile(std::vector<std::uint32_t> values, double p)
{
	if (values.empty())
		return 0;
	const std::size_t rank = static_cast<std::size_t>(p * static_cast<double>(values.size() - 1) + 0.5);
	std::nth_element(values.begin(), values.begin() + static_cast<std::ptrdiff_t>(rank), values.end());
	return values[rank];
}

struct ByteSummary {
	double mean = 0.0;
	std::uint32_t p50 = 0;
	std::uint32_t p99 = 0;
	std::uint32_t max = 0;
};

inline ByteSummary Summarise(const std::vector<std::uint32_t>& values)
{
	if (values.empty())
		return {};
	const double sum = std::accumulate(values.begin(), values.end(), 0.0);
	return {sum / static_cast<double>(values.size()), Percentile(values, 0.5), Percentile(values, 0.99),
		*std::max_element(values.begin(), values.end())};
}

} // namespace RenderInterface
