// Every content security policy violation of a page and of the workers it starts, their
// own workers included (the engine's threads), as DevTools reports them: a
// ContentSecurityPolicyIssue for each securitypolicyviolation event. A worker's violations
// reach neither the page's events nor the console Playwright shows, so each worker is
// attached to through the page's own DevTools session, recursively; DevTools reports the
// issues a target raised before it was attached when it is enabled there.
import type { CDPSession, Page } from "playwright-core";

interface PolicyIssue {
  violatedDirective: string;
  blockedURL?: string;
  contentSecurityPolicyViolationType: string;
  sourceCodeLocation?: { url: string };
}

interface Message {
  method?: string;
  params?: {
    sessionId?: string;
    message?: string;
    issue?: { code: string; details: { contentSecurityPolicyIssueDetails?: PolicyIssue } };
  };
}

type Send = (method: string, params?: object) => void;

const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: false };
const FORWARDED = ["Target.attachedToTarget", "Target.receivedMessageFromTarget"];

// What a violation that names no address blocked, by its kind.
const BLOCKED: Record<string, string> = {
  kInlineViolation: "inline code",
  kEvalViolation: "eval",
  kWasmEvalViolation: "WebAssembly compilation",
};

// A violation as a check's problem.
export function violationText(issue: PolicyIssue): string {
  const kind = issue.contentSecurityPolicyViolationType;
  const blocked = issue.blockedURL ?? BLOCKED[kind] ?? kind;
  const source = issue.sourceCodeLocation?.url;
  const where = source ? ` in ${source}` : "";
  return `content security policy: ${issue.violatedDirective} blocked ${blocked}${where}`;
}

export class PolicyViolations {
  readonly seen: string[] = [];
  private readonly children = new Map<string, Send>(); // a worker's session -> its sender
  private next = 1;

  // Starts collecting the violations of `page` and its workers.
  static async watch(page: Page): Promise<PolicyViolations> {
    const violations = new PolicyViolations();
    const cdp = await page.context().newCDPSession(page);
    const send: Send = (method, params) => void violations.sent(cdp, method, params);
    for (const method of [...FORWARDED, "Audits.issueAdded"])
      cdp.on(method as "Audits.issueAdded", (params) =>
        violations.handle({ method, params } as Message, send),
      );
    await cdp.send("Audits.enable");
    await cdp.send("Target.setAutoAttach", AUTO_ATTACH);
    return violations;
  }

  private async sent(cdp: CDPSession, method: string, params?: object) {
    await cdp.send(method as "Target.sendMessageToTarget", params as never).catch(() => {});
  }

  // One DevTools message of a target whose commands go through `send`.
  private handle(message: Message, send: Send) {
    const { method, params } = message;
    if (method === "Target.attachedToTarget" && params?.sessionId)
      this.attached(params.sessionId, send);
    else if (method === "Target.receivedMessageFromTarget" && params?.sessionId) {
      const child = this.children.get(params.sessionId);
      if (child && params.message) this.handle(JSON.parse(params.message), child);
    } else if (method === "Audits.issueAdded") {
      const details = params?.issue?.details.contentSecurityPolicyIssueDetails;
      if (params?.issue?.code === "ContentSecurityPolicyIssue" && details)
        this.seen.push(violationText(details));
    }
  }

  // A worker attached through its parent's `send`: its issues and its own workers asked for.
  private attached(sessionId: string, send: Send) {
    const child: Send = (method, params = {}) =>
      send("Target.sendMessageToTarget", {
        sessionId,
        message: JSON.stringify({ id: this.next++, method, params }),
      });
    this.children.set(sessionId, child);
    child("Audits.enable");
    child("Target.setAutoAttach", AUTO_ATTACH);
  }
}
