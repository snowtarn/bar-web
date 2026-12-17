// A DevTools protocol conversation with one target (the page or one of its
// workers): calls by method with parameters, each answered by its own id.
// The older Target.attachToTarget with messages sent to the target, which
// works through Playwright's session for workers too.
import type { Session } from "./heap-usage.ts";

export interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
}

const ANSWER_MS = 120_000;

interface Waiting {
  resolve: (result: Record<string, unknown>) => void;
  reject: (error: Error) => void;
}

export class TargetChannel {
  readonly info: TargetInfo;
  private readonly session: Session;
  private readonly sessionId: string;
  private nextId = 1;
  private readonly waiting = new Map<number, Waiting>();

  private constructor(session: Session, sessionId: string, info: TargetInfo) {
    this.session = session;
    this.sessionId = sessionId;
    this.info = info;
    session.on("Target.receivedMessageFromTarget", (m) => this.receive(m));
  }

  static async attach(session: Session, info: TargetInfo): Promise<TargetChannel> {
    const { sessionId } = (await session.send("Target.attachToTarget", {
      targetId: info.targetId,
      flatten: false,
    })) as { sessionId: string };
    return new TargetChannel(session, sessionId, info);
  }

  call<T = Record<string, unknown>>(method: string, params: object = {}): Promise<T> {
    const id = this.nextId++;
    const answer = new Promise<Record<string, unknown>>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      setTimeout(
        () => reject(new Error(`${method} in ${this.info.url}: no answer`)),
        ANSWER_MS,
      ).unref();
    });
    this.session
      .send("Target.sendMessageToTarget", {
        sessionId: this.sessionId,
        message: JSON.stringify({ id, method, params }),
      })
      .catch((error) => this.waiting.get(id)?.reject(error));
    return answer as Promise<T>;
  }

  async detach(): Promise<void> {
    await this.session.send("Target.detachFromTarget", { sessionId: this.sessionId });
  }

  private receive(m: { sessionId: string; message: string }): void {
    if (m.sessionId !== this.sessionId) return;
    const message = JSON.parse(m.message);
    const waiting = this.waiting.get(message.id);
    if (!waiting) return;
    this.waiting.delete(message.id);
    if (message.error) waiting.reject(new Error(`${message.error.message}`));
    else waiting.resolve(message.result ?? {});
  }
}
