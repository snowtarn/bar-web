/** The exit code of a command whose engine run does not reproduce the replay. */
export const DESYNC_CODE = 4;
/** The exit code for a recording made elsewhere that is none of the replay. */
export const UNFIT_CODE = 6;

/** An expected failure of a command: its message is printed, without a stack, and the
 * command exits with `code`. */
export class ExitError extends Error {
  readonly code: number;

  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}
