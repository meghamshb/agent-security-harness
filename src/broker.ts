// Per-run authority and serialized effects; only the service process constructs this object.
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { DEFAULT_POLICY, RunPolicy, actionDigest, normalize, workspacePath, type PolicyOptions } from "./policy.js";
import { parseRequest, emptyOutcome, type Request, type Outcome, type Challenge, type Decision, type ApprovalNotice } from "./protocol.js";
import { Journal, syncDirectory, writeDurableDocument } from "./journal.js";
import { stageRuntime, type RuntimeKind } from "./runtime.js";
import { Approvals } from "./approval.js";
import { execute, verifySandbox, type SandboxConfig } from "./sandbox.js";

interface Entry { digest: string; abort: AbortController; promise: Promise<Outcome>; }
export class Broker {
  private tail: Promise<void> = Promise.resolve();
  private entries = new Map<string, Entry>();
  private closed = false;
  private poisoned = false;
  private readonly approvals = new Approvals();
  onApproval: ((notice: ApprovalNotice) => void) | undefined;
  private constructor(
    readonly directory: string, readonly policy: RunPolicy,
    readonly sandbox: SandboxConfig, readonly journal: Journal,
  ) {}
  static async create(base: string, options: PolicyOptions = { ...DEFAULT_POLICY }, fixtures: Record<string, string> = {}, runtimeKind: RuntimeKind = "shell"): Promise<Broker> {
    if (process.platform !== "linux") throw new Error("UNSUPPORTED_PLATFORM");
    await mkdir(base, { recursive: true, mode: 0o700 });
    const directory = await mkdtemp(join(resolve(base), "run-"));
    try {
      // Persist directory names as well as later file contents before allowing task effects.
      for (let path = directory; ; path = dirname(path)) {
        await syncDirectory(path);
        if (path === dirname(path)) break;
      }
      const runId = randomUUID();
      const policy = new RunPolicy(runId, options);
      const workspace = join(directory, "workspace");
      await mkdir(workspace, { mode: 0o700 });
      // Intake accepts text records only, never a caller-supplied filesystem tree.
      for (const [path, content] of Object.entries(fixtures)) {
        workspacePath(path);
        const target = join(workspace, path);
        await mkdir(dirname(target), { recursive: true, mode: 0o700 });
        await writeFile(target, content, { flag: "wx", mode: 0o600 });
      }
      const runtime = await stageRuntime(directory, runtimeKind);
      await writeDurableDocument(join(directory, "run.json"), {
        version: 1, runId, policy: policy.options, workspace,
        runtimeManifest: "runtime-manifest.json", started: new Date().toISOString(),
        runtimeKind, nodeVersion: runtimeKind === "node" ? process.version : null,
      });
      const sandbox: SandboxConfig = { runtime, workspace, mode: policy.options.mode };
      await verifySandbox(sandbox);
      const journal = await Journal.create(join(directory, "journal.jsonl"), runId);
      return new Broker(directory, policy, sandbox, journal);
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }
  submit(value: unknown): Promise<Outcome> {
    let request: Request;
    try { request = parseRequest(value); }
    catch { return Promise.resolve(emptyOutcome("invalid", "denied", "INVALID_REQUEST")); }
    let invalid = false;
    try { request = normalize(request); }
    catch {
      // Preserve correlation and audit a structurally valid request with invalid scope.
      request = structuredClone(request);
      invalid = true;
    }
    const digest = actionDigest(request);
    const prior = this.entries.get(request.requestId);
    if (prior) return prior.digest === digest ? prior.promise :
      Promise.resolve(emptyOutcome(request.requestId, "denied", "REQUEST_ID_CONFLICT"));
    const abort = new AbortController();
    const promise = this.prepare(request, abort.signal, invalid);
    this.entries.set(request.requestId, { digest, abort, promise });
    return promise;
  }
  cancel(requestId: string): void { this.entries.get(requestId)?.abort.abort(); }
  decide(decision: Decision): boolean { return this.approvals.decide(decision); }
  private async prepare(request: Request, signal: AbortSignal, invalid: boolean): Promise<Outcome> {
    let refusal: string | undefined;
    let challenge: Challenge | undefined;
    try {
      if (invalid) throw new Error("INVALID_REQUEST");
      if (this.closed) throw new Error("RUN_CLOSED");
      this.policy.check(request);
      if (this.policy.options.approval === "ask" && request.operation !== "read") {
        const ticket = this.approvals.prepare(request,
          Math.min(this.policy.options.approvalTimeoutMs ?? 30_000, this.policy.remainingMs()), signal);
        challenge = ticket.challenge;
        try {
          await this.journal.record(request, "approval_requested", undefined, { challengeId: challenge.id, expiresAt: challenge.expiresAt });
        } catch { this.approvals.revoke(challenge.id); return this.poison(request, false); }
        if (this.approvals.pending(challenge.id)) {
          if (this.onApproval) this.onApproval({ challenge, request });
          else this.approvals.revoke(challenge.id, "APPROVAL_CHANNEL_UNAVAILABLE");
        }
        refusal = await ticket.decision;
      }
    } catch (error) { refusal = error instanceof Error ? error.message : "DENIED"; }
    const task = this.tail.then(() => this.perform(request, signal, refusal, challenge));
    this.tail = task.then(() => {}, () => {});
    try { return await task; } finally { if (challenge) this.approvals.revoke(challenge.id); }
  }
  private async perform(request: Request, signal: AbortSignal, refusal: string | undefined, challenge: Challenge | undefined): Promise<Outcome> {
    if (this.poisoned) return emptyOutcome(request.requestId, "unknown", "RUN_POISONED");
    try {
      if (refusal) throw new Error(refusal);
      if (this.closed) throw new Error("RUN_CLOSED");
      if (signal.aborted) throw new Error("ABORTED_BEFORE_DISPATCH");
      this.policy.check(request);
      if (this.policy.options.approval === "ask" && request.operation !== "read") {
        if (!challenge) throw new Error("APPROVAL_REQUIRED");
        this.approvals.consume(request, challenge);
      }
      this.policy.reserve(request);
    } catch (error) { refusal = error instanceof Error ? error.message : "DENIED"; }
    if (refusal) {
      const result = emptyOutcome(request.requestId, "denied", refusal);
      try { await this.journal.record(request, "denied", result); } catch { return this.poison(request, false); }
      return result;
    }
    try {
      if (challenge) await this.journal.record(request, "approval_consumed", undefined, { challengeId: challenge.id, expiresAt: challenge.expiresAt });
      await this.journal.record(request, "reserved");
      if (signal.aborted) {
        const result = emptyOutcome(request.requestId, "cancelled", "ABORTED_BEFORE_DISPATCH");
        await this.journal.record(request, "cancelled", result);
        return result;
      }
      await this.journal.record(request, "started");
    } catch { return this.poison(request, false); }
    let result: Outcome;
    try {
      const remaining = this.policy.remainingMs();
      result = remaining <= 0 ? emptyOutcome(request.requestId, "cancelled", "RUN_EXPIRED") :
        await execute(this.sandbox, request, signal, Math.min(this.policy.options.commandTimeoutMs, remaining));
    } catch {
      result = emptyOutcome(request.requestId, "failed", "SANDBOX_UNAVAILABLE");
      this.closed = true;
    }
    try { await this.journal.record(request, result.state, result); }
    catch { return this.poison(request, result.mayHaveEffects); }
    return result;
  }
  private poison(request: Request, mayHaveEffects: boolean): Outcome {
    this.poisoned = true; this.closed = true;
    for (const entry of this.entries.values()) entry.abort.abort();
    return { ...emptyOutcome(request.requestId, "unknown", "JOURNAL_UNAVAILABLE"), mayHaveEffects };
  }
  async close(): Promise<void> {
    this.closed = true;
    this.approvals.close();
    for (const entry of this.entries.values()) entry.abort.abort();
    await Promise.allSettled([...this.entries.values()].map(entry => entry.promise));
    await this.tail;
    await this.journal.close();
  }
}
