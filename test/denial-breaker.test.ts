import test from "node:test";
import assert from "node:assert/strict";
import { DenialBreaker } from "../src/denial-breaker.js";

test("DenialBreaker trips after consecutive denials", () => {
	const breaker = new DenialBreaker({
		consecutiveLimit: 3,
		windowLimit: 10,
		windowSize: 50,
	});

	assert.equal(breaker.recordDenied().tripped, false);
	assert.equal(breaker.recordDenied().tripped, false);
	const result = breaker.recordDenied();

	assert.equal(result.tripped, true);
	if (result.tripped) {
		assert.equal(result.consecutiveDenials, 3);
		assert.equal(result.recentDenials, 3);
	}
});

test("DenialBreaker resets consecutive denials after allow", () => {
	const breaker = new DenialBreaker({
		consecutiveLimit: 3,
		windowLimit: 10,
		windowSize: 50,
	});

	assert.equal(breaker.recordDenied().tripped, false);
	assert.equal(breaker.recordDenied().tripped, false);
	breaker.recordAllowed();
	assert.equal(breaker.recordDenied().tripped, false);
	assert.equal(breaker.recordDenied().tripped, false);
});

test("DenialBreaker trips on rolling window denials", () => {
	const breaker = new DenialBreaker({
		consecutiveLimit: 100,
		windowLimit: 3,
		windowSize: 5,
	});

	assert.equal(breaker.recordDenied().tripped, false);
	breaker.recordAllowed();
	assert.equal(breaker.recordDenied().tripped, false);
	breaker.recordAllowed();
	const result = breaker.recordDenied();

	assert.equal(result.tripped, true);
	if (result.tripped) {
		assert.equal(result.recentDenials, 3);
		assert.equal(result.windowSize, 5);
	}
});
