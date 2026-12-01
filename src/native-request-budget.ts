// Shared reservation before forwarding provider requests. No inferred financial/output-token ceiling.
import { NATIVE_PLAN_LIMITS } from "./native-research-plan.js";

export type NativeBudgetReason = "REQUEST_LIMIT" | "DEADLINE" | "CANCELLED";
async function bounded<T>(job: Promise<T>, signal: AbortSignal): Promise<T> {
  let detach = () => {};
  try { return await Promise.race([job, new Promise<never>((_, reject) => {
    const abort = () => reject(new Error("NATIVE_BATCH_STOPPED"));
    signal.addEventListener("abort", abort, { once: true }); detach = () => signal.removeEventListener("abort", abort);
    if (signal.aborted) abort();
  })]); } finally { detach(); }
}
export class NativeRequestBudget {
  readonly signal: AbortSignal;
  readonly dispatch: typeof fetch;
  private readonly controller = new AbortController();
  private readonly timer: NodeJS.Timeout;
  private readonly detach: () => void;
  private readonly deadline: number;
  private closed = false;
  private used = 0;
  private forwarded = 0;
  private rejected = 0;
  private failure: NativeBudgetReason | null = null;
  private readonly requestLimit: number;
  private readonly duration: number;
  get limit() { return this.requestLimit; }
  get timeoutMs() { return this.duration; }
  /** Absolute monotonic boundary, shared with tool execution so setup pauses cannot extend it. */
  get deadlineMs() { return this.deadline; }
  constructor(options: { transport: typeof fetch; maxRequests: number; timeoutMs: number; deadlineMs?: number; signal?: AbortSignal }) {
    const transport = options.transport, parent = options.signal;
    const absolute = options.deadlineMs;
    this.requestLimit = options.maxRequests; this.duration = options.timeoutMs;
    if (typeof transport !== "function" || !Number.isSafeInteger(this.limit) || this.limit < 1 || this.limit > NATIVE_PLAN_LIMITS.totalRequests ||
      !Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > NATIVE_PLAN_LIMITS.overallTimeoutMs ||
      (absolute !== undefined && (!Number.isFinite(absolute) || absolute < 0))) throw new Error("INVALID_NATIVE_BATCH_BUDGET");
    this.deadline = Math.min(performance.now() + this.timeoutMs, absolute ?? Infinity); this.signal = this.controller.signal;
    this.timer = setTimeout(() => this.stop("DEADLINE"), Math.max(0, this.deadline - performance.now()));
    const cancel = () => this.stop("CANCELLED");
    parent?.addEventListener("abort", cancel, { once: true }); this.detach = () => parent?.removeEventListener("abort", cancel);
    if (parent?.aborted) cancel();
    this.dispatch = async (input, init) => {
      if (!this.checkpoint()) throw new Error("NATIVE_BATCH_STOPPED");
      // Let Request implement fetch's Request/init signal precedence, including null overrides.
      // Forward that detached request, so caller mutation cannot change headers/body after validation.
      const request = new Request(input, init);
      const signal = AbortSignal.any([this.signal, request.signal]);
      signal.throwIfAborted();
      if (!this.checkpoint()) throw new Error("NATIVE_BATCH_STOPPED");
      if (this.used >= this.limit) { this.rejected++; this.stop("REQUEST_LIMIT"); throw new Error("NATIVE_BATCH_STOPPED"); }
      // The native provider validates endpoint/body/tool schema before calling this transport.
      // Reserve synchronously; no concurrent caller can overshoot the shared allowance.
      this.used++;
      let disposed = false;
      const dispose = (response: Response) => { if (!disposed) { disposed = true; void response.body?.cancel().catch(() => {}); } };
      const pending = Promise.resolve().then(() => {
        if (!this.checkpoint()) throw new Error("NATIVE_BATCH_STOPPED");
        signal.throwIfAborted(); this.forwarded++; return transport(request, { signal });
      });
      // Also own late-body disposal if a transport ignores abort after our bounded wait ends.
      void pending.then(response => { this.checkpoint(); if (signal.aborted || this.closed) dispose(response); }, () => {});
      const response = await bounded(pending, signal);
      if (!this.checkpoint() || signal.aborted) { dispose(response); throw new Error("NATIVE_BATCH_STOPPED"); }
      return response;
    };
  }
  checkpoint() { if (!this.closed && performance.now() >= this.deadline) this.stop("DEADLINE"); return !this.closed && !this.signal.aborted; }
  stop(reason: NativeBudgetReason) { if (!this.closed && !this.failure) { this.failure = reason; this.controller.abort(); } }
  snapshot() { this.checkpoint(); return { requestReservations: this.used, providerDispatches: this.forwarded, limitDenials: this.rejected, limit: this.limit, timeoutMs: this.timeoutMs, stopReason: this.failure }; }
  close() { if (this.closed) return; this.closed = true; clearTimeout(this.timer); this.detach(); this.controller.abort(); }
}
