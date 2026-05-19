import test from "node:test";
import assert from "node:assert/strict";
import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import {
	createSdkReviewer,
	type SdkReviewSession,
	type SdkReviewSessionFactory,
} from "../src/sdk-reviewer.js";

const fakeModel = { provider: "test", id: "model" } as never;
const fakeCodexBaseModel = {
	provider: "openai-codex",
	id: "gpt-5.5",
	name: "GPT 5.5",
} as never;
const fakeModelRegistry = {
	find(provider: string, modelId: string) {
		if (provider === "test" && modelId === "model") return fakeModel;
		if (provider === "openai-codex" && modelId === "gpt-5.5") {
			return fakeCodexBaseModel;
		}
		return undefined;
	},
} as never;

const request = {
	command: "npm test",
	cwd: "/tmp/project",
	retryReason: "permission denied",
	sandboxOutput: "permission denied",
};

function createFakeSessionFactory(
	response: string,
	onPrompt?: (prompt: string) => void,
): SdkReviewSessionFactory {
	return async () => {
		let listener: ((event: AgentSessionEvent) => void) | undefined;
		const session: SdkReviewSession = {
			subscribe(next) {
				listener = next;
				return () => {
					listener = undefined;
				};
			},
			async prompt(promptText) {
				assert.match(promptText, /APPROVAL REQUEST START/);
				onPrompt?.(promptText);
				listener?.({
					type: "message_update",
					assistantMessageEvent: { type: "text_delta", delta: response },
				} as AgentSessionEvent);
			},
			async abort() {},
			dispose() {},
		};
		return session;
	};
}

test("SDK reviewer parses successful session response", async () => {
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: fakeModel,
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: createFakeSessionFactory(
			JSON.stringify({
				outcome: "allow",
				riskLevel: "low",
				userAuthorization: "medium",
				rationale: "Tests are authorized.",
			}),
		),
	});

	const decision = await reviewer.review(request);

	assert.equal(decision.outcome, "allow");
	assert.equal(decision.riskLevel, "low");
	assert.equal(decision.userAuthorization, "medium");
});

test("SDK reviewer fails closed when response is invalid", async () => {
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: fakeModel,
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: createFakeSessionFactory("not json"),
	});

	const decision = await reviewer.review(request);

	assert.equal(decision.outcome, "deny");
	assert.match(decision.rationale, /did not contain a JSON object/);
});

test("SDK reviewer fails closed when no model is available", async () => {
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: undefined,
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: createFakeSessionFactory("should not run"),
	});

	const decision = await reviewer.review(request);

	assert.equal(decision.outcome, "deny");
	assert.match(decision.rationale, /no model available/);
});

test("SDK reviewer prefers synthetic codex-auto-review before fallback", async () => {
	const attemptedModels: string[] = [];
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: fakeModel,
		preferCodexAutoReview: true,
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: async (input) => {
			attemptedModels.push(`${input.model.provider}/${input.model.id}`);
			return createFakeSessionFactory('{"outcome":"deny","rationale":"no"}')(
				input,
			);
		},
	});

	const decision = await reviewer.review(request);

	assert.equal(decision.outcome, "deny");
	assert.deepEqual(attemptedModels, ["openai-codex/codex-auto-review"]);
});

test("SDK reviewer falls back to current model when synthetic codex-auto-review fails", async () => {
	const attemptedModels: string[] = [];
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: fakeModel,
		preferCodexAutoReview: true,
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: async (input) => {
			attemptedModels.push(`${input.model.provider}/${input.model.id}`);
			if (input.model.id === "codex-auto-review") {
				throw new Error("model rejected");
			}
			return createFakeSessionFactory(
				'{"outcome":"allow","rationale":"fallback ok"}',
			)(input);
		},
	});

	const decision = await reviewer.review(request);

	assert.equal(decision.outcome, "allow");
	assert.deepEqual(attemptedModels, [
		"openai-codex/codex-auto-review",
		"test/model",
	]);
});

test("SDK reviewer resolves explicit provider/model pattern", async () => {
	let factoryCalled = false;
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		modelPattern: "test/model",
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: async (input) => {
			factoryCalled = true;
			assert.equal(input.model, fakeModel);
			return createFakeSessionFactory('{"outcome":"deny","rationale":"no"}')(
				input,
			);
		},
	});

	const decision = await reviewer.review(request);

	assert.equal(factoryCalled, true);
	assert.equal(decision.outcome, "deny");
});

test("SDK reviewer fails closed when session factory throws", async () => {
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: fakeModel,
		thinking: "low",
		timeoutMs: 1000,
		sessionFactory: async () => {
			throw new Error("factory exploded");
		},
	});

	const decision = await reviewer.review(request);

	assert.equal(decision.outcome, "deny");
	assert.match(decision.rationale, /factory exploded/);
});

test("SDK reviewer includes bounded transcript when provided", async () => {
	let prompt = "";
	const reviewer = createSdkReviewer({
		cwd: "/tmp/project",
		modelRegistry: fakeModelRegistry,
		model: fakeModel,
		thinking: "low",
		timeoutMs: 1000,
		transcriptProvider: () => "user: please run tests",
		sessionFactory: createFakeSessionFactory(
			'{"outcome":"deny","rationale":"no"}',
			(value) => {
				prompt = value;
			},
		),
	});

	await reviewer.review(request);

	assert.match(prompt, /TRANSCRIPT START/);
	assert.match(prompt, /user: please run tests/);
	assert.match(prompt, /APPROVAL REQUEST START/);
});
