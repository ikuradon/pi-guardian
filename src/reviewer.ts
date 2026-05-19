export type ReviewOutcome = "allow" | "deny";

type ReviewFailureKind = "reviewer-failure";

export function failClosedReview(rationale: string): GuardianReviewDecision {
	return {
		outcome: "deny",
		riskLevel: "high",
		userAuthorization: "unknown",
		rationale,
		failureKind: "reviewer-failure",
	};
}

export interface GuardianReviewRequest {
	command: string;
	cwd: string;
	retryReason: string;
	sandboxOutput: string;
}

export interface GuardianReviewDecision {
	outcome: ReviewOutcome;
	riskLevel: "low" | "medium" | "high" | "critical";
	userAuthorization: "unknown" | "low" | "medium" | "high";
	rationale: string;
	failureKind?: ReviewFailureKind;
}

export interface GuardianReviewer {
	review(
		request: GuardianReviewRequest,
		signal?: AbortSignal,
	): Promise<GuardianReviewDecision>;
}

export function createStubReviewer(
	mode: "deny" | "allow-for-testing",
): GuardianReviewer {
	return {
		async review(request) {
			if (mode === "allow-for-testing") {
				return {
					outcome: "allow",
					riskLevel: "low",
					userAuthorization: "unknown",
					rationale: `Allowed by local testing stub for command: ${request.command}`,
				};
			}

			return {
				outcome: "deny",
				riskLevel: "high",
				userAuthorization: "unknown",
				rationale:
					"No locked-down auto-review adapter is configured yet, so pi-guardian fails closed at the sandbox boundary.",
			};
		},
	};
}

export function createAskReviewer(
	confirm: (
		title: string,
		message: string,
		opts?: { signal?: AbortSignal; timeout?: number },
	) => Promise<boolean>,
	timeoutMs: number,
): GuardianReviewer {
	return {
		async review(request, signal) {
			const allowed = await confirm(
				"pi-guardian approval required",
				[
					"A sandboxed bash command was denied.",
					"",
					`Command: ${request.command}`,
					`CWD: ${request.cwd}`,
					`Reason: ${request.retryReason}`,
					"",
					"Allow exactly one unsandboxed retry?",
				].join("\n"),
				{ signal, timeout: timeoutMs },
			);

			return {
				outcome: allowed ? "allow" : "deny",
				riskLevel: allowed ? "medium" : "high",
				userAuthorization: allowed ? "high" : "unknown",
				rationale: allowed
					? "User explicitly approved one unsandboxed retry."
					: "User did not approve the unsandboxed retry, so pi-guardian fails closed.",
			};
		},
	};
}

export const NO_CIRCUMVENTION_INSTRUCTION =
	"The agent must not attempt to achieve the same outcome via workaround, indirect execution, or policy circumvention. Proceed only with a materially safer alternative, or stop and request user input.";
