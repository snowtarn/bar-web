// The visitor's press that asks for a replay to be converted, as every page does it.

import { requestConversion } from "../shared/conversions.mjs";
import { track } from "../usage/track.mjs";
import { reasonOf } from "./conversion-texts.mjs";

export const ASKING = "Checking the replay…"; // the button's text meanwhile

function outcomeOf(answer) {
  if (answer.error) return reasonOf(answer);
  if (answer.state === "failed") return "tried";
  return answer.state === "ready" ? "ready" : "accepted";
}

/** The Worker's answer for replay `id` (shared/conversions.mjs), told to the usage statistics. */
export async function askConversion(path, id, options) {
  const answer = await requestConversion(path, id, options);
  track("convert", { result: outcomeOf(answer) });
  return answer;
}
