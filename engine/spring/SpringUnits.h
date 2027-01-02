// The render interface's reads of units, named after the Lua API: each function reads what the Lua
// function of its name reads, for a reader with full view (the render interface sees every unit as
// an allied spectator does: no decoys, no hidden damage), and returns only the values the render
// interface uses, in plain types. Where it differs, its comment says how. A function given an id
// with no unit is not called: callers check Spring::ValidUnitID first. Engine-free declarations;
// engine/recoil/spring/SpringUnits.cpp reads the engine.
#pragma once

#include "SpringValues.h"

#include <optional>
#include <vector>

namespace Spring {

// Spring.GetAllUnits(), for a reader with full view: every unit, in the unit handler's order.
std::vector<int> GetAllUnits();

// Spring.ValidUnitID(unitID).
bool ValidUnitID(int unitID);

// Spring.GetUnitDefID(unitID).
int GetUnitDefID(int unitID);

// Spring.GetUnitTeam(unitID).
int GetUnitTeam(int unitID);

// Spring.GetUnitPosition(unitID): the base position.
Float3 GetUnitPosition(int unitID);

// Spring.GetUnitAllyTeam(unitID).
int GetUnitAllyTeam(int unitID);

// Spring.GetUnitVectors(unitID): front, up, right.
struct UnitVectors {
	Float3 front;
	Float3 up;
	Float3 right;
};
UnitVectors GetUnitVectors(int unitID);

// Spring.GetUnitIsBeingBuilt(unitID).
struct UnitIsBeingBuilt {
	bool beingBuilt;
	float buildProgress;
};
UnitIsBeingBuilt GetUnitIsBeingBuilt(int unitID);

// Spring.GetUnitStates(unitID).active.
bool GetUnitIsActive(int unitID);

// Spring.GetUnitHealth(unitID), for an ally: health, maxHealth, paralyzeDamage, captureProgress,
// buildProgress.
struct UnitHealth {
	float health;
	float maxHealth;
	float paralyzeDamage;
	float captureProgress;
	float buildProgress;
};
UnitHealth GetUnitHealth(int unitID);

// Spring.GetUnitShieldState and GetUnitWeaponState, for BAR's shield and slow reload bars.
struct UnitBars {
	int shieldPercent = 0;
	int reloadFrom = 0;
	int reloadUntil = 0;
};
UnitBars GetUnitBars(int unitID, int frame);

// Spring.GetUnitExperience(unitID): experience, its first value.
float GetUnitExperience(int unitID);

// Spring.GetUnitResources(unitID): metalMake, metalUse, energyMake, energyUse.
struct UnitResources {
	float metalMake;
	float metalUse;
	float energyMake;
	float energyUse;
};
UnitResources GetUnitResources(int unitID);

// Spring.GetUnitIsBuilding(unitID): the unit a builder or factory is building; empty for none.
std::optional<int> GetUnitIsBuilding(int unitID);

// Spring.GetUnitIsStunned(unitID): stunned or being built, stunned, being built.
struct UnitIsStunned {
	bool stunnedOrBeingBuilt;
	bool stunned;
	bool beingBuilt;
};
UnitIsStunned GetUnitIsStunned(int unitID);

// Spring.GetUnitIsCloaked(unitID).
bool GetUnitIsCloaked(int unitID);

// A command of a queue as Spring.GetUnitCommands gives it: id, options (as the engine codes them,
// Lua's options.coded) and params.
struct Command {
	int id;
	unsigned char options;
	std::vector<float> params;
};

// Spring.GetUnitCommands(unitID, count): a factory's are the orders its new units get (its rally
// orders), any other unit's its own queue. Spring.GetUnitCommandCount(unitID) counts them.
std::vector<Command> GetUnitCommands(int unitID, int count);
int GetUnitCommandCount(int unitID);

// Spring.GetFactoryCommands(unitID, count): a factory's build queue. Spring.GetFactoryCommandCount
// counts it; empty for a unit that is no factory (Lua returns nothing then).
std::vector<Command> GetFactoryCommands(int unitID, int count);
std::optional<int> GetFactoryCommandCount(int unitID);

// A builder's or factory's target, as Spring.GetUnitPosition(id, true) (its middle) and
// Spring.GetUnitRadius give a unit's, or Spring.GetFeaturePosition(id, true) and GetFeatureRadius a
// feature's.
struct WorkTarget {
	int id;
	bool isUnit;
	bool beingBuilt; // a unit's (Spring.GetUnitIsBeingBuilt)
	Float3 midPos;
	float radius;
};

// A terraform's centre and radius: no Lua counterpart.
struct Terraform {
	Float3 center;
	float radius;
};

// No single Lua counterpart: everything Spring.GetUnitWorkerTask chooses from, for a builder or a
// factory, plus Spring.GetUnitInBuildStance. Lua picks the build target, then capture, resurrect,
// reclaim and terraform; the render interface picks in its own order (RenderInterfaceBuilders.cpp).
// A factory has only `build`.
struct BuilderTargets {
	bool isFactory;
	bool inBuildStance;
	std::optional<WorkTarget> build;
	std::optional<WorkTarget> reclaim;
	std::optional<WorkTarget> resurrect;
	std::optional<WorkTarget> capture;
	std::optional<Terraform> terraform; // its own, or that of the builder it helps
};
BuilderTargets GetUnitBuilderTargets(int unitID);

// Spring.GetUnitNanoPieces(unitID), 0-based (Lua's are 1-based): the pieces a builder's or factory's
// nano piece cache has learnt, never asking the script (which would draw a synced random number).
std::vector<int> GetUnitNanoPieces(int unitID);

// Game.maxUnits: unit ids run below it.
int GetMaxUnits();

} // namespace Spring
