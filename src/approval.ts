// One-shot approvals bound to immutable final requests. No policy expansion.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { actionDigest } from "./policy.js";
import type { Challenge, Decision, Request } from "./protocol.js";

export interface Ticket {
  challenge: Readonly<Challenge>;
  decision: Promise<string | undefined>;
}
interface Entry {
  challenge: Readonly<Challenge>; deadline: number; allowed: boolean;
  settle: (reason?: string) => void; cleanup: () => void;
}
export class Approvals {
  private entries = new Map<string, Entry>();
  prepare(request: Request, timeoutMs: number, signal: AbortSignal): Ticket {
    if (this.entries.size >= 4) throw new Error("TOO_MANY_APPROVALS");
    if (Buffer.byteLength(JSON.stringify(request.arguments)) > 8192) throw new Error("APPROVAL_PREVIEW_TOO_LARGE");
    const challenge: Readonly<Challenge> = Object.freeze({
      id: randomUUID(), runId: request.runId, requestId: request.requestId,
      digest: actionDigest(request), policyVersion: 1, expiresAt: Date.now() + timeoutMs,
    });
    let settle!: (reason?: string) => void;
    const decision = new Promise<string | undefined>(resolve => { settle = resolve; });
    const abort = () => this.revoke(challenge.id, "APPROVAL_CANCELLED");
    const timer = setTimeout(() => this.revoke(challenge.id, "APPROVAL_EXPIRED"), Math.max(1, timeoutMs));
    this.entries.set(challenge.id, { challenge, deadline: performance.now() + timeoutMs, allowed: false, settle,
      cleanup: () => { clearTimeout(timer); signal.removeEventListener("abort", abort); } });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    return { challenge, decision };
  }
  pending(id: string): boolean { return this.entries.has(id); }
  decide(decision: Decision): boolean {
    const entry = this.entries.get(decision.challenge.id);
    if (!entry || entry.allowed || !isDeepStrictEqual(entry.challenge, decision.challenge) ||
        performance.now() >= entry.deadline) return false;
    if (!decision.allow) this.revoke(entry.challenge.id, "APPROVAL_DENIED");
    else { entry.allowed = true; entry.settle(); }
    return true;
  }
  consume(request: Request, challenge: Challenge): void {
    const entry = this.entries.get(challenge.id);
    if (!entry || !entry.allowed || performance.now() >= entry.deadline ||
        !isDeepStrictEqual(entry.challenge, challenge) ||
        request.runId !== challenge.runId || request.requestId !== challenge.requestId ||
        actionDigest(request) !== challenge.digest) throw new Error("APPROVAL_INVALID_OR_EXPIRED");
    this.entries.delete(challenge.id); entry.cleanup();
  }
  revoke(id: string, reason = "APPROVAL_REVOKED"): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id); entry.cleanup(); entry.settle(reason);
  }
  close(): void { for (const id of this.entries.keys()) this.revoke(id); }
}
