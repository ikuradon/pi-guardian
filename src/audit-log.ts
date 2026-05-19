import { createHash } from "node:crypto";
import { mkdir, appendFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type {
	GuardianReviewDecision,
	GuardianReviewRequest,
} from "./reviewer.js";

export interface AuditLogOptions {
	enabled: boolean;
	path: string;
}

export interface AuditLogger {
	log(event: GuardianAuditEvent): Promise<void>;
}

export type GuardianAuditEvent =
	| {
			type: "review_requested";
			actionHash: string;
			request: GuardianReviewRequest;
	  }
	| {
			type: "review_decided";
			actionHash: string;
			decision: GuardianReviewDecision;
	  }
	| {
			type: "denial_breaker_tripped";
			actionHash: string;
			consecutiveDenials: number;
			recentDenials: number;
			windowSize: number;
	  };

export function createActionHash(input: {
	command: string;
	cwd: string;
	retryReason: string;
}): string {
	return createHash("sha256")
		.update(JSON.stringify(input))
		.digest("hex")
		.slice(0, 16);
}

export function createJsonlAuditLogger(options: AuditLogOptions): AuditLogger {
	return {
		async log(event) {
			if (!options.enabled) return;
			const line = JSON.stringify({
				timestamp: new Date().toISOString(),
				...event,
			});
			await mkdir(dirname(options.path), { recursive: true });
			await appendFile(options.path, `${line}\n`, "utf8");
		},
	};
}

export function resolveAuditLogPath(
	cwd: string,
	configuredPath: string,
): string {
	return isAbsolute(configuredPath)
		? configuredPath
		: join(cwd, configuredPath);
}
