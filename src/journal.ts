// Single-writer fsynced intent/outcome log, outside all worker mounts.
import { open, type FileHandle } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import type { Request, Outcome } from "./protocol.js";
import { actionDigest } from "./policy.js";

export async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, "r");
  try { await directory.sync(); } finally { await directory.close(); }
}
export async function writeDurableDocument(path: string, value: unknown): Promise<void> {
  const file = await open(path, "wx", 0o600);
  try { await file.writeFile(JSON.stringify(value, null, 2) + "\n"); await file.sync(); }
  finally { await file.close(); }
  await syncDirectory(dirname(path));
}

export class Journal {
  private constructor(private readonly file: FileHandle, readonly runId: string) {}
  private tail: Promise<void> = Promise.resolve();
  static async create(path: string, runId: string): Promise<Journal> {
    const file = await open(path, "wx", 0o600);
    try {
      await file.sync();
      await syncDirectory(dirname(path));
      return new Journal(file, runId);
    } catch (error) { await file.close(); throw error; }
  }
  record(request: Request, state: string, result?: Outcome, approval?: { challengeId: string; expiresAt: number }): Promise<void> {
    const row = {
      version: 1, runId: this.runId, requestId: request.requestId,
      operation: request.operation, actionDigest: actionDigest(request),
      policyVersion: 1, state, time: new Date().toISOString(),
      ...(approval ? { approval } : {}),
      ...(result ? {
        code: result.code, exitCode: result.exitCode, mayHaveEffects: result.mayHaveEffects,
        outputBytes: Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr),
        outputDigest: createHash("sha256").update(JSON.stringify([result.stdout, result.stderr])).digest("hex"),
      } : {}),
    };
    const append = this.tail.then(async () => {
      await this.file.writeFile(JSON.stringify(row) + "\n");
      await this.file.sync();
    });
    this.tail = append.catch(() => {});
    return append;
  }
  async close(): Promise<void> { await this.tail; await this.file.close(); }
}
