// The time in a share link (t=12:34, 1:02:05, or seconds) as the frame it names.

const PER_SECOND = 30;

export function parseTime(text) {
  if (!text || !/^\d+(:\d{1,2}){0,2}$/.test(text)) return null;
  const seconds = text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  return seconds * PER_SECOND;
}
