// Controller-owned process client. Model tools cannot choose service configuration.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { JsonLines, frame, parseServerFrame, emptyOutcome, type Outcome, type Request, type ApprovalNotice, type Decision } from "./protocol.js";
import { DEFAULT_POLICY, actionDigest, type PolicyOptions } from "./policy.js";
import type { RuntimeKind } from "./runtime.js";

export interface ClientOptions {
  base: string; policy?: PolicyOptions; fixtures?: Record<string, string>; runtime?: RuntimeKind;
  onApproval?: (notice: ApprovalNotice, signal: AbortSignal) => Promise<boolean>;
}
type Pending = { resolve: (result: Outcome) => void; detach: () => void; digest: string; approval: AbortController; };
export class BrokerClient {
  readonly process: ChildProcessWithoutNullStreams;
  runId = "";
  directory = "";
  private pending = new Map<string, Pending>();
  private finished = false;
  private closing: Promise<void> | undefined;
  private readonly exited: Promise<void>;
  private constructor(child: ChildProcessWithoutNullStreams) {
    this.process = child;
    this.exited = new Promise(resolve => child.once("close", () => {
      this.finished = true;
      for (const [id, job] of this.pending) {
        job.detach(); job.resolve({ ...emptyOutcome(id, "unknown", "SERVICE_DISCONNECTED"), mayHaveEffects: true });
      }
      this.pending.clear(); resolve();
    }));
  }
  static async start(options: ClientOptions): Promise<BrokerClient> {
    const child = spawn(process.execPath, [fileURLToPath(new URL("./service.js", import.meta.url)),
      options.base, JSON.stringify(options.policy ?? DEFAULT_POLICY), JSON.stringify(options.fixtures ?? {}), options.runtime ?? "shell"], {
      // No controller credentials pass to the service or worker environment.
      env: { PATH: "/usr/bin", LC_ALL: "C" }, stdio: ["pipe", "pipe", "pipe"],
    });
    const client = new BrokerClient(child);
    child.stdin.on("error", () => {});
    const lines = new JsonLines();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("SERVICE_STARTUP_TIMEOUT")); }, 15_000);
      const fail = (error: Error) => {
        clearTimeout(timer); child.kill("SIGTERM"); reject(error);
      };
      child.once("error", fail);
      child.once("close", () => { clearTimeout(timer); if (!client.runId) reject(new Error("SERVICE_CLOSED_BEFORE_READY")); });
      child.stderr.on("data", () => {}); // Consume bounded-by-trusted-code diagnostics without echoing task data.
      child.stdout.on("data", (chunk: Buffer) => {
        try {
          lines.push(chunk, value => {
            const message = parseServerFrame(value);
            switch (message.kind) {
              case "ready":
                if (client.runId) throw new Error("DUPLICATE_READY");
                clearTimeout(timer); client.runId = message.runId; client.directory = message.directory;
                resolve(client); break;
              case "result": {
                const job = client.pending.get(message.result.requestId);
                if (!job) throw new Error("UNEXPECTED_RESULT");
                client.pending.delete(message.result.requestId);
                job.detach(); job.resolve(message.result); break;
              }
              case "approval": {
                const job = client.pending.get(message.challenge.requestId);
                if (!job || job.digest !== message.challenge.digest || actionDigest(message.request) !== job.digest ||
                    message.challenge.runId !== client.runId || message.request.requestId !== message.challenge.requestId) throw new Error("APPROVAL_SUBSTITUTION");
                void (options.onApproval?.(message, job.approval.signal) ?? Promise.resolve(false)).then(allow => {
                  if (!job.approval.signal.aborted && !client.closing) client.decide({ challenge: message.challenge, allow: allow === true });
                }, () => { if (!job.approval.signal.aborted && !client.closing) client.decide({ challenge: message.challenge, allow: false }); });
                break;
              }
              case "fatal": fail(new Error(message.code)); break;
            }
          });
        } catch { fail(new Error("INVALID_SERVICE_RESPONSE")); }
      });
    });
  }
  request(operation: "read", args: { path: string }, signal?: AbortSignal): Promise<Outcome>;
  request(operation: "write", args: { path: string; content: string }, signal?: AbortSignal): Promise<Outcome>;
  request(operation: "exec", args: { command: string }, signal?: AbortSignal): Promise<Outcome>;
  request(operation: Request["operation"], args: Request["arguments"], signal?: AbortSignal): Promise<Outcome> {
    const request = { version: 1, runId: this.runId, requestId: randomUUID(), operation, arguments: args } as Request;
    return this.submit(request, signal);
  }
  submit(request: Request, signal?: AbortSignal): Promise<Outcome> {
    if (signal?.aborted) return Promise.resolve(emptyOutcome(request.requestId, "cancelled", "ABORTED_BEFORE_DISPATCH"));
    if (this.finished) return Promise.resolve({ ...emptyOutcome(request.requestId, "unknown", "SERVICE_DISCONNECTED"), mayHaveEffects: true });
    if (this.pending.has(request.requestId)) throw new Error("REQUEST_ALREADY_PENDING");
    const serialized = frame({ kind: "call", request });
    return new Promise(resolve => {
      const approval = new AbortController();
      const cancel = () => { approval.abort(); this.process.stdin.write(frame({ kind: "cancel", requestId: request.requestId })); };
      this.pending.set(request.requestId, { resolve, digest: actionDigest(request), approval,
        detach: () => { approval.abort(); signal?.removeEventListener("abort", cancel); } });
      this.process.stdin.write(serialized);
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
    });
  }
  decide(decision: Decision): void {
    if (!this.finished && !this.closing) this.process.stdin.write(frame({ kind: "decision", decision }));
  }
  async close(): Promise<void> {
    if (!this.closing) {
      if (!this.finished) this.process.stdin.end(frame({ kind: "close" }));
      this.closing = this.exited;
    }
    await this.closing;
  }
}
