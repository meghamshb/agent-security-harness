// Only the foreground controlling terminal can answer live action approvals.
import { openSync } from "node:fs";
import { ReadStream, WriteStream } from "node:tty";
import { createInterface } from "node:readline/promises";
import type { ApprovalNotice } from "./protocol.js";

export function escaped(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    character => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));
}
export function openTrustedTerminal() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return undefined;
  let input: ReadStream;
  let output: WriteStream;
  try { input = new ReadStream(openSync("/dev/tty", "r")); } catch {
    return undefined;
  }
  try { output = new WriteStream(openSync("/dev/tty", "w")); } catch {
    input.destroy(); return undefined;
  }
  const terminal = createInterface({ input, output, terminal: false });
  const closed = new AbortController();
  let disposed = false;
  input.on("error", () => closed.abort()); output.on("error", () => closed.abort());
  return {
    write(value: unknown) { output.write(escaped(value) + "\n"); },
    question(message: string, signal: AbortSignal) {
      return terminal.question(message, { signal: AbortSignal.any([signal, closed.signal]) });
    },
    close() {
      if (disposed) return;
      disposed = true;
      closed.abort(); terminal.close(); input.destroy(); output.destroy();
    },
  };
}
export function terminalApprover() {
  const tty = openTrustedTerminal();
  if (!tty) return { approve: async (_notice: ApprovalNotice, _signal: AbortSignal) => false, close() {} };
  let queue = Promise.resolve();
  return {
    approve(notice: ApprovalNotice, signal: AbortSignal): Promise<boolean> {
      const task = queue.then(async () => {
        const remaining = notice.challenge.expiresAt - Date.now();
        if (signal.aborted || remaining <= 0) return false;
        const combined = AbortSignal.any([signal, AbortSignal.timeout(Math.ceil(remaining))]);
        tty.write({ message: "Approve ONE confined action. Network stays disabled.", ...notice });
        try { return (await tty.question("Type yes to approve this exact action: ", combined)) === "yes" && !combined.aborted; }
        catch { return false; }
      });
      queue = task.then(() => {}, () => {});
      return task;
    },
    close() { tty.close(); },
  };
}
