#include "Check.h"

namespace Check {

namespace {
int failures = 0;
} // namespace

std::vector<Test>& Tests()
{
	static std::vector<Test> tests;
	return tests;
}

void Fail(const char* file, int line, const std::string& what)
{
	++failures;
	std::cerr << file << ":" << line << ": failed: " << what << "\n";
}

} // namespace Check

int main()
{
	for (const Check::Test& test: Check::Tests()) {
		const int before = Check::failures;
		test.body();
		if (Check::failures != before)
			std::cerr << "FAIL " << test.name << "\n";
	}
	std::cout << Check::Tests().size() << " tests, " << Check::failures << " failures\n";
	return Check::failures == 0 ? 0 : 1;
}
