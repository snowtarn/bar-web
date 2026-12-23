/** The exit code of a command whose engine run does not reproduce the replay. */
export const DESYNC_CODE = 4;

/** An expected failure of a command: its message is printed, without a stack, and the
 * command exits with `code`. */
export class ExitError extends Error {
  readonly code: number;

  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}
