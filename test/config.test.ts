import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG } from "../src/config.js";

test("DEFAULT_CONFIG exposes Codex-like denial breaker defaults", () => {
	assert.deepEqual(DEFAULT_CONFIG.denialBreaker, {
		consecutiveLimit: 3,
		windowLimit: 10,
		windowSize: 50,
	});
});

test("DEFAULT_CONFIG includes macOS /tmp symlink target for writes", () => {
	assert.deepEqual(DEFAULT_CONFIG.sandbox.filesystem.allowWrite, [
		".",
		"/tmp",
		"/private/tmp",
	]);
});

test("DEFAULT_CONFIG uses current model fallback unless overridden", () => {
	assert.equal(DEFAULT_CONFIG.reviewer.preferCodexAutoReview, false);
	assert.equal(DEFAULT_CONFIG.reviewer.model, undefined);
});

test("DEFAULT_CONFIG enables local audit log", () => {
	assert.deepEqual(DEFAULT_CONFIG.auditLog, {
		enabled: true,
		path: ".pi/guardian-reviews.jsonl",
	});
});
