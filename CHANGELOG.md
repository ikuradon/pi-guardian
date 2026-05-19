# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.1] - 2026-05-19

### Fixed

- Relaxed the `@earendil-works/pi-coding-agent` peer dependency so `pi install npm:@ikuradon/pi-guardian` can install into existing pi extension environments.

## [0.1.0] - 2026-05-19

### Added

- Initial `pi-guardian` pi extension.
- Sandbox-first `bash` wrapper using `@anthropic-ai/sandbox-runtime`.
- Sandbox denial detection for macOS sandbox output, network proxy blocks, bubblewrap errors, filesystem permission failures, and generic operation-not-permitted failures.
- Reviewer modes: `deny`, `auto`, `ask`, and `allow-for-testing`.
- Locked-down SDK reviewer for `auto` mode with read-only tools and bounded transcript context.
- Optional Codex-style `codex-auto-review` preference with fallback to `reviewer.model` or the current pi model.
- Human confirmation reviewer for `ask` mode.
- Denial circuit breaker for repeated denied review attempts.
- Append-only JSONL audit logging for review requests, decisions, and circuit-breaker trips.
- Dry-run and smoke-test scripts for reviewer validation.
