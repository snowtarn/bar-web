// What the page says. Pure: a state of session.mjs to the lines that the view shows.

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Why this browser cannot record (device.mjs), or another tab does.
export const REFUSED = {
  phone: {
    title: "This needs a computer",
    text: "Recording a game takes more memory than a phone or tablet gives a page. Please open this page on a computer.",
  },
  memory64: {
    title: "This browser cannot record games",
    text: "It lacks 64-bit WebAssembly. A current Chrome, Edge or Firefox has it.",
  },
  memory: {
    title: "This computer has too little memory",
    text: "Recording a game takes 1 to 2 GB. The browser tells that this computer has less than 4 GB in all.",
  },
  isolated: {
    title: "This page cannot run the game here",
    text: "Your browser did not open it the way the game needs. Reloading the page may help.",
  },
  storage: {
    title: "There is no room for the game's files",
    text: "The browser refuses to store files, or has less than 2 GB free. A private window often refuses. Free some space or use a normal window.",
  },
  tab: {
    title: "Another tab is already at work",
    text: "One tab of this browser records at a time. Stop it there to start here.",
  },
};

// The reasons of STOPPED that another Start would only meet again.
export const FOR_GOOD = new Set(["blocked", "off"]);

// Why the work ended by itself, by the reason of next-step.mjs.
export const STOPPED = {
  memory: {
    title: "This computer ran out of memory",
    text: "The game went back to the queue. You can try again with other programs closed.",
  },
  storage: {
    title: "The browser ran out of room",
    text: "The recording did not fit on the disk. The game went back to the queue.",
  },
  failing: {
    title: "Three games in a row did not work out",
    text: "We stopped so that your computer does not work for nothing. You can try again later.",
  },
  blocked: {
    title: "This browser makes another recording than ours",
    text: "The test games must come out the same to the byte, and one did not. So we cannot use recordings from this browser. Thank you for trying.",
  },
  off: {
    title: "This browser is switched off for recording",
    text: "The owner of this site has switched it off. Write to us if you think that is wrong.",
  },
  tooMany: {
    title: "Too many new helpers today",
    text: "Please try again tomorrow.",
  },
  name: { title: "Please choose another name", text: "Or leave the name empty." },
  broken: {
    title: "Something is wrong on this page",
    text: "The site did not take what the page asked. Please reload the page or try again later.",
  },
};

const STAGES = {
  download: "Downloading the game's files",
  load: "Starting the game",
  record: "Recording",
  encode: "Packing the recording",
  upload: "Sending the recording",
};

export function timeText(seconds) {
  if (seconds === null) return "";
  if (seconds < 60) return "less than a minute left";
  return `about ${plural(Math.round(seconds / 60), "minute", "minutes")} left`;
}

export function stageText({ stage, share, bytes }) {
  if (bytes !== undefined) return `${STAGES[stage]}, ${Math.round(bytes / 1e6)} MB so far`;
  return share === undefined ? STAGES[stage] : `${STAGES[stage]}, ${Math.floor(share * 100)}%`;
}

export const gameText = ({ players, minutes }) =>
  `${plural(players, "player", "players")}, ${plural(Math.max(1, Math.round(minutes)), "minute", "minutes")} long`;

const WAITS = {
  waiting: "There is no game to record right now",
  closed: "Recording is paused for everyone",
  trouble: "The last try did not work out",
};

// `until` in ms, told as the time of day, which stays true while it is shown.
export const waitText = (state, until) => ({
  title: WAITS[state],
  text: `This page tries again at ${new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`,
});

export const finishedText = (count) =>
  count === 0
    ? "This browser has not finished a game yet."
    : `This browser has finished ${plural(count, "game", "games")}.`;

// The lines about everyone's work, from the status call.
export function totalsText({ open, contributed, working, waiting }) {
  if (!open) return ["Recording is paused for everyone at the moment."];
  return [
    `${plural(contributed, "replay", "replays")} on this site ${contributed === 1 ? "was" : "were"} recorded by visitors.`,
    `${plural(working, "browser is", "browsers are")} at work now, and ${plural(waiting, "game is", "games are")} waiting.`,
  ];
}
