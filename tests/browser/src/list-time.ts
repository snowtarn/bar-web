// The battle list's game time (spectate-page.mjs, clock in live-status.mjs) read back: "12:03" or
// "1:02:03" in seconds; NaN when the text is not a time (an unknown age is shown empty).
export function listSeconds(text: string): number {
  if (!/^\d+(:\d\d){1,2}$/.test(text.trim())) return Number.NaN;
  return text
    .trim()
    .split(":")
    .reduce((total, part) => total * 60 + Number(part), 0);
}
