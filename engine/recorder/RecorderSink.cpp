#include "RecorderSink.h"

#include <algorithm>
#include <cerrno>
#include <condition_variable>
#include <cstring>
#include <deque>
#include <mutex>
#include <thread>
#include <vector>

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include <zlib.h>

namespace Recorder {

namespace {

constexpr useconds_t WAIT_US = 200;

// Whether fd is a pipe or FIFO.
bool IsPipe(int fd)
{
	struct stat info {};
	return ::fstat(fd, &info) == 0 && S_ISFIFO(info.st_mode);
}

// A FIFO's buffer made PIPE_BYTES large where the system allows it (Linux), so that a
// frame of an 8v8 (up to about 300 KB) goes into the pipe at once and the simulation
// thread does not wait for the compressor reading it in 64 KB steps.
void EnlargePipe(int fd)
{
#ifdef F_SETPIPE_SZ
	if (IsPipe(fd))
		::fcntl(fd, F_SETPIPE_SZ, static_cast<int>(PIPE_BYTES));
#else
	(void)fd;
#endif
}

class FileSink final : public Sink {
public:
	explicit FileSink(int fd)
		: fd(fd)
	{
	}

	~FileSink() override
	{
		if (fd >= 0)
			::close(fd);
	}

	bool Write(std::span<const std::uint8_t> bytes) override
	{
		std::size_t done = 0;
		while (fd >= 0 && done < bytes.size()) {
			const ssize_t n = ::write(fd, bytes.data() + done, bytes.size() - done);
			if (n < 0 && (errno == EAGAIN || errno == EINTR)) {
				::usleep(WAIT_US); // a full pipe: wait for its reader
				continue;
			}
			if (n <= 0) {
				error = std::strerror(errno);
				::close(fd);
				fd = -1;
				return false;
			}
			done += static_cast<std::size_t>(n);
		}
		return fd >= 0;
	}

	std::string Error() const override { return error; }

private:
	int fd;
	std::string error;
};

class GzipSink final : public Sink {
public:
	explicit GzipSink(gzFile file)
		: file(file)
	{
	}

	~GzipSink() override
	{
		if (file != nullptr)
			gzclose(file);
	}

	bool Write(std::span<const std::uint8_t> bytes) override
	{
		std::size_t done = 0;
		while (file != nullptr && done < bytes.size()) {
			const auto n = static_cast<unsigned>(std::min<std::size_t>(bytes.size() - done, 1u << 30));
			if (gzwrite(file, bytes.data() + done, n) != static_cast<int>(n)) {
				int code = 0;
				error = gzerror(file, &code);
				gzclose(file);
				file = nullptr;
				return false;
			}
			done += n;
		}
		return file != nullptr;
	}

	std::string Error() const override { return error; }

private:
	gzFile file;
	std::string error;
};

class ThreadedSink final : public Sink {
public:
	explicit ThreadedSink(std::unique_ptr<Sink> inner)
		: inner(std::move(inner))
		, writer([this] { Run(); })
	{
	}

	~ThreadedSink() override
	{
		{
			const std::lock_guard lock(mutex);
			closing = true;
		}
		changed.notify_all();
		writer.join();
	}

	bool Write(std::span<const std::uint8_t> bytes) override
	{
		std::unique_lock lock(mutex);
		changed.wait(lock, [&] { return failed || queue.empty() || queued + bytes.size() <= QUEUE_BYTES; });
		if (failed)
			return false;
		queue.emplace_back(bytes.begin(), bytes.end());
		queued += bytes.size();
		changed.notify_all();
		return true;
	}

	std::string Error() const override
	{
		const std::lock_guard lock(mutex);
		return error;
	}

private:
	// The writer thread: the queue's bytes into the inner sink, in order, until closed.
	void Run()
	{
		std::unique_lock lock(mutex);
		while (true) {
			changed.wait(lock, [&] { return closing || !queue.empty(); });
			if (queue.empty())
				return;
			const std::vector<std::uint8_t> bytes = std::move(queue.front());
			queue.pop_front();
			lock.unlock();
			const bool written = !failed && inner->Write(bytes);
			lock.lock();
			queued -= bytes.size();
			if (!written && !failed) {
				failed = true;
				error = inner->Error();
			}
			changed.notify_all();
		}
	}

	std::unique_ptr<Sink> inner;
	mutable std::mutex mutex;
	std::condition_variable changed;
	std::deque<std::vector<std::uint8_t>> queue;
	std::size_t queued = 0;
	bool closing = false;
	bool failed = false; // set by the writer thread only
	std::string error;
	std::thread writer; // last: started once everything it uses is made
};

} // namespace

std::unique_ptr<Sink> Threaded(std::unique_ptr<Sink> inner)
{
	if (!inner)
		return nullptr;
	return std::make_unique<ThreadedSink>(std::move(inner));
}

std::unique_ptr<Sink> OpenGzipSink(const std::string& path)
{
	const std::string mode = "wb" + std::to_string(GZIP_LEVEL);
	gzFile file = gzopen(path.c_str(), mode.c_str());
	if (file == nullptr)
		return nullptr;
	return std::make_unique<GzipSink>(file);
}

std::unique_ptr<Sink> OpenSink(const std::string& path)
{
	const bool gzip = path.size() > 3 && path.compare(path.size() - 3, 3, ".gz") == 0;
	return gzip ? Threaded(OpenGzipSink(path)) : OpenFileSink(path);
}

std::unique_ptr<Sink> OpenFileSink(const std::string& path)
{
	const int fd = ::open(path.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
	if (fd < 0)
		return nullptr;
	EnlargePipe(fd);
	return std::make_unique<FileSink>(fd);
}

} // namespace Recorder
