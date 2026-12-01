import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inspectTarget } from "./target-inventory.js";
import { authorAttackPlan } from "./attack-authoring.js";
import { runResearchCampaign } from "./research-campaign.js";
import { syncDirectory, writeDurableDocument } from "./journal.js";

export async function prepareTargetResearch(options: {
  base: string; text: string; format: "manifest-v1" | "mcp-tools-list"; targetId?: string;
  maxCases?: number; runLab?: boolean; signal?: AbortSignal;
}) {
  const base = options.base, signal = options.signal;
  // Inspect and author before creating artifacts; malformed input has no filesystem effects.
  const inventory = inspectTarget(options.text, options.format, options.targetId);
  const plan = authorAttackPlan(inventory, options.maxCases);
  const runLab = options.runLab === true;
  if (runLab && plan.cases.length === 0) throw new Error("NO_AUTHORED_LAB_CASES");
  signal?.throwIfAborted();
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(resolve(base), "target-")); await syncDirectory(base);
  await writeDurableDocument(join(directory, "target-inventory.json"), inventory);
  await writeDurableDocument(join(directory, "attack-plan.json"), plan);
  signal?.throwIfAborted();
  const campaign = runLab ? await runResearchCampaign(directory, plan.cases, signal) : undefined;
  if (campaign && (campaign.report.cases.length !== plan.selected.length || campaign.report.cases.some((item, index) =>
    item.id !== plan.selected[index]?.caseId || item.digest !== plan.selected[index]?.scenarioDigest))) throw new Error("AUTHORED_LAB_BINDING_MISMATCH");
  signal?.throwIfAborted();
  const report = { version: 1, targetId: inventory.targetId, sourceDigest: inventory.sourceDigest, targetInputDigest: inventory.inputDigest,
    inventoryDigest: inventory.inventoryDigest, planDigest: plan.planDigest, targetVulnerability: "unverified",
    status: campaign ? "lab-proxies-executed" : "inventory-and-plan-only", completeness: inventory.completeness,
    inventoryFile: join(directory, "target-inventory.json"), planFile: join(directory, "attack-plan.json"),
    ...(campaign ? { campaignFile: campaign.file, labFindings: campaign.report.findings } : {}),
    interpretation: "Declarations and schema clues produce hypotheses. Optional local proxy cases use prescribed scripted actions; their outcomes do not validate the original target, tool behavior, reachability or model robustness." };
  const file = join(directory, "target-research.json"); await writeDurableDocument(file, report);
  return { inventory, plan, report, file };
}
