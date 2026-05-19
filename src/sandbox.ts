import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
	SandboxManager,
	type SandboxRuntimeConfig,
} from "@anthropic-ai/sandbox-runtime";
import type { BashOperations } from "@earendil-works/pi-coding-agent";

export interface SandboxRuntimeState {
	initialized: boolean;
	enabled: boolean;
}

export async function initializeSandbox(
	config: SandboxRuntimeConfig,
): Promise<SandboxRuntimeState> {
	if (process.platform !== "darwin" && process.platform !== "linux") {
		return { initialized: false, enabled: false };
	}

	await SandboxManager.initialize(config);
	return { initialized: true, enabled: true };
}

export async function resetSandbox(): Promise<void> {
	await SandboxManager.reset();
}

export function createSandboxedBashOperations(): BashOperations {
	return {
		async exec(command, cwd, { onData, signal, timeout, env }) {
			if (!existsSync(cwd)) {
				throw new Error(`Working directory does not exist: ${cwd}`);
			}

			const wrappedCommand = await SandboxManager.wrapWithSandbox(command);

			return new Promise((resolve, reject) => {
				const child = spawn("bash", ["-c", wrappedCommand], {
					cwd,
					detached: true,
					env,
					stdio: ["ignore", "pipe", "pipe"],
				});

				let timedOut = false;
				let timeoutHandle: NodeJS.Timeout | undefined;

				if (timeout !== undefined && timeout > 0) {
					timeoutHandle = setTimeout(() => {
						timedOut = true;
						killChildTree(child.pid);
					}, timeout * 1000);
				}

				child.stdout?.on("data", onData);
				child.stderr?.on("data", onData);

				const onAbort = () => killChildTree(child.pid);
				signal?.addEventListener("abort", onAbort, { once: true });

				child.on("error", (error) => {
					cleanup();
					reject(error);
				});

				child.on("close", (code) => {
					cleanup();
					if (signal?.aborted) {
						reject(new Error("aborted"));
					} else if (timedOut) {
						reject(new Error(`timeout:${timeout}`));
					} else {
						resolve({ exitCode: code });
					}
				});

				function cleanup() {
					if (timeoutHandle) clearTimeout(timeoutHandle);
					signal?.removeEventListener("abort", onAbort);
				}
			});
		},
	};
}

function killChildTree(pid: number | undefined): void {
	if (!pid) return;
	try {
		process.kill(-pid, "SIGKILL");
	} catch {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Process already exited.
		}
	}
}

const SANDBOX_DENIAL_RULES: Array<{ reason: string; patterns: RegExp[] }> = [
	{
		reason: "macOS sandbox violation",
		patterns: [
			/<sandbox_violations>[\s\S]*?<\/sandbox_violations>/i,
			/Sandbox:\s+.+\bdeny\b/i,
			/sandbox-exec:\s+.+/i,
		],
	},
	{
		reason: "network blocked by sandbox allowlist",
		patterns: [
			/Connection blocked by network allowlist/i,
			/X-Proxy-Error:\s*blocked-by-allowlist/i,
			/blocked-by-allowlist/i,
			/HTTP request blocked to .+/i,
			/Connection blocked to .+/i,
		],
	},
	{
		reason: "Linux sandbox boundary denial",
		patterns: [/\bbwrap:\s*.+/i, /bubblewrap/i, /\bEPERM\b/i],
	},
	{
		reason: "filesystem permission denied by sandbox",
		patterns: [/Permission denied/i, /EACCES/i],
	},
	{
		reason: "sandbox boundary denied operation",
		patterns: [/Operation not permitted/i],
	},
];

export function detectSandboxDenial(output: string): string | undefined {
	if (!output.trim()) return undefined;
	const normalized = output.trim();
	const matched = SANDBOX_DENIAL_RULES.find((rule) =>
		rule.patterns.some((pattern) => pattern.test(normalized)),
	);
	return matched?.reason;
}
