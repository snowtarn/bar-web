// What the page around says before the interface is there waits for it, in its order.

/** A command that cannot be obeyed: the page is told the message as an error. */
export class Refused extends Error {
  // Known by its name: the commands may be another bundle's, with a class of its own.
  name = "Refused";
}

/** `names`: the messages that are commands. `arrived(commands)`: {<name>: (message) => ...} from now on. */
export function commandQueue(names, say) {
  let arrived;
  const commands = new Promise((resolve) => {
    arrived = resolve;
  });
  const obey = async (message) => {
    try {
      await (await commands)[message.type]?.(message);
    } catch (error) {
      if (error?.name !== "Refused") throw error;
      say("error", { kind: "message", text: error.message.slice(0, 200) });
    }
  };
  return { on: Object.fromEntries(names.map((name) => [name, obey])), arrived };
}
