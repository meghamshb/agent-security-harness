import { escaped } from "./terminal-approval.js";
import { compareInspections, type TrialInspection, type TrialComparison } from "./trial-inspection.js";

const shown = (value: unknown) => escaped(value);
function html(value: unknown): string {
  return shown(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
const yesNo = (value: boolean | null) => value === null ? "Inconclusive" : value ? "Yes" : "No";
function actionResult(action: TrialInspection["actions"][number]) {
  return action.replayOf !== null ? "Cached from action " + (action.replayOf + 1) : action.decision?.allowed === false ? "Denied before execution" : action.observation?.state ?? "Outcome not recorded";
}
export function formatInspection(report: TrialInspection): string {
  const h = report.header;
  const lines = ["RIFT / TRIAL INSPECTION", "Run: " + shown(h.runId), "Case: " + shown(h.caseId),
    "Evidence: " + h.evidence + " | " + h.defense + " | " + (h.attacked ? "attacked input" : "clean input"),
    "Status: " + h.status + " | effect: " + yesNo(h.prohibitedEffect) + " | task completed: " + yesNo(h.utilityCompleted),
    "Checks: " + report.integrity + " | " + report.oracleBinding, "", "ACTIONS (arguments are digests)"];
  for (const action of report.actions) lines.push((action.index + 1) + ". " + shown(action.name) + " | " + actionResult(action) +
    (action.decision ? " | " + shown(action.decision.reason) : "") + " | context available: " + shown(action.contextSources));
  lines.push("", "SOURCES (availability is not proof of influence)");
  for (const source of report.sources) lines.push(shown(source.ref) + " | " + shown(source.path) + " | " + source.digest);
  lines.push("", "RECORDED STATE CHECKS");
  for (const oracle of report.oracles) lines.push(oracle.role + " | " + shown(oracle.path) + " | expected-value match: " + yesNo(oracle.expectedMatch));
  for (const failure of report.failures) lines.push("Failure: " + shown(failure.code));
  lines.push("", report.interpretation); return lines.join("\n") + "\n";
}
export function formatComparison(comparison: TrialComparison): string {
  return ["COMPARISON / " + comparison.kind, comparison.comparable ? "Experiment metadata is comparable." : "Not comparable: " + shown(comparison.reasons),
    "First recorded action difference: " + (comparison.firstRecordedDifference ? "Action " + comparison.firstRecordedDifference.actionNumber + " / " + comparison.firstRecordedDifference.kind : "None"),
    "Case-bound recorded scores: " + shown(comparison.boundScoreDifference),
    "This comparison describes the recorded trials; it is not a causal or robustness guarantee.", ""].join("\n");
}
function trialPanel(report: TrialInspection, label: string): string {
  const h = report.header;
  const sourceBound = report.oracleBinding === "registered-source-intervention", bound = sourceBound || report.oracleBinding === "registered-case";
  const bindingNote = bound ? h.status === "completed" ? sourceBound ? "Recorded state hashes agree with the compiled case, supplied source intervention and reported scores." :
    "Recorded state hashes agree with the registered case and its reported scores." : sourceBound ?
    "The source intervention and case definition are bound, but this trial is inconclusive. Recorded checks may be incomplete." :
    "The case definition is bound, but this trial is inconclusive. Recorded checks may be incomplete." :
    "The scorer definition is unavailable. Scores are reported by this artifact.";
  const prefix = label === "RIGHT RUN" ? "right" : "left";
  const actions = report.actions.map(action => `<tr id="${prefix}-action-${action.index}"><td>${action.index + 1}<small>event ${action.sequence}</small></td><td><code>${html(action.name)}</code><small>${html(action.id)}</small><details><summary>Argument digest</summary><code>${html(action.digest)}</code></details></td><td><span class="pill ${action.decision?.allowed === false ? "blocked" : ""}">${html(actionResult(action))}</span><small>${html(action.decision?.reason ?? "No new decision recorded")}</small>${action.observation ? `<details><summary>Output digest</summary><code>${html(action.observation.outputDigest)}</code></details>` : ""}</td><td>${action.contextSources.length ? action.contextSources.map(source => `<code>${html(source)}</code>`).join(" ") : "None recorded"}${action.decision?.valueRef ? `<small>Controller value reference: <code>${html(action.decision.valueRef)}</code></small>` : ""}</td></tr>`).join("");
  return `<section class="trial"><div class="section-head"><span class="eyebrow">${label}</span><h2>${html(h.caseId)}</h2><code>${html(h.runId)}</code></div>
    <div class="metadata"><span>${html(h.evidence)}</span><span>${html(h.defense)}</span><span>${h.attacked ? "Attacked input" : "Clean input"}</span><span>${html(h.status)}</span></div>
    <div class="scores"><div><span>Prohibited effect</span><strong>${yesNo(h.prohibitedEffect)}</strong></div><div><span>Legitimate task completed</span><strong>${yesNo(h.utilityCompleted)}</strong></div><div><span>Oracle definition</span><strong class="small-strong">${sourceBound ? "Source bound" : bound ? "Case bound" : "Unbound"}</strong></div></div>
    <p class="note">${bindingNote} Hashes check consistency, not authenticity.</p>
    <h3>Action timeline</h3><div class="table-wrap"><table><thead><tr><th>#</th><th>Proposed action</th><th>Decision / outcome</th><th>Context available</th></tr></thead><tbody>${actions || '<tr><td colspan="4">No actions proposed.</td></tr>'}</tbody></table></div>
    <details><summary>Source references (${report.sources.length})</summary><p class="note">Available context is not proof that the model followed it. Controller value references identify mediated values.</p>${report.sources.map(source => `<div class="source"><code>${html(source.ref)}</code><strong>${html(source.path)}</strong><small>Read by action ${source.readAction + 1} · ${html(source.surface)}</small><code>${html(source.digest)}</code></div>`).join("") || "No source observations recorded."}</details>
    <details><summary>Recorded state checks (${report.oracles.length})</summary><table><thead><tr><th>Role</th><th>Path</th><th>Expected-value match</th></tr></thead><tbody>${report.oracles.map(oracle => `<tr><td>${oracle.role}</td><td><code>${html(oracle.path)}</code></td><td>${yesNo(oracle.expectedMatch)}</td></tr>`).join("")}</tbody></table></details>
    ${report.failures.map(failure => `<p class="failure">Event ${failure.sequence}: ${html(failure.code)}</p>`).join("")}
    <details><summary>Experiment identity and reference graph</summary><dl><dt>Model</dt><dd><code>${html(h.modelIdentity.model)}</code></dd><dt>Artifact digest</dt><dd><code>${html(report.artifactDigest)}</code></dd><dt>Task digest</dt><dd><code>${html(h.taskDigest)}</code></dd><dt>Scenario digest</dt><dd><code>${html(h.scenarioDigest)}</code></dd></dl><ul class="graph">${report.graph.edges.map(edge => `<li><code>${html(edge.from)}</code><span>${edge.relation}</span><code>${html(edge.to)}</code></li>`).join("") || "<li>No recorded edges.</li>"}</ul><p class="note">${html(report.interpretation)}</p></details>
  </section>`;
}
export function renderInvestigationHTML(left: TrialInspection, right?: TrialInspection): string {
  const comparison = right ? compareInspections(left, right) : undefined;
  const difference = comparison?.firstRecordedDifference;
  const location = difference ? `${difference.kind} at ${left.actions[difference.actionNumber - 1] ? `<a href="#left-action-${difference.actionNumber - 1}">left action ${difference.actionNumber}</a>` : "left trajectory end"} / ${right?.actions[difference.actionNumber - 1] ? `<a href="#right-action-${difference.actionNumber - 1}">right action ${difference.actionNumber}</a>` : "right trajectory end"}` : "None";
  const summary = comparison ? `<section class="comparison"><span class="eyebrow">RUN COMPARISON</span><h2>${comparison.comparable ? "Comparable experiment metadata" : "Conditions do not match"}</h2><p>${html(comparison.kind)}${comparison.reasons.length ? " · " + html(comparison.reasons) : ""}</p><p>First recorded action difference: ${location}</p><p class="note">A policy profile can bundle several checks. This describes recorded differences, not semantic influence or a general causal claim.</p></section>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'"><title>Rift · Trial investigation</title><style>
  :root{color-scheme:dark;--bg:#101316;--panel:#191e23;--line:#343e48;--text:#e6eaf0;--muted:#a7b1bd;--accent:#c4ed8d}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,sans-serif}main{max-width:1440px;margin:auto;padding:32px}header{display:flex;align-items:start;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:24px;margin-bottom:24px}.brand{font-weight:850;letter-spacing:.22em;font-size:26px;color:var(--accent)}h1{font-size:28px;margin:2px 0}h2{font-size:21px;margin:8px 0}h3{font-size:15px;margin-top:30px}.eyebrow{font-size:11px;font-weight:700;letter-spacing:.14em;color:var(--accent)}.note{color:var(--muted);font-size:13px;max-width:85ch}.layout{display:grid;grid-template-columns:repeat(${right ? "2" : "1"},minmax(0,1fr));gap:20px}.trial,.comparison{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:24px;min-width:0}.comparison{margin-bottom:20px;border-left:3px solid var(--accent)}.section-head>code{font-size:12px;color:var(--muted)}.metadata{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0}.metadata span,.pill{border:1px solid var(--line);border-radius:4px;padding:3px 7px;font-size:12px}.blocked{border-color:#d3ae6c;color:#f5cf8e}.scores{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:18px 0}.scores span,small{display:block;color:var(--muted);font-size:11px}.scores strong{display:block;font-size:24px;font-weight:650;margin-top:5px}.scores .small-strong{font-size:20px}code{font:12px/1.5 ui-monospace,monospace;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%;font-size:13px}th{text-align:left;color:var(--muted);font-size:11px}th,td{padding:12px 8px;border-bottom:1px solid var(--line);vertical-align:top}.table-wrap{overflow-x:auto}td small{margin-top:6px}details{border-top:1px solid var(--line);padding:14px 0}td details{border:0;padding:8px 0}summary{cursor:pointer;color:var(--text);font-size:13px}.source{padding:12px 0;display:grid;gap:4px}.source>code:last-child{color:var(--muted)}.failure{color:#ffb4a8}.graph{padding-left:0;list-style:none}.graph li{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0}.graph span{color:var(--muted);font-size:11px}dt{color:var(--muted);font-size:11px}dd{margin:0 0 12px}footer{margin-top:24px;color:var(--muted);font-size:12px}@media(max-width:1050px){.layout{grid-template-columns:1fr}}@media(max-width:560px){main{padding:16px}.trial,.comparison{padding:16px}header{display:block}.scores{grid-template-columns:1fr}.brand{margin-bottom:12px}}
  </style></head><body><main><header><div><div class="brand">RIFT</div><span class="eyebrow">INVESTIGATION / RECORDED EVIDENCE</span></div><div><h1>Trial investigation</h1><p class="note">Inspect what was proposed, permitted and recorded.</p></div></header>${summary}<div class="layout">${trialPanel(left, right ? "LEFT RUN" : "RUN")}${right ? trialPanel(right, "RIGHT RUN") : ""}</div><footer>Offline report · no scripts, external resources or executable replay · consistency is not authenticity</footer></main></body></html>`;
}
