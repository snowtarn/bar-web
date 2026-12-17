// A small test runner for the engine module's engine-free code (scripts/engine-unit-tests.sh):
// TEST(name) { ... } registers a test, CHECK(condition) and CHECK_EQ(actual, expected) record a
// failure with its line and go on.
#pragma once

#include <functional>
#include <iostream>
#include <string>
#include <vector>

namespace Check {

struct Test {
	std::string name;
	std::function<void()> body;
};

std::vector<Test>& Tests();
void Fail(const char* file, int line, const std::string& what);

struct Register {
	Register(const char* name, std::function<void()> body) { Tests().push_back({name, std::move(body)}); }
};

} // namespace Check

#define CHECK_CONCAT_(a, b) a##b
#define CHECK_CONCAT(a, b) CHECK_CONCAT_(a, b)
#define TEST(name) \
	static void CHECK_CONCAT(test_, __LINE__)(); \
	static const Check::Register CHECK_CONCAT(register_, __LINE__)(name, CHECK_CONCAT(test_, __LINE__)); \
	static void CHECK_CONCAT(test_, __LINE__)()
#define CHECK(condition) \
	do { \
		if (!(condition)) \
			Check::Fail(__FILE__, __LINE__, #condition); \
	} while (false)
#define CHECK_EQ(actual, expected) \
	do { \
		const auto& a_ = (actual); \
		const auto& e_ = (expected); \
		if (!(a_ == e_)) \
			Check::Fail(__FILE__, __LINE__, #actual " == " #expected); \
	} while (false)
