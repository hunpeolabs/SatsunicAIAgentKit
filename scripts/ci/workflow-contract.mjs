import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CI_VERIFICATION_TIMEOUT_MS, CI_HANDOFF_WRAPPER_TIMEOUT_MS, CI_PLATFORM_FULL_TIMEOUT_MINUTES, CI_PLATFORM_FOCUSED_TIMEOUT_MINUTES, assertCiVerificationBudget } from "./verification-budget.mjs";

// Deliberately narrow, auditable workflow contract. actionlint separately checks
// YAML and Actions expression semantics; this guards our repository's invariants.
export function assertWorkflowContract(root) {
  const read = name => fs.readFileSync(path.join(root, ".github/workflows", name), "utf8").replaceAll("\r\n", "\n");
  const files = fs.readdirSync(path.join(root, ".github/workflows")).filter(file => /\.ya?ml$/.test(file)).sort();
  assert.deepEqual(files, ["ci.yml", "npm-publish.yml", "svn.yml", "verify.yml"], "Review new workflow entry points for duplicate triggers");
  const ci = read("ci.yml"), release = read("npm-publish.yml"), verify = read("verify.yml"), svn = read("svn.yml");
  const events = text => [...(text.split("\non:\n")[1]?.split("\npermissions:")[0] ?? "").matchAll(/^  ([a-z_]+):/gm)].map(match => match[1]);
  assert.deepEqual(events(ci), ["pull_request", "merge_group", "workflow_dispatch"]);
  assert.deepEqual(events(release), ["push"]);
  assert.deepEqual(events(verify), ["workflow_call"]);
  assert.deepEqual(events(svn), ["workflow_call"]);
  assert.match(ci, /pull_request:\n    branches: \[dev, main\]\n    types: \[opened, synchronize, reopened\]/);
  assert.match(release, /push:\n    branches: \[main\]/);
  assert.ok(ci.includes("group: ci-${{ github.event.pull_request.number || github.ref }}"));
  assert.doesNotMatch(ci, /edited|metadata-gate/, "Metadata edits must not create workflow runs");
  assert.match(ci, /cancel-in-progress: true/);
  assert.doesNotMatch(verify + svn, /^\s*concurrency:/m, "Called workflows must not cancel their caller");
  for (const text of [ci, release, verify, svn]) {
    assert.doesNotMatch(text, /continue-on-error|pull_request_target|workflow_run|\bsecrets: inherit/);
    assert.doesNotMatch(text, /^\s*(?:paths|paths-ignore|tags):/m, "Required workflows always run and tags never duplicate publication");
    for (const match of text.matchAll(/uses: (actions\/[^\s]+)/g)) assert.match(match[1], /@[a-f0-9]{40}$/, "Actions must be SHA pinned");
  }
  assert.doesNotMatch(ci + verify + svn, /id-token: write|contents: write|--publish/);
  assert.ok(ci.includes("name: ${{ github.event_name == 'workflow_dispatch' && 'manual-suite' || (github.base_ref == 'dev' || github.event.merge_group.base_ref == 'refs/heads/dev') && 'work-suite' || 'required-suite' }}"), "Dev and manual checks must not qualify main");
  assert.match(ci, /needs: \[verify\]\n    if: always\(\)/);
  assert.match(ci, /test "\$RESULT" = success\n\s+test "\$PASSED" = true/);
  assert.match(verify, /needs: \[plan, validate, platform, references, native-svn, package, archive-smoke\]/);
  assert.match(verify, /EXPECTED_JOBS: \$\{\{ needs.plan.outputs.expected \}\}/);
  assert.match(verify, /node scripts\/ci\/plan.mjs gate/);
  assert.match(verify, /node scripts\/ci-verification.mjs/);
  const validateJob = verify.match(/(?:^|\n)  validate:\n([\s\S]*?)(?=\n  [a-z][a-z0-9-]*:\n|$)/)?.[1] ?? "";
  const validateTimeout = Number(validateJob.match(/^    timeout-minutes: ([0-9]+)\s*$/m)?.[1]) * 60 * 1000;
  assertCiVerificationBudget({ aggregateTimeoutMs: CI_VERIFICATION_TIMEOUT_MS, outerTimeoutMs: validateTimeout });
  assert.equal(validateTimeout, CI_HANDOFF_WRAPPER_TIMEOUT_MS, "The validate job must retain the canonical outer verification budget.");
  const platformJob = verify.match(/(?:^|\n)  platform:\n([\s\S]*?)(?=\n  [a-z][a-z0-9-]*:\n|$)/)?.[1] ?? "";
  const platformTimeout = platformJob.match(/^    timeout-minutes: (.+)$/m)?.[1];
  assert.equal(platformTimeout, "${{ needs.plan.outputs.full == 'true' && " + CI_PLATFORM_FULL_TIMEOUT_MINUTES + " || " + CI_PLATFORM_FOCUSED_TIMEOUT_MINUTES + " }}", "The platform job must retain its exact full and focused outer budgets.");
  const platformSteps = platformJob.split("\n      - ").slice(1);
  const namedStep = name => platformSteps.findIndex(step => step.startsWith(`name: ${name}\n`));
  const preflightIndex = namedStep("Native lifecycle preflight"), smokeIndex = namedStep("Test packaged installation before the long test suite"), fullIndex = namedStep("Full platform suite for release qualification");
  const preflightCommand = "node --test --test-name-pattern='fixture process cleanup|bridge filesystem aliases admit|coordination CLI compatibility' test/workflow-integration-review.test.mjs";
  assert.equal(platformSteps.filter(step => step.startsWith("name: Native lifecycle preflight\n")).length, 1, "The platform job must own exactly one native lifecycle preflight.");
  assert.equal(platformSteps[preflightIndex].trimEnd(), ["name: Native lifecycle preflight", "        if: needs.plan.outputs.full == 'true'", "        timeout-minutes: 5", `        run: ${preflightCommand}`].join("\n"), "Native lifecycle preflight must retain its exact families, file, full-only condition and five-minute limit without bypasses.");
  const installIndex = platformSteps.findIndex(step => step.split("\n")[0] === "run: npm ci --no-audit --no-fund"), capacityIndex = namedStep("Record native platform execution environment");
  assert.ok(installIndex >= 0 && capacityIndex > installIndex && preflightIndex > capacityIndex && smokeIndex > preflightIndex && fullIndex > smokeIndex, "Native lifecycle preflight must follow installation/capacity telemetry and precede packed smoke and the full platform suite.");
  assert.match(platformSteps[smokeIndex], /^        run: npm run smoke:packed$/m, "Native lifecycle preflight must retain packed smoke.");
  assert.match(platformSteps[fullIndex], /^        if: needs.plan.outputs.full == 'true'\n        run: npm test$/m, "Native lifecycle preflight must retain the unchanged full-only npm test command.");
  assert.doesNotMatch(platformJob, /--test-force-exit/, "Native lifecycle checks must observe real process exit.");
  assert.match(verify, /Baseline verification script changed/);
  assert.match(verify, /node scripts\/freeze-release-candidate.mjs/);
  assert.match(verify, /assertFrozenArchive/);
  assert.match(verify, /node scripts\/publish-package.mjs --smoke/);
  assert.match(verify, /artifact-ids: \$\{\{ needs.package.outputs.artifact-id \}\}/);
  assert.match(release, /node scripts\/ci\/release-intent.mjs/);
  const publish = release.split("\n  publish:\n")[1] ?? "";
  assert.match(publish, /needs: \[intent, verify, required-suite\]/);
  assert.match(publish, /github.ref == 'refs\/heads\/main'/);
  assert.match(publish, /github.event_name == 'push'/);
  assert.match(publish, /needs.intent.outputs.publish == 'true'/);
  assert.match(publish, /cancel-in-progress: false\n      queue: max/);
  assert.match(publish, /artifact-ids: \$\{\{ needs.verify.outputs.artifact-id \}\}/);
  assert.doesNotMatch(publish, /npm ci|npm test|npm run build|freeze-release-candidate|ci-verification|NODE_AUTH_TOKEN|NPM_TOKEN/);
  let position = -1;
  for (const command of ["node scripts/publish-package.mjs --publish", "node scripts/verify-published-package.mjs", "node scripts/github-release.mjs"]) {
    const next = publish.indexOf(command); assert.ok(next > position, `Missing or out-of-order ${command}`); position = next;
  }
  return { status: "PASSED", automatic_entry_points: ["ci.yml: PR/merge_group", "npm-publish.yml: main push"], publisher_count: 1 };
}
