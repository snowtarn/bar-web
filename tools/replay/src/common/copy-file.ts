// Copies a file by its contents. Node's own copyFile also gives the copy the original's owner,
// and a service whose system calls are limited (systemd's SystemCallFilter=~@privileged) is
// killed for that without a word, whoever the owner is.
import { createReadStream, createWriteStream, readFileSync, writeFileSync } from "node:fs";
import { pipeline } from "node:stream/promises";

/** Copies `from` to `to`, over what is there. */
export const copyFile = (from: string, to: string): Promise<void> =>
  pipeline(createReadStream(from), createWriteStream(to));

/** The same at once, for a small file: it is read whole. */
export const copyFileSync = (from: string, to: string): void =>
  writeFileSync(to, readFileSync(from));
