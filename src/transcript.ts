import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";

export interface TranscriptOptions {
	maxEntries: number;
	maxChars: number;
	maxCharsPerEntry: number;
}

export const DEFAULT_TRANSCRIPT_OPTIONS: TranscriptOptions = {
	maxEntries: 24,
	maxChars: 12_000,
	maxCharsPerEntry: 1_500,
};

export type TranscriptProvider = () => string | undefined;

export interface TranscriptSessionReader {
	getBranch(): SessionEntry[];
}

export function createTranscriptProvider(
	sessionManager: TranscriptSessionReader,
	options: Partial<TranscriptOptions> = {},
): TranscriptProvider {
	const resolved = { ...DEFAULT_TRANSCRIPT_OPTIONS, ...options };
	return () => buildBoundedTranscript(sessionManager.getBranch(), resolved);
}

export function buildBoundedTranscript(
	entries: readonly SessionEntry[],
	options: TranscriptOptions = DEFAULT_TRANSCRIPT_OPTIONS,
): string | undefined {
	const rendered = entries
		.filter(
			(entry): entry is Extract<SessionEntry, { type: "message" }> =>
				entry.type === "message",
		)
		.map((entry) => renderMessage(entry.message))
		.filter((line): line is string => Boolean(line?.trim()));

	if (rendered.length === 0) return undefined;

	const recent = rendered
		.slice(-options.maxEntries)
		.map((line) => truncateMiddle(line, options.maxCharsPerEntry));
	const selected: string[] = [];
	let total = 0;
	for (let index = recent.length - 1; index >= 0; index -= 1) {
		const line = recent[index];
		const extra = line.length + (selected.length > 0 ? 1 : 0);
		if (total + extra > options.maxChars) break;
		selected.unshift(line);
		total += extra;
	}

	return selected.length > 0 ? selected.join("\n") : undefined;
}

function renderMessage(message: AgentMessage): string | undefined {
	switch (message.role) {
		case "user":
			return `user: ${contentToText(message.content)}`;
		case "assistant":
			return `assistant: ${contentToText(message.content)}`;
		case "toolResult":
			return `tool ${message.toolName} result${message.isError ? " (error)" : ""}: ${contentToText(message.content)}`;
		case "bashExecution":
			if (message.excludeFromContext) return undefined;
			return `bash execution: ${message.command}\n${message.output}`;
		case "custom":
			return `custom ${message.customType}: ${contentToText(message.content)}`;
		case "branchSummary":
			return `branch summary: ${message.summary}`;
		case "compactionSummary":
			return `compaction summary: ${message.summary}`;
		default:
			return undefined;
	}
}

function contentToText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((item) => {
			if (!item || typeof item !== "object") return "";
			const record = item as Record<string, unknown>;
			if (record.type === "text" && typeof record.text === "string")
				return record.text;
			if (record.type === "toolCall") {
				return `tool call ${String(record.name ?? "unknown")}: ${JSON.stringify(record.arguments ?? {})}`;
			}
			if (record.type === "image") return "[image omitted]";
			if (record.type === "thinking") return "";
			return "";
		})
		.filter(Boolean)
		.join("\n");
}

function truncateMiddle(value: string, maxChars: number): string {
	if (value.length <= maxChars) return value;
	const marker = `<pi-guardian-truncated omitted_chars="${value.length - maxChars}" />`;
	const available = Math.max(0, maxChars - marker.length);
	const headLength = Math.floor(available / 2);
	const tailLength = available - headLength;
	return `${value.slice(0, headLength)}${marker}${value.slice(value.length - tailLength)}`;
}
