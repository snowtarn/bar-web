// The engine reads its clocks through libc's clock_gettime, which in Emscripten's runtime ends in
// the WASI import clock_time_get: its precision argument and the nanoseconds it stores are 64-bit,
// so every call makes JavaScript BigInts. Safari does not collect BigInts in time in a worker that
// holds a large shared memory (measured: a worker making BigInts beside a 2.7 GiB
// WebAssembly.Memory grows by about 700 MB a second; without the BigInts, or with a small memory,
// it stays flat), and the engine's threads read the clock millions of times a second, so the page
// grew by gigabytes a minute until Safari reloaded it (docs/safari.md).
//
// This wraps clock_gettime and the libc-internal __clock_gettime (the link has
// --wrap=clock_gettime and --wrap=__clock_gettime, see RecoilModule.cmake) to read the same clocks
// through Emscripten's imports that return a double: CLOCK_REALTIME from emscripten_date_now, the
// other WASI clocks (monotonic, process and thread time) from emscripten_get_now, as the runtime's
// clock_time_get does, so the times are the same. No engine source is touched.
#include <emscripten/emscripten.h>
#include <emscripten/html5.h>

#include <cerrno>
#include <cmath>
#include <ctime>

namespace {

constexpr long long NANOSECONDS_PER_SECOND = 1000000000;

// The clock's time in milliseconds as the runtime's clock_time_get reads it, or NAN for a clock
// that is not one of WASI's four.
double MillisecondsOf(clockid_t clock)
{
	switch (clock) {
		case CLOCK_REALTIME: return emscripten_date_now();
		case CLOCK_MONOTONIC:
		case CLOCK_PROCESS_CPUTIME_ID:
		case CLOCK_THREAD_CPUTIME_ID: return emscripten_get_now();
		default: return NAN;
	}
}

int ClockTime(clockid_t clock, struct timespec* time)
{
	const double milliseconds = MillisecondsOf(clock);
	if (std::isnan(milliseconds)) {
		errno = EINVAL;
		return -1;
	}
	const long long nanoseconds = std::llround(milliseconds * 1e6);
	time->tv_sec = nanoseconds / NANOSECONDS_PER_SECOND;
	time->tv_nsec = nanoseconds % NANOSECONDS_PER_SECOND;
	return 0;
}

} // namespace

extern "C" {

int __wrap_clock_gettime(clockid_t clock, struct timespec* time)
{
	return ClockTime(clock, time);
}

int __wrap___clock_gettime(clockid_t clock, struct timespec* time)
{
	return ClockTime(clock, time);
}

} // extern "C"
