// Whether a BAR widget took each of the page's numbered press and wheel lines (lua/input.lua).
// Wire format: the statistics' first line, "P <number> <1 taken, 0 not> ...", oldest first.
// An answer resolves to true, false, or null when it was lost.

export function parseAnswers(text) {
  const end = text.indexOf("\n");
  const words = (end < 0 ? text : text.slice(0, end)).split(" ");
  if (words[0] !== "P") return [];
  const answers = [];
  for (let i = 1; i + 1 < words.length; i += 2)
    answers.push([Number(words[i]), words[i + 1] === "1"]);
  return answers;
}

export function createAnswers() {
  let next = 1;
  const waiting = new Map(); // number -> resolve
  const settle = (number, taken) => {
    waiting.get(number)?.(taken);
    waiting.delete(number);
  };
  return {
    ask() {
      const number = next++;
      const answer = new Promise((resolve) => waiting.set(number, resolve));
      return { number, answer };
    },
    // LuaUI answers in order, so numbers older than the oldest answer are lost.
    take(text) {
      const answers = parseAnswers(text);
      if (answers.length === 0) return;
      const oldest = answers[0][0];
      for (const number of waiting.keys()) if (number < oldest) settle(number, null);
      for (const [number, taken] of answers) settle(number, taken);
    },
    forget: (number) => waiting.delete(number),
    waiting: () => waiting.size,
  };
}
