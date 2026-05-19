import test from "node:test";
import assert from "node:assert/strict";
import { parseGuardianDecision } from "../src/decision-parser.js";

test("parseGuardianDecision accepts strict allow JSON", () => {
	const decision = parseGuardianDecision(
		JSON.stringify({
			outcome: "allow",
			riskLevel: "low",
			userAuthorization: "medium",
			rationale: "User explicitly asked to run tests.",
		}),
	);

	assert.deepEqual(decision, {
		outcome: "allow",
		riskLevel: "low",
		userAuthorization: "medium",
		rationale: "User explicitly asked to run tests.",
	});
});

test("parseGuardianDecision extracts JSON from surrounding text", () => {
	const decision = parseGuardianDecision(
		'result:\n{"outcome":"deny","rationale":"too risky"}\n',
	);

	assert.equal(decision.outcome, "deny");
	assert.equal(decision.riskLevel, "high");
	assert.equal(decision.userAuthorization, "unknown");
	assert.equal(decision.rationale, "too risky");
});

test("parseGuardianDecision fails closed for invalid output", () => {
	const decision = parseGuardianDecision("not json");

	assert.equal(decision.outcome, "deny");
	assert.equal(decision.riskLevel, "high");
	assert.match(decision.rationale, /did not contain a JSON object/);
});
