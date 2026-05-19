import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	createActionHash,
	createJsonlAuditLogger,
	resolveAuditLogPath,
} from "../src/audit-log.js";

test("createActionHash is stable and bounded", () => {
	const input = {
		command: "cat ~/.ssh/id_rsa",
		cwd: "/tmp/project",
		retryReason: "filesystem permission denied by sandbox",
	};

	assert.equal(createActionHash(input), createActionHash(input));
	assert.match(createActionHash(input), /^[a-f0-9]{16}$/);
});

test("createJsonlAuditLogger appends timestamped JSONL events", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-guardian-audit-"));
	try {
		const path = join(dir, ".pi", "guardian-reviews.jsonl");
		const logger = createJsonlAuditLogger({ enabled: true, path });
		await logger.log({
			type: "review_requested",
			actionHash: "abc123",
			request: {
				command: "cat ~/.ssh/id_rsa",
				cwd: dir,
				retryReason: "filesystem permission denied by sandbox",
				sandboxOutput: "Permission denied",
			},
		});

		const [line] = (await readFile(path, "utf8")).trim().split("\n");
		const event = JSON.parse(line);
		assert.equal(event.type, "review_requested");
		assert.equal(event.actionHash, "abc123");
		assert.equal(event.request.command, "cat ~/.ssh/id_rsa");
		assert.match(event.timestamp, /^\d{4}-\d{2}-\d{2}T/);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("resolveAuditLogPath keeps absolute paths and roots relative paths at cwd", () => {
	assert.equal(
		resolveAuditLogPath("/repo", "/tmp/audit.jsonl"),
		"/tmp/audit.jsonl",
	);
	assert.equal(
		resolveAuditLogPath("/repo", ".pi/guardian-reviews.jsonl"),
		"/repo/.pi/guardian-reviews.jsonl",
	);
});
