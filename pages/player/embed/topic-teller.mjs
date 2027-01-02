// Tells the page around the topics it asked for, each when it has changed.

const TELL_MS = 250;

export class TopicTeller {
  /** `read`: what each topic says now, as {<topic>: () => fields}, null while it is not known. */
  constructor(read, say) {
    Object.assign(this, { read, say, topics: new Map() });
  }

  /** Exactly these from now on, each of them at once. */
  follow(names) {
    const known = names.filter((name) => Object.hasOwn(this.read, name));
    this.topics = new Map(known.map((name) => [name, null]));
    this.tell();
  }

  tell() {
    for (const [topic, before] of this.topics) this.#tellTopic(topic, before);
  }

  #tellTopic(topic, before) {
    const state = this.read[topic]();
    const text = JSON.stringify(state);
    if (state === null || text === before) return;
    this.topics.set(topic, text);
    this.say(topic, state);
  }

  start(every = setInterval) {
    every(() => this.tell(), TELL_MS);
  }
}
