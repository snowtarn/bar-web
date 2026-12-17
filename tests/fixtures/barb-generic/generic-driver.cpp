// Test driver for BARb's src/circuit/script/ScriptGeneric.h (a new file of
// engine/barb/2026.09.03/barb.patch), built natively with AS_MAX_PORTABILITY so that
// AngelScript accepts the generic calling convention only. Registers one
// function per calling convention BARb uses, runs the script given as the
// first argument, and prints what it printed, or the failure.

#include "angelscript/include/angelscript.h"
#include "angelscript/add_on/scriptstdstring/scriptstdstring.h"
#include "script/ScriptGeneric.h"

#include <cstdint>
#include <cstdio>
#include <string>

namespace {

struct Vec {
	float x, y, z;
	Vec operator+(const Vec& o) const { return {x + o.x, y + o.y, z + o.z}; }
	Vec operator+(float f) const { return {x + f, y + f, z + f}; }
	float& operator[](int i) { return i == 0 ? x : i == 1 ? y : z; }
};

Vec Scaled(float f, const Vec& v) { return {f * v.x, f * v.y, f * v.z}; }  // OBJLAST
float Sum(const Vec& v) { return v.x + v.y + v.z; }                         // OBJFIRST
void ConstructVec(float x, float y, float z, Vec* self) { new (self) Vec{x, y, z}; }
Vec Half(const Vec v) { return {v.x / 2, v.y / 2, v.z / 2}; }               // CDECL, by value

enum class Kind : int { A = 1, B = 7 };

struct Named {
	virtual ~Named() = default;
	std::string name = "unit";
};

struct Counted {
	int count = 0;
	int Add(int n) { return count += n; }
};

// A class whose second base is not at offset 0: its inherited method needs an
// adjusted `this`.
struct Unit : Named, Counted {
	int refs = 1;
	void AddRef() { ++refs; }
	void Release() { --refs; }
	Kind GetKind() const { return Kind::B; }
	bool IsKind(Kind k) const { return k == Kind::B; }
	const std::string& GetName() const { return name; }
	std::uint64_t Big(std::uint64_t v) const { return v * 3; }
	Unit* Self() { return this; }
};

// A registered type whose method is its part's (a composite registration).
struct Part {
	int value = 4;
	int Get(int add) const { return value + add; }
};

struct Owner {
	Part* part;
	void AddRef() {}
	void Release() {}
};

struct Host {
	std::string out;
	void Print(const std::string& s) { out += s + "\n"; }
	int Min(int a, int b) const { return a < b ? a : b; }
	float Min(float a, float b) const { return a < b ? a : b; }
};

float Twice(float f) { return 2 * f; }
int Twice(int i) { return 2 * i; }

Unit unit;
Part part;
Owner owner{&part};
Host host;

void Check(int r, const char* what)
{
	if (r < 0) {
		std::printf("register failed: %s (%d)\n", what, r);
		std::exit(1);
	}
}

void RegisterVec(asIScriptEngine* e)
{
	Check(e->RegisterObjectType("Vec", sizeof(Vec), asOBJ_VALUE | asOBJ_POD | asGetTypeTraits<Vec>() | asOBJ_APP_CLASS_ALLFLOATS), "Vec");
	Check(e->RegisterObjectProperty("Vec", "float x", asOFFSET(Vec, x)), "x");
	Check(e->RegisterObjectBehaviour("Vec", asBEHAVE_CONSTRUCT, "void f(float, float, float)", CIRCUIT_AS_FUNCTION(ConstructVec, asCALL_CDECL_OBJLAST)), "ctor");
	Check(e->RegisterObjectMethod("Vec", "Vec opAdd(const Vec& in) const", CIRCUIT_AS_METHODPR(Vec, operator+, (const Vec&) const, Vec, asCALL_THISCALL)), "opAdd");
	Check(e->RegisterObjectMethod("Vec", "Vec opAdd(float) const", CIRCUIT_AS_METHODPR(Vec, operator+, (float) const, Vec, asCALL_THISCALL)), "opAdd f");
	Check(e->RegisterObjectMethod("Vec", "float& opIndex(int)", CIRCUIT_AS_METHOD(Vec, operator[], asCALL_THISCALL)), "opIndex");
	Check(e->RegisterObjectMethod("Vec", "Vec opMul_r(float) const", CIRCUIT_AS_FUNCTION(Scaled, asCALL_CDECL_OBJLAST)), "opMul_r");
	Check(e->RegisterObjectMethod("Vec", "float Sum() const", CIRCUIT_AS_FUNCTION(Sum, asCALL_CDECL_OBJFIRST)), "Sum");
	Check(e->RegisterGlobalFunction("Vec Half(const Vec)", CIRCUIT_AS_FUNCTION(Half, asCALL_CDECL)), "Half");
}

void RegisterUnit(asIScriptEngine* e)
{
	Check(e->RegisterEnum("Kind"), "Kind");
	Check(e->RegisterEnumValue("Kind", "B", static_cast<int>(Kind::B)), "Kind B");
	Check(e->RegisterObjectType("Unit", 0, asOBJ_REF), "Unit");
	Check(e->RegisterObjectBehaviour("Unit", asBEHAVE_ADDREF, "void f()", CIRCUIT_AS_METHOD(Unit, AddRef, asCALL_THISCALL)), "addref");
	Check(e->RegisterObjectBehaviour("Unit", asBEHAVE_RELEASE, "void f()", CIRCUIT_AS_METHOD(Unit, Release, asCALL_THISCALL)), "release");
	Check(e->RegisterObjectMethod("Unit", "int Add(int)", CIRCUIT_AS_METHOD(Unit, Add, asCALL_THISCALL)), "Add");
	Check(e->RegisterObjectMethod("Unit", "Kind GetKind() const", CIRCUIT_AS_METHOD(Unit, GetKind, asCALL_THISCALL)), "GetKind");
	Check(e->RegisterObjectMethod("Unit", "bool IsKind(Kind) const", CIRCUIT_AS_METHOD(Unit, IsKind, asCALL_THISCALL)), "IsKind");
	Check(e->RegisterObjectMethod("Unit", "const string& GetName() const", CIRCUIT_AS_METHOD(Unit, GetName, asCALL_THISCALL)), "GetName");
	Check(e->RegisterObjectMethod("Unit", "uint64 Big(uint64) const", CIRCUIT_AS_METHOD(Unit, Big, asCALL_THISCALL)), "Big");
	Check(e->RegisterObjectMethod("Unit", "Unit@ Self()", CIRCUIT_AS_METHOD(Unit, Self, asCALL_THISCALL)), "Self");
	Check(e->RegisterGlobalProperty("Unit unit", &unit), "unit");
}

void RegisterOwner(asIScriptEngine* e)
{
	Check(e->RegisterObjectType("Owner", 0, asOBJ_REF), "Owner");
	Check(e->RegisterObjectBehaviour("Owner", asBEHAVE_ADDREF, "void f()", CIRCUIT_AS_METHOD(Owner, AddRef, asCALL_THISCALL)), "owner addref");
	Check(e->RegisterObjectBehaviour("Owner", asBEHAVE_RELEASE, "void f()", CIRCUIT_AS_METHOD(Owner, Release, asCALL_THISCALL)), "owner release");
	Check(e->RegisterObjectMethod("Owner", "int Get(int) const", CIRCUIT_AS_COMPOSITE(Part, Get, Owner, part)), "composite");
	Check(e->RegisterGlobalProperty("Owner owner", &owner), "owner");
}

void RegisterHost(asIScriptEngine* e)
{
	Check(e->RegisterGlobalFunction("void Print(const string& in)", CIRCUIT_AS_METHOD(Host, Print, asCALL_THISCALL_ASGLOBAL), &host), "Print");
	Check(e->RegisterGlobalFunction("int Min(int, int)", CIRCUIT_AS_METHODPR(Host, Min, (int, int) const, int, asCALL_THISCALL_ASGLOBAL), &host), "Min i");
	Check(e->RegisterGlobalFunction("float Min(float, float)", CIRCUIT_AS_METHODPR(Host, Min, (float, float) const, float, asCALL_THISCALL_ASGLOBAL), &host), "Min f");
	Check(e->RegisterGlobalFunction("float Twice(float)", CIRCUIT_AS_FUNCTIONPR(Twice, (float), float, asCALL_CDECL)), "Twice f");
	Check(e->RegisterGlobalFunction("int Twice(int)", CIRCUIT_AS_FUNCTIONPR(Twice, (int), int, asCALL_CDECL)), "Twice i");
}

std::string ReadFile(const char* path)
{
	std::string text;
	if (FILE* f = std::fopen(path, "rb")) {
		char buf[4096];
		for (size_t n; (n = std::fread(buf, 1, sizeof(buf), f)) > 0;)
			text.append(buf, n);
		std::fclose(f);
	}
	return text;
}

void Message(const asSMessageInfo* msg, void*)
{
	std::printf("script: %d:%d %s\n", msg->row, msg->col, msg->message);
}

int Run(asIScriptEngine* e, const std::string& code)
{
	asIScriptModule* mod = e->GetModule("test", asGM_ALWAYS_CREATE);
	mod->AddScriptSection("test", code.c_str(), code.size());
	if (mod->Build() < 0) {
		std::puts("build failed");
		return 1;
	}
	asIScriptContext* ctx = e->CreateContext();
	ctx->Prepare(mod->GetFunctionByDecl("void main()"));
	const int r = ctx->Execute();
	if (r != asEXECUTION_FINISHED)
		std::printf("execution failed: %d %s\n", r, r == asEXECUTION_EXCEPTION ? ctx->GetExceptionString() : "");
	ctx->Release();
	std::fputs(host.out.c_str(), stdout);
	return r == asEXECUTION_FINISHED ? 0 : 1;
}

} // namespace

int main(int argc, char** argv)
{
	if (argc != 2) {
		std::puts("usage: generic-driver <script>");
		return 2;
	}
	asIScriptEngine* e = asCreateScriptEngine();
	Check(e->SetMessageCallback(asFUNCTION(Message), nullptr, asCALL_CDECL), "message callback");
	RegisterStdString(e);
	RegisterVec(e);
	RegisterUnit(e);
	RegisterOwner(e);
	RegisterHost(e);
	const int status = Run(e, ReadFile(argv[1]));
	e->ShutDownAndRelease();
	return status;
}
