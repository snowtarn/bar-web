// Where the recorder's bytes go. Engine-free and platform-neutral (POSIX file
// calls and zlib only), so that a native build can use it as the wasm build under Node
// does (there, Emscripten's NODERAWFS maps the calls to the real file system).
#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <span>
#include <string>

namespace Recorder {

class Sink {
public:
	virtual ~Sink() = default;
	// Writes all bytes; false once writing failed (nothing more is written then).
	virtual bool Write(std::span<const std::uint8_t> bytes) = 0;
	virtual std::string Error() const = 0;
};

// A file, created or truncated; null if it cannot be opened. A FIFO (a compressor in its
// own process reads it) gets a buffer of PIPE_BYTES where the system allows it.
constexpr std::size_t PIPE_BYTES = 1 << 20; // Linux's default limit (fs.pipe-max-size)
std::unique_ptr<Sink> OpenFileSink(const std::string& path);

// The same, gzip-compressed through zlib (level GZIP_LEVEL): a whole game's raw
// recording is tens of GB, and a pipe to a compressor does not work under
// Emscripten's NODERAWFS.
constexpr int GZIP_LEVEL = 1;
std::unique_ptr<Sink> OpenGzipSink(const std::string& path);

// `inner` written by a thread of its own: Write copies the bytes into a queue and returns,
// so that the caller (the simulation thread) does not wait for gzip. Write waits while
// QUEUE_BYTES are queued; a failed write shows in a later Write. Destroying it writes
// everything queued first.
constexpr std::size_t QUEUE_BYTES = 64 << 20;
std::unique_ptr<Sink> Threaded(std::unique_ptr<Sink> inner);

// A gzip sink on a thread of its own for a path ending in ".gz", else a plain file.
std::unique_ptr<Sink> OpenSink(const std::string& path);

} // namespace Recorder
