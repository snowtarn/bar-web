/* Test driver for the engine's rts/System/Platform/Wasm/StaticLibraries.c (a
 * new file of engine/versions/2026.09.03/recoil.patch), built natively.
 * Prints "<symbol address or 0>" for each (path, symbol) argument pair:
 * 1 = the stub of that name below, 0 = not found. */

#include "RecoilWasmStaticLibraries.h"

#include <stdio.h>
#include <string.h>

struct SAIInterfaceCallback;
struct SSkirmishAILibrary;

int initStatic(int interfaceId, const struct SAIInterfaceCallback* callback) { (void) interfaceId; (void) callback; return 0; }
int releaseStatic(void) { return 0; }
const struct SSkirmishAILibrary* loadSkirmishAILibrary(const char* shortName, const char* version) { (void) shortName; (void) version; return NULL; }
int unloadSkirmishAILibrary(const char* shortName, const char* version) { (void) shortName; (void) version; return 0; }
int unloadAllSkirmishAILibraries(void) { return 0; }
int handleEvent(int skirmishAIId, int topic, const void* data) { (void) skirmishAIId; (void) topic; (void) data; return 0; }

static const char* nameOf(const void* address)
{
	if (address == (void*) initStatic) return "initStatic";
	if (address == (void*) handleEvent) return "handleEvent";
	if (address == (void*) unloadAllSkirmishAILibraries) return "unloadAllSkirmishAILibraries";
	return address == NULL ? "none" : "other";
}

int main(int argc, char** argv)
{
	for (int i = 1; i + 1 < argc; i += 2) {
		const RecoilWasmStaticLibrary* lib = recoil_wasm_static_library(argv[i]);
		if (lib == NULL) {
			puts("no library");
			continue;
		}
		puts(nameOf(recoil_wasm_static_symbol(lib, argv[i + 1])));
	}
	return 0;
}
