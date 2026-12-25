// What tells a file that could not be read for now (the connection is gone, the host is out of
// reach) from one that will never come: only the first is worth asking for again.

export class Unread extends Error {
  constructor(cause: unknown) {
    super(String(cause));
  }

  override toString(): string {
    return this.message;
  }
}

const isMissing = (error: unknown) => (error as { missing?: boolean } | null)?.missing === true;

/** read()'s answer; its failure as Unread, but as it is when it says that the host has no such file (`missing`). */
export async function orUnread<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    throw isMissing(error) ? error : new Unread(error);
  }
}
