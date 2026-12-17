// The sequence locks of the render interface: one writer, any number of readers
// that check the sequence before and after copying. Shared by the block's writers.
#pragma once

#include <atomic>
#include <cstdint>
#include <cstring>

namespace RenderInterface {

template <class T> T LoadAcquire(T& field) { return std::atomic_ref<T>(field).load(std::memory_order_acquire); }
template <class T> T LoadRelaxed(T& field) { return std::atomic_ref<T>(field).load(std::memory_order_relaxed); }
template <class T> void StoreRelease(T& field, T value) { std::atomic_ref<T>(field).store(value, std::memory_order_release); }
template <class T> void StoreRelaxed(T& field, T value) { std::atomic_ref<T>(field).store(value, std::memory_order_relaxed); }

// Opens a sequence-locked write: the sequence becomes odd before any data changes.
inline void BeginWrite(std::uint32_t& sequence)
{
	StoreRelaxed(sequence, LoadRelaxed(sequence) + 1);
	std::atomic_thread_fence(std::memory_order_release);
}

// Closes it: even again, after all data is written.
inline void EndWrite(std::uint32_t& sequence)
{
	StoreRelease(sequence, LoadRelaxed(sequence) + 1);
}

// Announces a write: `field` (a count readers check after copying) takes
// `value` before any of the data it guards changes.
inline void Announce(std::uint32_t& field, std::uint32_t value)
{
	StoreRelaxed(field, value);
	std::atomic_thread_fence(std::memory_order_release);
}

template <class T> std::uint32_t* WordsOf(T& record)
{
	static_assert(sizeof(T) % 4 == 0);
	return reinterpret_cast<std::uint32_t*>(&record);
}

// Stores every word of `value` but the first (the sequence) into `to`.
template <class T> void StoreBody(T& to, const T& value)
{
	std::uint32_t words[sizeof(T) / 4];
	std::memcpy(words, &value, sizeof(T));
	std::uint32_t* out = WordsOf(to);
	for (std::size_t i = 1; i < sizeof(T) / 4; ++i)
		StoreRelaxed(out[i], words[i]);
}

} // namespace RenderInterface
