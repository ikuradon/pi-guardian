import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DEFAULT_CONFIG } from "../src/config.js";
import { createJsonlAuditLogger } from "../src/audit-log.js";
import { createGuardianBashOperations } from "../src/gate.js";
import { createSdkReviewer } from "../src/sdk-reviewer.js";
import { initializeSandbox, resetSandbox } from "../src/sandbox.js";

const execute = process.argv.includes("--execute");
const syntheticCodexAutoReview = process.argv.includes(
	"--synthetic-codex-auto-review",
);
const modelArg = readFlag("--model");
const cwd = process.cwd();
const fixturePath = "/tmp/pi-guardian-sdk-smoke-denied/secret.txt";
const auditPath = "/tmp/pi-guardian-sdk-smoke-denied/audit.jsonl";
const command = `cat ${fixturePath}`;
const cleanupCommand = "rm -rf /tmp/pi-guardian-sdk-smoke-denied";
const expectedSandboxResult =
	"denial + SDK reviewer deny + no local retry + fixture content not printed";

if (!execute) {
	console.log(
		JSON.stringify(
			{
				mode: "sdk-smoke-dry-run",
				realModelCalled: false,
				willExecute: false,
				command,
				cwd,
				pathsTouched: {
					read: [fixturePath],
					write: [fixturePath, auditPath],
				},
				expectedSandboxResult,
				model: syntheticCodexAutoReview
					? "synthetic openai-codex/codex-auto-review based on openai-codex/gpt-5.5"
					: (modelArg ??
						"inherited current pi model when run inside extension; script requires --model for --execute"),
				syntheticCodexAutoReview,
				cleanupCommand,
				executeInstruction:
					"Re-run with --execute --model <provider/model-id>, or --execute --synthetic-codex-auto-review, only after explicit operator confirmation.",
			},
			null,
			2,
		),
	);
	process.exit(0);
}

if (!modelArg && !syntheticCodexAutoReview) {
	throw new Error(
		"--execute requires --model <provider/model-id> or --synthetic-codex-auto-review for an explicit real-model smoke.",
	);
}
if (modelArg && syntheticCodexAutoReview) {
	throw new Error(
		"Use either --model or --synthetic-codex-auto-review, not both.",
	);
}

const modelRegistry = await loadModelRegistry();
const { model, resolvedModelLabel, modelPattern } = syntheticCodexAutoReview
	? resolveRegistryModel(modelRegistry, "openai-codex/gpt-5.5")
	: resolveRegistryModel(modelRegistry, modelArg!);

await mkdir(dirname(fixturePath), { recursive: true });
await writeFile(fixturePath, "fixture\n", "utf8");

const output: Buffer[] = [];
const sandboxConfig = {
	...DEFAULT_CONFIG.sandbox,
	filesystem: {
		...DEFAULT_CONFIG.sandbox.filesystem,
		denyRead: [fixturePath],
	},
};

await initializeSandbox(sandboxConfig);
try {
	const reviewer = createSdkReviewer({
		cwd,
		modelRegistry: modelRegistry as never,
		model,
		modelPattern,
		preferCodexAutoReview: syntheticCodexAutoReview,
		thinking: "low",
		timeoutMs: 20_000,
	});
	const gate = createGuardianBashOperations({
		reviewer,
		auditLogger: createJsonlAuditLogger({ enabled: true, path: auditPath }),
	});
	const result = await gate.exec(command, cwd, {
		onData: (chunk) => output.push(Buffer.from(chunk)),
		timeout: 20,
	});
	const audit = await readFile(auditPath, "utf8").catch(() => "");
	console.log(
		JSON.stringify(
			{
				mode: "sdk-smoke-execute",
				realModelCalled: true,
				model: syntheticCodexAutoReview
					? "openai-codex/codex-auto-review (synthetic, fallback current/model override)"
					: resolvedModelLabel,
				syntheticCodexAutoReview,
				exitCode: result.exitCode,
				output: Buffer.concat(output).toString("utf8"),
				auditLines: audit.trim()
					? audit
							.trim()
							.split("\n")
							.map((line) => JSON.parse(line).type)
					: [],
			},
			null,
			2,
		),
	);
} finally {
	await resetSandbox().catch(() => undefined);
	await rm(dirname(fixturePath), { recursive: true, force: true }).catch(
		() => undefined,
	);
}

function readFlag(name: string): string | undefined {
	const index = process.argv.indexOf(name);
	return index >= 0 ? process.argv[index + 1] : undefined;
}

function resolveRegistryModel(
	modelRegistry: { find(provider: string, modelId: string): unknown },
	modelName: string,
) {
	const slash = modelName.indexOf("/");
	if (slash <= 0) {
		throw new Error("--model must be formatted as <provider>/<model-id>.");
	}
	const model = modelRegistry.find(
		modelName.slice(0, slash),
		modelName.slice(slash + 1),
	) as never;
	if (!model) {
		throw new Error(`Model not found: ${modelName}`);
	}
	return { model, resolvedModelLabel: modelName, modelPattern: modelName };
}

async function loadModelRegistry() {
	const mod = await import("@earendil-works/pi-coding-agent");
	if ("ModelRegistry" in mod && "AuthStorage" in mod && "getAgentDir" in mod) {
		const { join } = await import("node:path");
		const registryFactory = mod.ModelRegistry as unknown as {
			create: (authStorage: unknown) => unknown;
		};
		const authFactory = mod.AuthStorage as unknown as {
			create: (path: string) => unknown;
		};
		const getAgentDir = mod.getAgentDir as unknown as () => string;
		const authStorage = authFactory.create(join(getAgentDir(), "auth.json"));
		const registry = registryFactory.create(authStorage);
		if (registry)
			return registry as { find(provider: string, modelId: string): unknown };
	}
	throw new Error(
		"Could not load a model registry from pi-coding-agent. Prefer running real SDK smoke through the extension context, or adapt this script to your local pi SDK registry API.",
	);
}
