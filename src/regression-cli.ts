import { open, constants } from "node:fs/promises";
import { join } from "node:path";
import { minimizeRuleDemo } from "./reduction-lab.js";
import { createRegressionBundle, parseRegressionBundle, runRegression } from "./regression-bundle.js";
import { writeDurableDocument } from "./journal.js";
import { escaped } from "./terminal-approval.js";

async function readBundle(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error("BUNDLE_NOT_REGULAR");
    const bytes = Buffer.alloc(262145); let length = 0;
    while (length < bytes.length) {
      const result = await file.read(bytes, length, bytes.length - length, length); if (!result.bytesRead) break; length += result.bytesRead;
    }
    if (length > 262144) throw new Error("BUNDLE_TOO_LARGE");
    return parseRegressionBundle(JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length))));
  } finally { await file.close(); }
}
const args = process.argv.slice(2), demo = args.length === 1 && args[0] === "--demo", replay = args.length === 2 && args[0] === "--replay";
if (!demo && !replay) {
  process.stderr.write("Usage: node dist/src/regression-cli.js --demo | --replay <rift-regression.json>\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(); const cancel = () => abort.abort();
  process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const base = "/workspace/scratch/agent-security-harness-research";
    let bundle, bundleFile: string;
    if (demo) {
      const result = await minimizeRuleDemo(base, abort.signal);
      bundle = createRegressionBundle(result.reduction); bundleFile = join(result.directory, "rift-regression.json");
      await writeDurableDocument(bundleFile, bundle);
    } else { bundleFile = args[1]!; bundle = await readBundle(bundleFile); }
    const { report, file } = await runRegression({ base, bundle, signal: abort.signal });
    process.stdout.write(escaped({ evidence: report.evidence, status: report.status, checks: report.checks,
      trials: report.observations.length, bundle: bundleFile, report: file }) + "\n");
    if (report.status !== "passed") process.exitCode = 1;
  } catch { process.stderr.write("Regression failed, was cancelled, or had an unsupported/invalid bundle. Bundles are inert JSON for the fixed synthetic backend.\n"); process.exitCode = 1; }
  finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
