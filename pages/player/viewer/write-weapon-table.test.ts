import assert from "node:assert/strict";
import { test } from "node:test";
import { tableModule, weaponEntries } from "./write-weapon-table.ts";

const weapon = (name: string, ...fields: string[]) =>
  `\t\t\t${name} = {\n${fields.map((f) => `\t\t\t\t${f},\n`).join("")}\t\t\t},\n`;
const unit = (...weapons: string[]) => `\t\tweapondefs = {\n${weapons.join("")}\t\t},\n`;

test("a missile's effect and smoke are read, by the name the game gives the weapon", () => {
  const text = unit(
    weapon("Rocket", 'cegtag = "NUKETRAIL"', "smoketrail = true", 'weapontype = "MissileLauncher"'),
  );
  assert.deepEqual(weaponEntries("armsilo", text), [["armsilo_rocket", ["nuketrail", 1]]]);
});

test("a weapon that names neither has none", () => {
  const text = unit(weapon("gun", 'weapontype = "Cannon"'));
  assert.deepEqual(weaponEntries("armstump", text), [["armstump_gun", ["", 0]]]);
});

test("lasers are left out", () => {
  const text = unit(weapon("laser", 'cegtag = "railgun"', 'weapontype = "LaserCannon"'));
  assert.deepEqual(weaponEntries("armflash", text), []);
});

test("the module names the commit and has one line a weapon", () => {
  const text = tableModule([["armsub_torpedo", ["torpedotrail-small", 0]]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}armsub_torpedo: \["torpedotrail-small", 0\],$/m);
});
