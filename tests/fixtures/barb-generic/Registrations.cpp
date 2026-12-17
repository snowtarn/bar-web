#include "script/Registrations.h"
#include "angelscript/include/angelscript.h"

void Register(asIScriptEngine* engine)
{
	r = engine->RegisterObjectMethod("T", "int Get() const", asMETHOD(T, Get), asCALL_THISCALL); ASSERT(r >= 0);
	r = engine->RegisterObjectMethod("T", "float& opIndex(int)", asMETHODPR(T, operator[], (const int), float&), asCALL_THISCALL); ASSERT(r >= 0);
	r = engine->RegisterObjectMethod(base, "D@ opCast()", asFUNCTION((RefCast<Base, Derived>)), asCALL_CDECL_OBJLAST); ASSERT(r >= 0);
	r = engine->RegisterGlobalFunction("int AiMin(int, int)", asMETHODPR(CInitScript, Min<int>, (int, int) const, int), asCALL_THISCALL_ASGLOBAL, this); ASSERT(r >= 0);
	r = engine->RegisterObjectMethod("M", "dictionary@+ Get()", asMETHOD(S, Get), asCALL_THISCALL, 0, asOFFSET(M, script), true); ASSERT(r >= 0);
//	r = engine->RegisterObjectMethod("T", "int Old()", asMETHOD(T, Old), asCALL_THISCALL);
	int r = engine->SetMessageCallback(asMETHOD(CScriptManager, MessageCallback), this, asCALL_THISCALL); ASSERT(r >= 0);
}
