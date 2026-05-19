import { strict as assert } from "node:assert";
import test from "node:test";
import { createAskReviewer } from "../src/reviewer.js";

test("ask reviewer allows when user confirms", async () => {
	const reviewer = createAskReviewer(async () => true, 1000);

	const decision = await reviewer.review({
		command: "cat secret.txt",
		cwd: "/workspace",
		retryReason: "sandbox denied read",
		sandboxOutput: "deny",
	});

	assert.equal(decision.outcome, "allow");
	assert.equal(decision.userAuthorization, "high");
});

test("ask reviewer denies when user does not confirm", async () => {
	const reviewer = createAskReviewer(async () => false, 1000);

	const decision = await reviewer.review({
		command: "cat secret.txt",
		cwd: "/workspace",
		retryReason: "sandbox denied read",
		sandboxOutput: "deny",
	});

	assert.equal(decision.outcome, "deny");
	assert.equal(decision.userAuthorization, "unknown");
});

test("ask reviewer passes timeout and abort signal to confirmation", async () => {
	const controller = new AbortController();
	let observedTimeout: number | undefined;
	let observedSignal: AbortSignal | undefined;
	const reviewer = createAskReviewer(async (_title, _message, opts) => {
		observedTimeout = opts?.timeout;
		observedSignal = opts?.signal;
		return false;
	}, 1234);

	await reviewer.review(
		{
			command: "cat secret.txt",
			cwd: "/workspace",
			retryReason: "sandbox denied read",
			sandboxOutput: "deny",
		},
		controller.signal,
	);

	assert.equal(observedTimeout, 1234);
	assert.equal(observedSignal, controller.signal);
});
