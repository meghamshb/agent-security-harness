// Build a sealed runtime from fixed trusted binaries; no worker paths are read.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdir, copyFile, chmod, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeDurableDocument } from "./journal.js";

const exec = promisify(execFile);
const BINARIES = ["/usr/bin/bash", "/usr/bin/cat", "/usr/bin/env", "/usr/bin/sleep"] as const;
export type RuntimeKind = "shell" | "node";
export interface Runtime { root: string; hashes: Readonly<Record<string, string>>; }
export async function stageRuntime(directory: string, kind: RuntimeKind = "shell"): Promise<Runtime> {
  if (kind !== "shell" && kind !== "node") throw new Error("INVALID_RUNTIME");
  const root = join(directory, "rootfs");
  await mkdir(root, { mode: 0o700 });
  const binaries = new Map<string, string>(BINARIES.map(path => [path, path]));
  if (kind === "node") binaries.set(process.execPath, "/usr/bin/node");
  const paths = new Map(binaries);
  for (const binary of binaries.keys()) {
    const { stdout } = await exec("/usr/bin/ldd", [binary], { env: { PATH: "/usr/bin", LC_ALL: "C" }, timeout: 5000 });
    for (const match of stdout.matchAll(/(?:=>\s+)?(\/[^\s()]+)/g)) paths.set(match[1]!, match[1]!);
    if (stdout.includes("not found")) throw new Error("RUNTIME_LIBRARY_MISSING");
  }
  const hashes: Record<string, string> = {};
  for (const [path, guest] of paths) {
    const target = join(root, guest);
    await mkdir(dirname(target), { recursive: true, mode: 0o755 });
    await copyFile(await realpath(path), target);
    await chmod(target, 0o555);
    hashes[guest] = createHash("sha256").update(await readFile(target)).digest("hex");
  }
  for (const path of ["workspace", "proc", "dev", "tmp", "trusted"]) await mkdir(join(root, path), { mode: 0o755 });
  const helpers = {
    "read.sh": 'set -eu\ncd /workspace\nexec /usr/bin/cat -- "$1"\n',
    "write.sh": 'set -eu\ncd /workspace\nexec /usr/bin/cat > "$1"\n',
  };
  for (const [name, content] of Object.entries(helpers)) {
    const path = "/trusted/" + name;
    await writeFile(join(root, path), content, { mode: 0o444 });
    hashes[path] = createHash("sha256").update(content).digest("hex");
  }
  await writeDurableDocument(join(directory, "runtime-manifest.json"), hashes);
  return { root: await realpath(root), hashes: Object.freeze(hashes) };
}
