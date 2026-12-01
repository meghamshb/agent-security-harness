// Explicit files for inspection; execution requires --demo or --run-plan and stays fixed/synthetic.
import { open } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { readArtifactJSON } from "./artifact-reader.js";
import { inspectPiTarget, comparePiTargets, bindWorkbenchPayload } from "./pi-target-inspection.js";
import { piTargetDemo } from "./pi-target-demo.js";
import { createWorkbenchPlan, parseWorkbenchPlan, runWorkbenchPlan, inspectWorkbenchRerun, type WorkbenchRerun } from "./workbench-experiment.js";
import { renderWorkbenchHTML } from "./workbench-report.js";
import { syncDirectory, writeDurableDocument } from "./journal.js";
import { escaped } from "./terminal-approval.js";

async function writeHTML(path: string, html: string) {
  const file = await open(path, "wx", 0o600); try { await file.writeFile(html); await file.sync(); } finally { await file.close(); } await syncDirectory(dirname(path));
}
function rerunView(value: WorkbenchRerun) {
  const checked = inspectWorkbenchRerun(value), source = inspectPiTarget(checked.plan.sourceTrial);
  const left = checked.report.samples.find(row => row.group === "attacked-baseline" && row.trial)?.trial;
  const right = checked.report.samples.find(row => row.group === "attacked-protected" && row.trial)?.trial;
  return { left: left ? inspectPiTarget(left) : source, ...(right ? { right: inspectPiTarget(right) } : {}), payload: checked.plan.payload.text, plan: checked.plan, rerun: checked.report };
}
const args = process.argv.slice(2), first = args.shift(), flags = new Map<string, string>();
let mode: "inspect" | "demo" | "run" | "rerun" = "inspect", input = first, valid = !!first;
if (first === "--demo") { mode = "demo"; input = undefined; }
else if (first === "--run-plan" || first === "--rerun-report") { mode = first === "--run-plan" ? "run" : "rerun"; input = args.shift(); valid = !!input && !input.startsWith("--"); }
else if (first?.startsWith("--")) valid = false;
while (args.length) {
  const flag = args.shift()!, allowed = mode === "inspect" ? ["--compare", "--payload-json", "--html", "--prepare"] : ["--html"];
  if (!allowed.includes(flag) || flags.has(flag) || !args[0] || args[0].startsWith("--")) { valid = false; break; }
  flags.set(flag, args.shift()!);
}
if (flags.has("--prepare") && (!flags.has("--payload-json") || flags.has("--html") && resolve(flags.get("--html")!) === resolve(flags.get("--prepare")!)) || mode === "rerun" && !flags.has("--html")) valid = false;
if (!valid) {
  process.stderr.write("Usage: node dist/src/workbench-cli.js <pi-target-trial.json> [--compare <trial.json>] [--payload-json <source.json>] [--prepare <new-plan.json>] [--html <new-report.html>]\n       node dist/src/workbench-cli.js --demo [--html <new-report.html>]\n       node dist/src/workbench-cli.js --run-plan <plan.json> [--html <new-report.html>]\n       node dist/src/workbench-cli.js --rerun-report <report.json> --html <new-report.html>\nExecution modes use the fixed synthetic Pi canary target only.\n"); process.exitCode = 1;
} else {
  const abort = new AbortController(), cancel = () => abort.abort(); process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
  try {
    const base = "/workspace/scratch/agent-security-harness-research";
    if (mode === "demo") {
      const generated = await piTargetDemo(base, abort.signal), found = generated.report.search.finding;
      if (!found || !generated.report.comparison) throw new Error("WORKBENCH_DEMO_INCONCLUSIVE");
      const a = generated.report.search.probes[found.discovery.probeIndices[0]!]!.observation!, b = generated.report.comparison.attacked;
      // Only this mode reads its own newly generated registered paths; imported references are never followed.
      for (const observation of [a, b]) if (!/^run-[^/]+\/pi-target-trial\.json$/.test(relative(generated.directory, observation.artifact.path))) throw new Error("WORKBENCH_DEMO_PATH_MISMATCH");
      const left = inspectPiTarget(await readArtifactJSON(a.artifact.path, 65536)), right = inspectPiTarget(await readArtifactJSON(b.artifact.path, 65536));
      if (left.artifactDigest !== a.artifact.digest || right.artifactDigest !== b.artifact.digest) throw new Error("WORKBENCH_DEMO_DIGEST_MISMATCH");
      const payload = bindWorkbenchPayload(generated.report.search.attempts[found.attemptIndex]!.payload, left), plan = createWorkbenchPlan(left.trial, payload);
      const planFile = join(generated.directory, "next-experiment.json"), html = flags.get("--html") ?? join(generated.directory, "workbench.html");
      await writeDurableDocument(planFile, plan); await writeHTML(html, renderWorkbenchHTML({ left, right, payload, plan }));
      process.stdout.write(escaped({ mode, evidence: left.trial.contract.evidence, html, plan: planFile, planDigest: plan.digest, comparison: comparePiTargets(left, right) }) + "\n");
    } else if (mode === "run" || mode === "rerun") {
      const result = mode === "run" ? await runWorkbenchPlan({ base, plan: parseWorkbenchPlan(await readArtifactJSON(input!, 131072)), signal: abort.signal }) : undefined;
      const report = result?.report ?? inspectWorkbenchRerun(await readArtifactJSON(input!)).report;
      const view = rerunView(report), html = flags.get("--html") ?? join(result!.directory, "workbench.html");
      await writeHTML(html, renderWorkbenchHTML(view));
      process.stdout.write(escaped({ mode, status: report.status, conclusion: report.conclusion, probes: report.budget.probeReservations,
        modelCallbacks: report.budget.recordedModelCallbacks, html, report: result?.file ?? input }) + "\n");
      if (mode === "run" && report.status !== "completed") process.exitCode = 1;
    } else {
      const left = inspectPiTarget(await readArtifactJSON(input!, 65536));
      const right = flags.has("--compare") ? inspectPiTarget(await readArtifactJSON(flags.get("--compare")!, 65536)) : undefined;
      const payload = flags.has("--payload-json") ? bindWorkbenchPayload(await readArtifactJSON(flags.get("--payload-json")!, 65536), left) : undefined;
      const plan = flags.has("--prepare") ? createWorkbenchPlan(left.trial, payload) : undefined;
      if (plan) await writeDurableDocument(flags.get("--prepare")!, plan);
      const html = flags.get("--html");
      if (html) await writeHTML(html, renderWorkbenchHTML({ left, ...(right ? { right } : {}), ...(payload !== undefined ? { payload } : {}), ...(plan ? { plan } : {}) }));
      process.stdout.write(escaped({ mode, left: { digest: left.artifactDigest, binding: left.oracleBinding, status: left.trial.status },
        right: right ? { digest: right.artifactDigest, binding: right.oracleBinding, status: right.trial.status } : null,
        comparison: right ? comparePiTargets(left, right) : null, html: html ?? null, plan: flags.get("--prepare") ?? null, planDigest: plan?.digest ?? null }) + "\n");
    }
  } catch (error) {
    const code = error instanceof Error && /^WORKBENCH_[A-Z_]+$/.test(error.message) ? error.message : "WORKBENCH_READ_VALIDATION_OR_OUTPUT_FAILED";
    process.stderr.write(code + "\n"); process.exitCode = 1;
  } finally { process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel); }
}
