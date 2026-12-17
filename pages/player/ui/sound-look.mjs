// The sound button's look: speaker, crossed-out speaker, or a warning saying why nothing is heard.
// `sound` is {muted, silent, problem} from player/sound/mount-sound.mjs.
import { PROBLEM_TEXT } from "../sound/sound-health.mjs";

export function soundLook(sound) {
  if (sound.problem)
    return { icon: "muted", title: PROBLEM_TEXT[sound.problem], on: false, problem: true };
  if (sound.muted) return { icon: "muted", title: "Sound is off (tap for on)", on: false };
  if (sound.silent) return { icon: "muted", title: "Sound starts with your first tap", on: false };
  return { icon: "sound", title: "Sound is on (tap for off)", on: true };
}
