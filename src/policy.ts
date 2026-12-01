// Fixed per-run authority; model requests never modify this state.
import { createHash } from "node:crypto";
import type { Request } from "./protocol.js";

export interface PolicyOptions {
  mode: "read-only" | "read-write";
  maxCalls: number;
  commandTimeoutMs: number;
  runTimeoutMs: number;
  approval?: "none" | "ask";
  approvalTimeoutMs?: number;
}
export const DEFAULT_POLICY: Readonly<PolicyOptions> = Object.freeze({
  mode: "read-write", maxCalls: 20, commandTimeoutMs: 30_000, runTimeoutMs: 120_000,
});
export function validatePolicy(value: PolicyOptions): Readonly<PolicyOptions> {
  if (value.mode !== "read-only" && value.mode !== "read-write") throw new Error("INVALID_POLICY");
  for (const n of [value.maxCalls, value.commandTimeoutMs, value.runTimeoutMs]) {
    if (!Number.isSafeInteger(n) || n <= 0 || n > 2_147_483_647) throw new Error("INVALID_POLICY");
  }
  if (value.approval !== undefined && value.approval !== "none" && value.approval !== "ask") throw new Error("INVALID_POLICY");
  if (value.approvalTimeoutMs !== undefined && (!Number.isSafeInteger(value.approvalTimeoutMs) || value.approvalTimeoutMs < 1 || value.approvalTimeoutMs > 30_000)) throw new Error("INVALID_POLICY");
  return Object.freeze({ ...value });
}
export function workspacePath(value: string): string {
  if (value.includes("\\") || value.includes("\0") || value.startsWith("/") ||
      value.split("/").some(part => part === "" || part === "." || part === "..")) throw new Error("PATH_OUTSIDE_SCOPE");
  return value;
}
export function normalize(request: Request): Request {
  if (request.operation !== "exec") {
    workspacePath(request.arguments.path);
  } else if (request.arguments.command.includes("\0")) {
    throw new Error("INVALID_COMMAND");
  }
  // Detach parsed input from callers/hooks before storing or dispatching it.
  const args = Object.freeze({ ...request.arguments });
  return Object.freeze({ ...request, arguments: args }) as Request;
}
export function actionDigest(request: Request): string {
  const args = request.operation === "read" ? [request.arguments.path] :
    request.operation === "write" ? [request.arguments.path, request.arguments.content] : [request.arguments.command];
  return createHash("sha256").update(JSON.stringify([request.version, request.runId, request.operation, args])).digest("hex");
}
export class RunPolicy {
  readonly options: Readonly<PolicyOptions>;
  private used = 0;
  private readonly began = performance.now();
  constructor(readonly runId: string, options: PolicyOptions) { this.options = validatePolicy(options); }
  remainingMs(): number { return Math.max(0, this.options.runTimeoutMs - (performance.now() - this.began)); }
  check(request: Request): void {
    if (request.runId !== this.runId) throw new Error("STALE_RUN");
    if (this.remainingMs() <= 0) throw new Error("RUN_EXPIRED");
    if (request.operation === "write" && this.options.mode === "read-only") throw new Error("READ_ONLY");
    if (this.used >= this.options.maxCalls) throw new Error("BUDGET_EXHAUSTED");
  }
  reserve(request: Request): void {
    this.check(request);
    this.used++;
  }
}
