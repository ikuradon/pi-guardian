import test from "node:test";
import assert from "node:assert/strict";
import { detectSandboxDenial } from "../src/sandbox.js";

test("detectSandboxDenial detects annotated macOS sandbox violations", () => {
	const reason = detectSandboxDenial(
		`stderr\n<sandbox_violations>\nmyproc deny file-read-data /Users/me/.ssh/id_rsa\n</sandbox_violations>`,
	);

	assert.equal(reason, "macOS sandbox violation");
});

test("detectSandboxDenial detects macOS kernel sandbox deny lines", () => {
	const reason = detectSandboxDenial(
		"Sandbox: bash(123) deny file-write-create /tmp/forbidden",
	);

	assert.equal(reason, "macOS sandbox violation");
});

test("detectSandboxDenial detects sandbox network proxy allowlist blocks", () => {
	assert.equal(
		detectSandboxDenial(
			"HTTP/1.1 403 Forbidden\nX-Proxy-Error: blocked-by-allowlist\nConnection blocked by network allowlist",
		),
		"network blocked by sandbox allowlist",
	);
});

test("detectSandboxDenial detects Linux bubblewrap errors", () => {
	assert.equal(
		detectSandboxDenial(
			"bwrap: Can't bind mount /secret: Operation not permitted",
		),
		"Linux sandbox boundary denial",
	);
});

test("detectSandboxDenial detects filesystem permission denied", () => {
	assert.equal(
		detectSandboxDenial("cat: /Users/me/.ssh/id_rsa: Permission denied"),
		"filesystem permission denied by sandbox",
	);
});

test("detectSandboxDenial treats standalone operation-not-permitted as generic", () => {
	assert.equal(
		detectSandboxDenial(
			"mkdir: /tmp/pi-guardian-smoke: Operation not permitted",
		),
		"sandbox boundary denied operation",
	);
});

test("detectSandboxDenial ignores ordinary command failures", () => {
	assert.equal(detectSandboxDenial("npm ERR! missing script: nope"), undefined);
});
