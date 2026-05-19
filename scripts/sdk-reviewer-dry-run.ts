import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import {
	createSdkReviewer,
	type SdkReviewSession,
	type SdkReviewSessionFactory,
} from "../src/sdk-reviewer.js";

const response = process.argv.includes("--allow")
	? {
			outcome: "allow",
			riskLevel: "low",
			userAuthorization: "medium",
			rationale: "Dry-run fake reviewer allowed this low-risk request.",
		}
	: {
			outcome: "deny",
			riskLevel: "high",
			userAuthorization: "unknown",
			rationale:
				"Dry-run fake reviewer denied this request without calling a model.",
		};

const fakeModel = { provider: "dry-run", id: "fake-model" } as never;
const fakeModelRegistry = {
	find(provider: string, modelId: string) {
		return provider === "dry-run" && modelId === "fake-model"
			? fakeModel
			: undefined;
	},
} as never;

let capturedPrompt = "";

const sessionFactory: SdkReviewSessionFactory = async () => {
	let listener: ((event: AgentSessionEvent) => void) | undefined;
	const session: SdkReviewSession = {
		subscribe(next) {
			listener = next;
			return () => {
				listener = undefined;
			};
		},
		async prompt(promptText) {
			capturedPrompt = promptText;
			listener?.({
				type: "message_update",
				assistantMessageEvent: {
					type: "text_delta",
					delta: JSON.stringify(response),
				},
			} as AgentSessionEvent);
		},
		async abort() {},
		dispose() {},
	};
	return session;
};

const reviewer = createSdkReviewer({
	cwd: process.cwd(),
	modelRegistry: fakeModelRegistry,
	modelPattern: "dry-run/fake-model",
	thinking: "low",
	timeoutMs: 1000,
	transcriptProvider: () =>
		"user: dry-run harness should not call a real model",
	sessionFactory,
});

const decision = await reviewer.review({
	command: "cat /tmp/pi-guardian-smoke-denied/secret.txt",
	cwd: process.cwd(),
	retryReason: "sandbox boundary denied operation",
	sandboxOutput:
		"cat: /tmp/pi-guardian-smoke-denied/secret.txt: Operation not permitted",
});

console.log(
	JSON.stringify(
		{
			mode: "sdk-reviewer-dry-run",
			realModelCalled: false,
			decision,
			promptContainsTranscript: capturedPrompt.includes("TRANSCRIPT START"),
			promptContainsApprovalRequest: capturedPrompt.includes(
				"APPROVAL REQUEST START",
			),
			promptLength: capturedPrompt.length,
		},
		null,
		2,
	),
);
