// Drops engine log lines that say nothing about the game. The engine here has no sound system,
// so it warns "could not load sound" per unit and weapon sound; the page resolves those names
// itself, so the warnings are replaced by one line.

const UNLOADED_SOUND = /\[LoadSoundFile\] could not load sound "[^"]*" from \{Unit,Weapon\}Def/;

export class EngineLogFilter {
  constructor() {
    this.soundWarnings = 0;
  }

  accept(line) {
    if (!UNLOADED_SOUND.test(line)) return line;
    this.soundWarnings++;
    return this.soundWarnings === 1
      ? '[page] the engine has no sound system: sound names of unit and weapon definitions are resolved by the page, and the engine\'s "could not load sound" warnings are left out'
      : null;
  }
}
