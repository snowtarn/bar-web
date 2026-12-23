// A small scenario file shaped like BAR's scenario002.lua, for tests.

export const SCENARIO_FILE = `local scenariodata = {
	scenarioid = "demo", version = "1.0", title = "Demo", summary = [[A summary.]],
	mapfilename = "BarR 1.1",
	defaultdifficulty = "Normal",
	difficulties = { { name = "Easy", playerhandicap = 50, enemyhandicap = -50 },
	                 { name = "Normal", playerhandicap = 0, enemyhandicap = 5 } },
	allowedsides = { "Armada", "Cortex", "Random" },
	unitlimits = { corvp = 0, armvp = 2 },
	scenariooptions = { myoption = "dostuff", scenarioid = "demo" },
	startscript = [[ [Game]
{
	[team0] { Side = __PLAYERSIDE__; Handicap = __PLAYERHANDICAP__; }
	[team1] { Handicap = __ENEMYHANDICAP__; }
	[modoptions] { scenariooptions = __SCENARIOOPTIONS__; }
	[player0] { Name = __PLAYERNAME__;; }
	mapname = __MAPNAME__;
	gametype = __BARVERSION__;
	NumRestrictions=__NUMRESTRICTIONS__;
	[RESTRICT] { __RESTRICTEDUNITS__ }
}
	]],
}
return scenariodata`;
