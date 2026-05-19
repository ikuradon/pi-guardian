import {
	createBashTool,
	type BashOperations,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";
import {
	createJsonlAuditLogger,
	resolveAuditLogPath,
	type AuditLogger,
} from "./audit-log.js";
import { loadGuardianConfig, type GuardianConfig } from "./config.js";
import { DenialBreaker } from "./denial-breaker.js";
import { createGuardianBashOperations } from "./gate.js";
import {
	createAskReviewer,
	createStubReviewer,
	type GuardianReviewer,
} from "./reviewer.js";
import { createSdkReviewer } from "./sdk-reviewer.js";
import { createTranscriptProvider } from "./transcript.js";
import {
	initializeSandbox,
	resetSandbox,
	type SandboxRuntimeState,
} from "./sandbox.js";

export default function guardianExtension(pi: ExtensionAPI) {
	pi.registerFlag("no-guardian", {
		description: "Disable pi-guardian sandbox boundary gate",
		type: "boolean",
		default: false,
	});

	let config: GuardianConfig | undefined;
	let sandboxState: SandboxRuntimeState = {
		initialized: false,
		enabled: false,
	};
	let reviewer: GuardianReviewer = createStubReviewer("deny");
	let denialBreaker = new DenialBreaker();
	let auditLogger: AuditLogger | undefined;

	const localCwd = process.cwd();
	const baseBash = createBashTool(localCwd);

	pi.registerTool({
		...baseBash,
		label: "bash (guardian)",
		async execute(id, params, signal, onUpdate) {
			if (!isGuardianActive()) {
				return createBashTool(localCwd).execute(id, params, signal, onUpdate);
			}

			const guardedBash = createBashTool(localCwd, {
				operations: createGuardianBashOperations({
					reviewer,
					denialBreaker,
					auditLogger,
				}),
			});
			return guardedBash.execute(id, params, signal, onUpdate);
		},
	});

	pi.on("user_bash", () => {
		if (!isGuardianActive()) return undefined;
		return {
			operations: createGuardianBashOperations({
				reviewer,
				denialBreaker,
				auditLogger,
			}) satisfies BashOperations,
		};
	});

	pi.on("session_start", async (_event, ctx) => {
		config = loadGuardianConfig(ctx.cwd);
		reviewer = createReviewer(config, ctx);
		denialBreaker = new DenialBreaker(config.denialBreaker);
		auditLogger = createJsonlAuditLogger({
			enabled: config.auditLog.enabled,
			path: resolveAuditLogPath(ctx.cwd, config.auditLog.path),
		});

		if (pi.getFlag("no-guardian") || !config.enabled) {
			sandboxState = { initialized: false, enabled: false };
			ctx.ui.notify("pi-guardian disabled", "info");
			return;
		}

		if (!config.sandbox.enabled) {
			sandboxState = { initialized: false, enabled: false };
			ctx.ui.notify("pi-guardian sandbox disabled by config", "warning");
			return;
		}

		try {
			sandboxState = await initializeSandbox(config.sandbox);
			if (sandboxState.enabled) {
				ctx.ui.setStatus(
					"guardian",
					ctx.ui.theme.fg("accent", "🛡 Guardian sandbox"),
				);
				ctx.ui.notify("pi-guardian initialized", "info");
			} else {
				ctx.ui.notify(
					`pi-guardian sandbox is not supported on ${process.platform}`,
					"warning",
				);
			}
		} catch (error) {
			sandboxState = { initialized: false, enabled: false };
			ctx.ui.notify(
				`pi-guardian initialization failed: ${formatError(error)}`,
				"error",
			);
		}
	});

	pi.on("session_shutdown", async () => {
		if (!sandboxState.initialized) return;
		await resetSandbox().catch(() => undefined);
		sandboxState = { initialized: false, enabled: false };
	});

	pi.registerCommand("guardian", {
		description: "Show pi-guardian status",
		handler: async (_args, ctx) => {
			const lines = [
				"pi-guardian status:",
				`  active: ${isGuardianActive()}`,
				`  sandbox initialized: ${sandboxState.initialized}`,
				`  sandbox enabled: ${sandboxState.enabled}`,
				`  reviewer mode: ${config?.reviewer.mode ?? "unknown"}`,
				`  reviewer model: ${config?.reviewer.model ?? "default"}`,
				`  prefer codex auto-review: ${config?.reviewer.preferCodexAutoReview ?? false}`,
				`  reviewer thinking: ${config?.reviewer.thinking ?? "low"}`,
				`  denial breaker: ${config?.denialBreaker.consecutiveLimit ?? "?"} consecutive / ${config?.denialBreaker.windowLimit ?? "?"} in ${config?.denialBreaker.windowSize ?? "?"}`,
				`  audit log: ${config?.auditLog.enabled ? config.auditLog.path : "disabled"}`,
			];
			ctx.ui.notify(lines.join("\n"), "info");
		},
	});

	function isGuardianActive(): boolean {
		return Boolean(
			config?.enabled &&
				config.sandbox.enabled &&
				sandboxState.enabled &&
				!pi.getFlag("no-guardian"),
		);
	}
}

function createReviewer(
	config: GuardianConfig,
	ctx: Parameters<Parameters<ExtensionAPI["on"]>[1]>[1],
): GuardianReviewer {
	if (config.reviewer.mode === "auto") {
		return createSdkReviewer({
			cwd: ctx.cwd,
			modelRegistry: ctx.modelRegistry,
			model: ctx.model,
			modelPattern: config.reviewer.model,
			preferCodexAutoReview: config.reviewer.preferCodexAutoReview,
			thinking: config.reviewer.thinking,
			timeoutMs: config.reviewer.timeoutMs,
			transcriptProvider: createTranscriptProvider(ctx.sessionManager),
		});
	}

	if (config.reviewer.mode === "ask") {
		return createAskReviewer(
			ctx.ui.confirm.bind(ctx.ui),
			config.reviewer.timeoutMs,
		);
	}

	return createStubReviewer(config.reviewer.mode);
}

function formatError(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
