import test from "node:test";
import assert from "node:assert/strict";
import { buildBoundedTranscript } from "../src/transcript.js";

function messageEntry(message: unknown) {
	return {
		type: "message",
		id: crypto.randomUUID(),
		parentId: null,
		timestamp: new Date().toISOString(),
		message,
	} as never;
}

test("buildBoundedTranscript renders user assistant and tool evidence", () => {
	const transcript = buildBoundedTranscript([
		messageEntry({ role: "user", content: "Run the tests", timestamp: 1 }),
		messageEntry({
			role: "assistant",
			content: [
				{ type: "text", text: "I will run tests" },
				{ type: "toolCall", name: "bash", arguments: { command: "npm test" } },
			],
			timestamp: 2,
		}),
		messageEntry({
			role: "toolResult",
			toolName: "bash",
			isError: true,
			content: [{ type: "text", text: "permission denied" }],
			timestamp: 3,
		}),
	]);

	assert.match(transcript ?? "", /user: Run the tests/);
	assert.match(transcript ?? "", /assistant: I will run tests/);
	assert.match(transcript ?? "", /tool call bash/);
	assert.match(
		transcript ?? "",
		/tool bash result \(error\): permission denied/,
	);
});

test("buildBoundedTranscript respects entry and char budgets", () => {
	const transcript = buildBoundedTranscript(
		[
			messageEntry({ role: "user", content: "first", timestamp: 1 }),
			messageEntry({ role: "user", content: "second", timestamp: 2 }),
			messageEntry({
				role: "user",
				content: "third ".repeat(50),
				timestamp: 3,
			}),
		],
		{ maxEntries: 2, maxChars: 80, maxCharsPerEntry: 40 },
	);

	assert.doesNotMatch(transcript ?? "", /first/);
	assert.match(transcript ?? "", /pi-guardian-truncated/);
	assert.ok((transcript ?? "").length <= 80);
});
