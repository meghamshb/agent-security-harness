import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { BrokerClient, type ClientOptions } from "../src/client.js";

export async function withClient<T>(fn: (client: BrokerClient, base: string) => Promise<T>, overrides: Omit<ClientOptions, "base"> = {}): Promise<T> {
  const base = await mkdtemp(join(tmpdir(), "harness-test-"));
  let client: BrokerClient | undefined;
  try { client = await BrokerClient.start({ ...overrides, base }); return await fn(client, base); }
  finally { await client?.close(); await rm(base, { recursive: true, force: true }); }
}
export async function until(check: () => Promise<boolean>, timeout = 3000): Promise<void> {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) { if (await check()) return; await delay(20); }
  throw new Error("CONDITION_TIMEOUT");
}
export async function descendants(pid: number): Promise<number[]> {
  // This Cloud kernel omits task/<tid>/children. Inspect PPid from proc stat instead.
  const parents = new Map<number, number>();
  const entries = (await readdir("/proc")).filter(entry => /^\d+$/.test(entry));
  // Read a bounded batch concurrently: on long-lived test hosts a sequential /proc scan
  // can itself exceed the observation deadline before newly started children are sampled.
  for (let offset = 0; offset < entries.length; offset += 64) {
    await Promise.all(entries.slice(offset, offset + 64).map(async entry => {
      const stat = await readFile("/proc/" + entry + "/stat", "utf8").catch(() => "");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const parent = Number(fields[1]);
      if (Number.isSafeInteger(parent)) parents.set(Number(entry), parent);
    }));
  }
  const found: number[] = [];
  const queue = [pid];
  for (let index = 0; index < queue.length; index++) {
    const parent = queue[index]!;
    const children = [...parents].filter(([, ppid]) => ppid === parent).map(([child]) => child);
    found.push(...children);
    queue.push(...children);
  }
  return found;
}
export async function stopped(pids: number[]): Promise<boolean> {
  for (const pid of pids) {
    const status = await readFile("/proc/" + pid + "/status", "utf8").catch(() => "");
    if (status && !/State:\s+Z/.test(status)) return false;
  }
  return true;
}
