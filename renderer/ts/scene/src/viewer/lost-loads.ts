// Loads whose files could not be read for now (unread.ts), kept until retry() finds that files can
// be read again: one is tried first, the others once it was answered, so that a host out of reach is
// not asked for all of them time and again.

import { Unread } from "../models/unread.ts";

type Load = () => Promise<void>;

export class LostLoads {
  private lost: Load[] = [];
  private retrying = false;

  /** Runs `load`, and passes its failure on. One that is only for now is run again by retry(). */
  async run(load: Load): Promise<void> {
    try {
      await load();
    } catch (error) {
      if (error instanceof Unread) this.lost.push(load);
      throw error;
    }
  }

  /** To be called now and then, and when the connection is back. */
  async retry(): Promise<void> {
    const first = this.retrying ? undefined : this.lost.shift();
    if (!first) return;
    this.retrying = true;
    if (await this.answered(first)) await Promise.all(this.takeAll().map((l) => this.answered(l)));
    this.retrying = false;
  }

  private takeAll(): Load[] {
    const { lost } = this;
    this.lost = [];
    return lost;
  }

  // Whether the host had an answer for `load`, be it that there is no such file.
  private async answered(load: Load): Promise<boolean> {
    return this.run(load).then(
      () => true,
      (error) => !(error instanceof Unread),
    );
  }
}
