import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { SandboxRuntimeConfig } from "@anthropic-ai/sandbox-runtime";
import {
	DEFAULT_DENIAL_BREAKER_OPTIONS,
	type DenialBreakerOptions,
} from "./denial-breaker.js";

export interface GuardianConfig {
	enabled: boolean;
	sandbox: SandboxRuntimeConfig & { enabled: boolean };
	reviewer: {
		/** Default is fail-closed. `allow-for-testing` is only for local retry-path tests. */
		mode: "deny" | "auto" | "ask" | "allow-for-testing";
		/** Optional model pattern. For `auto`, use `provider/model-id` or inherit current model when omitted. */
		model?: string;
		/** Prefer Codex's hidden approval-review model via openai-codex metadata, then fall back safely. */
		preferCodexAutoReview: boolean;
		thinking: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
		timeoutMs: number;
	};
	denialBreaker: DenialBreakerOptions;
	auditLog: {
		enabled: boolean;
		path: string;
	};
}

const DEFAULT_SANDBOX: SandboxRuntimeConfig = {
	network: {
		allowedDomains: [
			"npmjs.org",
			"*.npmjs.org",
			"registry.npmjs.org",
			"registry.yarnpkg.com",
			"pypi.org",
			"*.pypi.org",
			"github.com",
			"*.github.com",
			"api.github.com",
			"raw.githubusercontent.com",
		],
		deniedDomains: [],
	},
	filesystem: {
		denyRead: ["~/.ssh", "~/.aws", "~/.gnupg"],
		allowWrite: [".", "/tmp", "/private/tmp"],
		denyWrite: [".env", ".env.*", "*.pem", "*.key"],
	},
};

export const DEFAULT_CONFIG: GuardianConfig = {
	enabled: true,
	sandbox: {
		enabled: true,
		...DEFAULT_SANDBOX,
	},
	reviewer: {
		mode: "deny",
		preferCodexAutoReview: false,
		thinking: "low",
		timeoutMs: 20_000,
	},
	denialBreaker: DEFAULT_DENIAL_BREAKER_OPTIONS,
	auditLog: {
		enabled: true,
		path: ".pi/guardian-reviews.jsonl",
	},
};

function readJson(path: string): Partial<GuardianConfig> {
	if (!existsSync(path)) return {};
	try {
		return JSON.parse(readFileSync(path, "utf8")) as Partial<GuardianConfig>;
	} catch (error) {
		console.error(`[pi-guardian] Could not parse ${path}:`, error);
		return {};
	}
}

function mergeConfig(
	base: GuardianConfig,
	override: Partial<GuardianConfig>,
): GuardianConfig {
	return {
		...base,
		...override,
		sandbox: {
			...base.sandbox,
			...override.sandbox,
			network: {
				...base.sandbox.network,
				...override.sandbox?.network,
			},
			filesystem: {
				...base.sandbox.filesystem,
				...override.sandbox?.filesystem,
			},
		},
		reviewer: {
			...base.reviewer,
			...override.reviewer,
		},
		denialBreaker: {
			...base.denialBreaker,
			...override.denialBreaker,
		},
		auditLog: {
			...base.auditLog,
			...override.auditLog,
		},
	};
}

export function loadGuardianConfig(cwd: string): GuardianConfig {
	const globalPath = join(getAgentDir(), "extensions", "guardian.json");
	const projectPath = join(cwd, ".pi", "guardian.json");
	return mergeConfig(
		mergeConfig(DEFAULT_CONFIG, readJson(globalPath)),
		readJson(projectPath),
	);
}
