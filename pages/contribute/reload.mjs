// The site records with a newer page than this one: reload, at most once an hour, and go on
// working afterwards. The visitor pressed Start already.

const GOING = "bar-web.contribute-going"; // in the tab's storage: for the next load only
const RELOADED = "contribute-reloaded";
const HOUR = 3600;

// Answers the seconds to wait: after that it may reload again.
export function reloadOrWait({
  remember,
  stored,
  tab,
  now = Date.now(),
  reload = () => location.reload(),
}) {
  const since = (now - Number(stored(RELOADED))) / 1000;
  if (since < HOUR) return Math.ceil(HOUR - since);
  remember(RELOADED, now);
  tab.setItem(GOING, "1");
  reload();
  return HOUR;
}

export function startedByReload({ tab }) {
  const going = tab.getItem(GOING) !== null;
  tab.removeItem(GOING);
  return going;
}
