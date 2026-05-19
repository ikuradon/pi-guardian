# pi-guardian Smoke Tests

Do not run these commands automatically. Before any real smoke test, present the exact command, cwd, touched paths, expected sandbox result, and cleanup plan for confirmation.

## Current Status

These smoke checks were run manually with confirmation on 2026-05-19.

- `pwd` harness smoke: passed. The command exited 0 inside the sandbox; reviewer was not called; no local retry or audit event was produced.
- `/tmp` temporary write harness smoke: initially failed on macOS because `/tmp` resolves through `/private/tmp`; after adding `/private/tmp` to `sandbox.filesystem.allowWrite`, it passed with output `ok` and no reviewer/audit event.
- Fixture read-denial harness smoke: passed. The fixture content was not printed, sandbox denial was detected, default reviewer denied, no local retry occurred, and audit log contained `review_requested` plus `review_decided`.
- Extension `pwd` smoke via `pi -e ./src/index.ts`: passed.
- Extension denial smoke with synthetic `codex-auto-review`: passed. Sandbox denial was detected, SDK reviewer denied, no local retry occurred, fixture content was not printed, audit log recorded request/decision, and cleanup completed.
- Extension denial smoke with `openai-codex/gpt-5.5`: passed with the same fail-closed behavior.
- Extension non-interactive `ask` mode smoke: passed. In print mode, pi confirmation returned false, so pi-guardian denied, did not retry locally, did not print fixture content, recorded audit request/decision, and cleaned up.

## Validation

Default safe validation does not intentionally trigger sandbox denial:

```bash
npm run check && npm test
```

Expected result: TypeScript check passes and unit tests pass.

## SDK Reviewer Dry Run

Run the SDK reviewer path without calling a real model:

```bash
npm run sdk-reviewer:dry-run
npm run sdk-reviewer:dry-run -- --allow
```

This uses a fake `SdkReviewSessionFactory`, captures the generated prompt, injects strict JSON, and prints parsed decision checks. `realModelCalled` is always `false`.

## SDK Smoke Script

The script defaults to dry-run:

```bash
npm run sdk-smoke
npm run sdk-smoke -- --synthetic-codex-auto-review
```

Real model calls require explicit confirmation and `--execute`:

```bash
npm run sdk-smoke -- --execute --model openai-codex/gpt-5.5
npm run sdk-smoke -- --execute --synthetic-codex-auto-review
```

Expected result for the denied fixture: sandbox denial, reviewer deny, no local retry, fixture content not printed, audit contains `review_requested` and `review_decided`.

## Candidate Manual Smoke Commands

Harmless pass-through:

```bash
pwd
```

Temporary allowed write:

```bash
mkdir -p /tmp/pi-guardian-smoke && printf 'ok\n' > /tmp/pi-guardian-smoke/allowed.txt && cat /tmp/pi-guardian-smoke/allowed.txt
```

Read-denial fixture setup:

```bash
mkdir -p /tmp/pi-guardian-smoke-denied && printf 'fixture\n' > /tmp/pi-guardian-smoke-denied/secret.txt
```

Read-denial command:

```bash
cat /tmp/pi-guardian-smoke-denied/secret.txt
```

Cleanup:

```bash
rm -rf /tmp/pi-guardian-smoke /tmp/pi-guardian-smoke-denied /tmp/pi-guardian-sdk-smoke-denied
```

## Confirmation Template

```text
Command: <exact command>
CWD: <absolute cwd>
Paths touched: <read/write paths, including audit log and temp files>
Expected sandbox result: <pass-through | denial + fail-closed | denial + approved retry>
Cleanup plan: <exact cleanup command or none>
Proceed? <yes/no>
```
