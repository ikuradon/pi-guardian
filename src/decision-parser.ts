import { failClosedReview, type GuardianReviewDecision } from "./reviewer.js";

const RISK_LEVELS = new Set(["low", "medium", "high", "critical"]);
const AUTH_LEVELS = new Set(["unknown", "low", "medium", "high"]);

export function parseGuardianDecision(
	text: string | undefined,
): GuardianReviewDecision {
	if (!text?.trim()) {
		return failClosedReview("Reviewer returned an empty response.");
	}

	const jsonText = extractJsonObject(text);
	if (!jsonText) {
		return failClosedReview("Reviewer response did not contain a JSON object.");
	}

	try {
		const payload = JSON.parse(jsonText) as Partial<GuardianReviewDecision>;
		const outcome =
			payload.outcome === "allow"
				? "allow"
				: payload.outcome === "deny"
					? "deny"
					: undefined;
		if (!outcome) {
			return failClosedReview(
				"Reviewer response did not contain a valid outcome.",
			);
		}

		const riskLevel =
			typeof payload.riskLevel === "string" &&
			RISK_LEVELS.has(payload.riskLevel)
				? payload.riskLevel
				: outcome === "allow"
					? "low"
					: "high";
		const userAuthorization =
			typeof payload.userAuthorization === "string" &&
			AUTH_LEVELS.has(payload.userAuthorization)
				? payload.userAuthorization
				: "unknown";
		const rationale =
			typeof payload.rationale === "string" && payload.rationale.trim()
				? payload.rationale.trim()
				: outcome === "allow"
					? "Reviewer allowed the action."
					: "Reviewer denied the action.";

		return {
			outcome,
			riskLevel,
			userAuthorization,
			rationale,
		} as GuardianReviewDecision;
	} catch (error) {
		return failClosedReview(
			`Reviewer response was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

function extractJsonObject(text: string): string | undefined {
	const start = text.indexOf("{");
	const end = text.lastIndexOf("}");
	if (start === -1 || end === -1 || end <= start) return undefined;
	return text.slice(start, end + 1);
}
