# CodeQL Advanced Setup handoff

This workflow is a migration proposal. Opening its PR does not authorize a change to code scanning settings. Keep Default Setup authoritative until the owner approves the switch. GitHub [blocks advanced CodeQL uploads while Default Setup is on](https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configure-code-scanning). A skipped workflow or a rejected upload is never a successful Advanced scan.

## What runs

- Pull requests targeting `main` run when opened, synchronized, reopened or marked ready. All pushes to `main`, manual dispatches and Monday 02:37 UTC (08:07 IST) scheduled runs use the same two jobs. The weekly run targets the default branch. Manual dispatch requires the workflow on the default branch.
- Each job uses a complete source checkout and the built-in default queries. The `javascript-typescript` extractor covers the website, Workstation, backend functions, tests and vendored JS/TS. The `actions` extractor covers workflow definitions and applicable action metadata. No path, query or result filters are added. Extraction and reporting remain subject to CodeQL language support. SQL and deployed authorization policies require their own verification.
- Both languages use build mode `none`. No application dependency installation, project build, provider secret or custom runner is required. Keep the standard GitHub-hosted Linux runner on this public repository. Stop if the [billing conditions](https://docs.github.com/en/billing/concepts/product-billing/github-actions) or visibility change.
- Checkout does not persist credentials. Only the analysis jobs receive source read and security-event write permissions. Use `pull_request`, never `pull_request_target` for untrusted checkouts. GitHub [supports PR result uploads with a read-only token](https://docs.github.com/en/code-security/reference/code-scanning/workflow-configuration-options). Preserve first-time contributor approval.
- Verify signed upstream commits when updating [checkout](https://github.com/actions/checkout/commit/3d3c42e5aac5ba805825da76410c181273ba90b1) and [CodeQL](https://github.com/github/codeql-action/commit/536ab0cf61cdc964bbc218ac93b5274e7c297b2c). Keep init and analyze on the same full SHA.

## Controlled handoff

1. Obtain organization-owner confirmation that Actions policy permits both GitHub-owned actions, standard runners and the declared token scope. Check for enforced Default Setup, required workflows and code scanning rules. Check repository and inherited rules, the selected-actions allowlist and workflow permissions. Stop if any policy is unavailable, incompatible or would require an exception.
2. Refresh the baseline below outside the repository. Record the exact main SHA, both successful analyses, tool version, rules, categories, open and closed alert IDs, states and prior decisions. Save the active default configuration. Keep every existing required check, approval, discussion-resolution and branch rule intact.
3. Require independent review of the exact infrastructure head, passing required CI and separate owner approval for both merge and security settings. Before the switch, suspend other merges and pushes. Record open PR heads. Verify that a maintainer can restore Default Setup immediately. Do not switch when a required check cannot pass or the branch is out of date.
4. Prefer landing only this reviewed workflow and guide while Default Setup remains on. Verify both Default analyses cover that exact main commit before switching. If this cannot be done without a protection bypass, stop with Default Setup active. Do not dismiss findings or remove checks to make the transition possible.
5. At the authorized gate, use GitHub’s [Switch to advanced procedure](https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configuring-advanced-setup-for-code-scanning). Keep the reviewed file, avoid a second generated workflow and confirm Actions shows it as active. Immediately dispatch `codeql.yml` against the same protected main commit. GitHub does not allow simultaneous result publication from both modes. The source freeze prevents an unscanned change while uploads transition.
6. Require both job results and two successfully processed analyses for that SHA under the new workflow key. Keep `/language:actions` and `/language:javascript-typescript`. The analysis key changes from the managed workflow, so check the actual alert identities, history and coverage. Investigate new duplicates, lost alerts, rule reductions or missing files before proceeding. Do not delete previous analyses or suppress alerts.
7. Check the extraction logs and tool-status coverage for representative files under `app/`, `backend/supabase/functions/`, `experiences/workstation/src/`, `scripts/`, `vendor/` and both workflow files. Compare counts and query coverage with the saved baseline. A green job alone does not establish file coverage.
8. With other changes still held, validate an approved PR event and its next authorized push to main. Use a genuine branch update to bring open PRs onto the workflow. For #27 record the previous head and new head, confirm the latest merge ref, inspect both PR analyses and the GitHub Security comparison, and require the missing-configuration warning to clear. A manual main run does not cover an earlier PR head. Do not force-push, reopen for testing or generate empty commits. Recheck new or updated PRs from the handoff before allowing them to merge. Verify the first weekly run separately when due.

## Read-only evidence and recovery

Use an authenticated maintainer session. Store snapshots privately. Replace `ORG/REPO` with the repository name.

```sh
repo=ORG/REPO
gh api "repos/$repo/code-scanning/default-setup"
gh api "repos/$repo/rules/branches/main"
gh api "repos/$repo/actions/permissions/selected-actions"
gh api "repos/$repo/code-scanning/analyses?ref=refs/heads/main" --paginate
gh api "repos/$repo/code-scanning/alerts?ref=refs/heads/main" --paginate
gh pr view 27 -R "$repo" --json headRefOid,mergeStateStatus,statusCheckRollup
gh api "repos/$repo/code-scanning/analyses?ref=refs/pull/27/head" --paginate
gh api "repos/$repo/code-scanning/analyses?ref=refs/pull/27/merge" --paginate
```

If dispatch is unavailable, either language fails, publication is rejected, scope shrinks or alert continuity cannot be established, keep merges frozen. The authorized maintainer should immediately restore the saved Default Setup through GitHub Security settings. Confirm the managed workflow resumes, both analyses cover the current main SHA, and existing alerts, reviews and checks remain intact. GitHub may disable the advanced workflow when restoring Default Setup. Check its state before a later attempt. Handle any source rollback through a reviewed revert PR. Never delete alert history.
