// Replaces secrets (the account's name and password, script passwords) in text bound for logs,
// also in the form a server may echo them back: letters and digits only.

export class Scrubber {
  readonly #secrets: string[] = [];

  constructor(secrets: string[] = []) {
    for (const secret of secrets) this.add(secret);
  }

  add(secret: string): void {
    if (secret.length === 0) return;
    this.#secrets.push(secret);
    const plain = secret.replace(/[^A-Za-z0-9]/g, "");
    if (plain !== secret && plain.length >= 4) this.#secrets.push(plain);
    this.#secrets.sort((a, b) => b.length - a.length);
  }

  scrub(text: string): string {
    return this.#secrets.reduce((out, secret) => out.replaceAll(secret, "<redacted>"), text);
  }
}
