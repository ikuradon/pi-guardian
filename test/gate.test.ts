import test from "node:test";
import assert from "node:assert/strict";
import type { BashOperations } from "@earendil-works/pi-coding-agent";
import type { GuardianAuditEvent } from "../src/audit-log.js";
import { DenialBreaker } from "../src/denial-breaker.js";
import { createGuardianBashOperations } from "../src/gate.js";
import type { GuardianReviewer } from "../src/reviewer.js";

function collectingExecOptions() {
	const chunks: Buffer[] = [];
	return {
		chunks,
		options: {
			onData: (chunk: Buffer) => chunks.push(Buffer.from(chunk)),
		},
	} satisfies {
		chunks: Buffer[];
		options: Parameters<BashOperations["exec"]>[2];
	};
}

function reviewer(outcome: "allow" | "deny"): GuardianReviewer {
	return {
		async review(request) {
			return {
				outcome,
				riskLevel: outcome === "allow" ? "low" : "high",
				userAuthorization: "unknown",
				rationale: `test ${outcome} for ${request.command}`,
			};
		},
	};
}

function collectingAuditLogger() {
	const events: GuardianAuditEvent[] = [];
	return {
		events,
		logger: {
			async log(event: GuardianAuditEvent) {
				events.push(event);
			},
		},
	};
}

test("passes through successful sandbox execution without review", async () => {
	let reviewed = false;
	let localCalled = false;
	const sandboxOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			options.onData(Buffer.from("sandbox ok"));
			return { exitCode: 0 };
		},
	};
	const localOperations: BashOperations = {
		async exec() {
			localCalled = true;
			return { exitCode: 0 };
		},
	};

	const gate = createGuardianBashOperations({
		sandboxOperations,
		localOperations,
		reviewer: {
			async review() {
				reviewed = true;
				return reviewer("deny").review({
					command: "",
					cwd: "",
					retryReason: "",
					sandboxOutput: "",
				});
			},
		},
	});
	const { chunks, options } = collectingExecOptions();

	const result = await gate.exec("echo ok", "/tmp", options);

	assert.equal(result.exitCode, 0);
	assert.equal(Buffer.concat(chunks).toString("utf8"), "sandbox ok");
	assert.equal(reviewed, false);
	assert.equal(localCalled, false);
});

test("denies sandbox boundary retry when reviewer denies", async () => {
	let localCalled = false;
	const sandboxOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			options.onData(Buffer.from("permission denied"));
			return { exitCode: 1 };
		},
	};
	const localOperations: BashOperations = {
		async exec() {
			localCalled = true;
			return { exitCode: 0 };
		},
	};

	const gate = createGuardianBashOperations({
		sandboxOperations,
		localOperations,
		reviewer: reviewer("deny"),
	});
	const { chunks, options } = collectingExecOptions();

	const result = await gate.exec("cat ~/.ssh/id_rsa", "/tmp", options);
	const output = Buffer.concat(chunks).toString("utf8");

	assert.equal(result.exitCode, 1);
	assert.equal(localCalled, false);
	assert.match(
		output,
		/Sandbox denial detected: filesystem permission denied by sandbox/,
	);
	assert.match(output, /Auto-review denied/);
	assert.doesNotMatch(output, /failed closed/);
	assert.match(output, /Reason: test deny/);
	assert.match(output, /must not attempt to achieve the same outcome/);
});

test("runs one escalated local retry when reviewer allows", async () => {
	let localCalls = 0;
	const sandboxOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			options.onData(Buffer.from("operation not permitted"));
			return { exitCode: 1 };
		},
	};
	const localOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			localCalls += 1;
			options.onData(Buffer.from("local ok"));
			return { exitCode: 0 };
		},
	};

	const gate = createGuardianBashOperations({
		sandboxOperations,
		localOperations,
		reviewer: reviewer("allow"),
	});
	const { chunks, options } = collectingExecOptions();

	const result = await gate.exec("npm test", "/tmp", options);
	const output = Buffer.concat(chunks).toString("utf8");

	assert.equal(result.exitCode, 0);
	assert.equal(localCalls, 1);
	assert.match(output, /Auto-review allowed one escalated retry/);
	assert.match(output, /local ok/);
});

test("fails closed when reviewer throws", async () => {
	let localCalled = false;
	const sandboxOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			options.onData(Buffer.from("permission denied"));
			return { exitCode: 1 };
		},
	};
	const localOperations: BashOperations = {
		async exec() {
			localCalled = true;
			return { exitCode: 0 };
		},
	};

	const gate = createGuardianBashOperations({
		sandboxOperations,
		localOperations,
		reviewer: {
			async review() {
				throw new Error("reviewer unavailable");
			},
		},
	});
	const { chunks, options } = collectingExecOptions();

	const result = await gate.exec("cat ~/.ssh/id_rsa", "/tmp", options);
	const output = Buffer.concat(chunks).toString("utf8");

	assert.equal(result.exitCode, 1);
	assert.equal(localCalled, false);
	assert.match(
		output,
		/Auto-review failed closed; escalated retry was not run/,
	);
	assert.match(output, /Review failure: Reviewer failed: reviewer unavailable/);
	assert.doesNotMatch(output, /Auto-review denied/);
});

test("writes audit events for review request and decision", async () => {
	const sandboxOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			options.onData(Buffer.from("permission denied"));
			return { exitCode: 1 };
		},
	};
	const localOperations: BashOperations = {
		async exec() {
			return { exitCode: 0 };
		},
	};
	const { events, logger } = collectingAuditLogger();
	const gate = createGuardianBashOperations({
		sandboxOperations,
		localOperations,
		reviewer: reviewer("deny"),
		auditLogger: logger,
	});
	const { options } = collectingExecOptions();

	await gate.exec("cat ~/.ssh/id_rsa", "/tmp", options);

	assert.equal(events.length, 2);
	assert.equal(events[0].type, "review_requested");
	assert.equal(events[1].type, "review_decided");
	assert.equal(events[0].actionHash, events[1].actionHash);
	assert.equal(
		events[0].request.retryReason,
		"filesystem permission denied by sandbox",
	);
});

test("prints circuit breaker warning after repeated denials", async () => {
	const sandboxOperations: BashOperations = {
		async exec(_command, _cwd, options) {
			options.onData(Buffer.from("permission denied"));
			return { exitCode: 1 };
		},
	};
	const localOperations: BashOperations = {
		async exec() {
			return { exitCode: 0 };
		},
	};
	const { events, logger } = collectingAuditLogger();
	const gate = createGuardianBashOperations({
		sandboxOperations,
		localOperations,
		reviewer: reviewer("deny"),
		denialBreaker: new DenialBreaker({
			consecutiveLimit: 2,
			windowLimit: 10,
			windowSize: 50,
		}),
		auditLogger: logger,
	});

	let lastOutput = "";
	for (let index = 0; index < 2; index += 1) {
		const { chunks, options } = collectingExecOptions();
		await gate.exec("cat /safe/fake", "/tmp", options);
		lastOutput = Buffer.concat(chunks).toString("utf8");
	}

	assert.match(lastOutput, /Denial circuit breaker tripped/);
	assert.match(lastOutput, /2 consecutive/);
	assert.equal(events.at(-1)?.type, "denial_breaker_tripped");
});
