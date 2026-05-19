import {
	createLocalBashOperations,
	type BashOperations,
} from "@earendil-works/pi-coding-agent";
import { createActionHash, type AuditLogger } from "./audit-log.js";
import { DenialBreaker } from "./denial-breaker.js";
import {
	detectSandboxDenial,
	createSandboxedBashOperations,
} from "./sandbox.js";
import {
	failClosedReview,
	NO_CIRCUMVENTION_INSTRUCTION,
	type GuardianReviewer,
} from "./reviewer.js";

export interface GuardianGateOptions {
	reviewer: GuardianReviewer;
	sandboxOperations?: BashOperations;
	localOperations?: BashOperations;
	denialBreaker?: DenialBreaker;
	auditLogger?: AuditLogger;
}

export function createGuardianBashOperations(
	options: GuardianGateOptions,
): BashOperations {
	const sandbox = options.sandboxOperations ?? createSandboxedBashOperations();
	const local = options.localOperations ?? createLocalBashOperations();
	const denialBreaker = options.denialBreaker ?? new DenialBreaker();
	const auditLogger = options.auditLogger;

	return {
		async exec(command, cwd, execOptions) {
			const chunks: Buffer[] = [];
			const teeOnData = (chunk: Buffer) => {
				chunks.push(Buffer.from(chunk));
				execOptions.onData(chunk);
			};

			try {
				const sandboxResult = await sandbox.exec(command, cwd, {
					...execOptions,
					onData: teeOnData,
				});
				const sandboxOutput = Buffer.concat(chunks).toString("utf8");
				const retryReason =
					sandboxResult.exitCode === 0
						? undefined
						: detectSandboxDenial(sandboxOutput);

				if (!retryReason) {
					return sandboxResult;
				}

				return reviewAndMaybeRetry({
					command,
					cwd,
					retryReason,
					sandboxOutput,
					execOptions,
					reviewer: options.reviewer,
					local,
					denialBreaker,
					auditLogger,
				});
			} catch (error) {
				if (
					error instanceof Error &&
					(error.message === "aborted" || error.message.startsWith("timeout:"))
				) {
					throw error;
				}

				const sandboxOutput = Buffer.concat(chunks).toString("utf8");
				const retryReason = detectSandboxDenial(
					`${sandboxOutput}\n${error instanceof Error ? error.message : String(error)}`,
				);
				if (!retryReason) {
					throw error;
				}

				return reviewAndMaybeRetry({
					command,
					cwd,
					retryReason,
					sandboxOutput,
					execOptions,
					reviewer: options.reviewer,
					local,
					denialBreaker,
					auditLogger,
				});
			}
		},
	};
}

async function reviewAndMaybeRetry({
	command,
	cwd,
	retryReason,
	sandboxOutput,
	execOptions,
	reviewer,
	local,
	denialBreaker,
	auditLogger,
}: {
	command: string;
	cwd: string;
	retryReason: string;
	sandboxOutput: string;
	execOptions: Parameters<BashOperations["exec"]>[2];
	reviewer: GuardianReviewer;
	local: BashOperations;
	denialBreaker: DenialBreaker;
	auditLogger?: AuditLogger;
}): Promise<{ exitCode: number | null }> {
	const actionHash = createActionHash({ command, cwd, retryReason });
	const reviewRequest = {
		command,
		cwd,
		retryReason,
		sandboxOutput,
	};

	execOptions.onData(
		Buffer.from(`\n[pi-guardian] Sandbox denial detected: ${retryReason}\n`),
	);
	await auditLogger
		?.log({ type: "review_requested", actionHash, request: reviewRequest })
		.catch(() => undefined);

	const decision = await reviewer
		.review(reviewRequest, execOptions.signal)
		.catch((error) =>
			failClosedReview(
				`Reviewer failed: ${error instanceof Error ? error.message : String(error)}`,
			),
		);

	await auditLogger
		?.log({ type: "review_decided", actionHash, decision })
		.catch(() => undefined);

	if (decision.outcome === "allow") {
		denialBreaker.recordAllowed();
		execOptions.onData(
			Buffer.from(
				`[pi-guardian] Auto-review allowed one escalated retry: ${decision.rationale}\n`,
			),
		);
		return local.exec(command, cwd, execOptions);
	}

	const breakerResult = denialBreaker.recordDenied();
	const failedClosed = decision.failureKind === "reviewer-failure";
	const lines = [
		failedClosed
			? "[pi-guardian] Auto-review failed closed; escalated retry was not run."
			: "[pi-guardian] Auto-review denied the escalated retry.",
		`Risk: ${decision.riskLevel}; authorization: ${decision.userAuthorization}`,
		failedClosed
			? `Review failure: ${decision.rationale}`
			: `Reason: ${decision.rationale}`,
		NO_CIRCUMVENTION_INSTRUCTION,
	];
	if (breakerResult.tripped) {
		await auditLogger
			?.log({
				type: "denial_breaker_tripped",
				actionHash,
				consecutiveDenials: breakerResult.consecutiveDenials,
				recentDenials: breakerResult.recentDenials,
				windowSize: breakerResult.windowSize,
			})
			.catch(() => undefined);
		lines.push(
			`[pi-guardian] Denial circuit breaker tripped (${breakerResult.consecutiveDenials} consecutive, ${breakerResult.recentDenials} in last ${breakerResult.windowSize} reviews).`,
		);
	}
	lines.push("");
	execOptions.onData(Buffer.from(lines.join("\n")));
	return { exitCode: 1 };
}
