// Simple in-memory token usage tracker

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface TokenLog {
  timestamp: number;
  provider: string;
  model: string;
  purpose: string; // "narration" | "opening" | "ending"
  usage: TokenUsage;
  latencyMs: number;
}

const globalTracker = globalThis as unknown as {
  __storyforge_token_logs?: TokenLog[];
  __storyforge_token_totals?: TokenUsage;
};

function ensureInit() {
  if (!globalTracker.__storyforge_token_logs) {
    globalTracker.__storyforge_token_logs = [];
    globalTracker.__storyforge_token_totals = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }
}

export function logTokenUsage(entry: Omit<TokenLog, "timestamp">): void {
  ensureInit();
  globalTracker.__storyforge_token_logs!.push({ ...entry, timestamp: Date.now() });
  const totals = globalTracker.__storyforge_token_totals!;
  totals.promptTokens += entry.usage.promptTokens;
  totals.completionTokens += entry.usage.completionTokens;
  totals.totalTokens += entry.usage.totalTokens;
}

export function getTokenLogs(): TokenLog[] {
  ensureInit();
  return globalTracker.__storyforge_token_logs!;
}

export function getTokenTotals(): TokenUsage {
  ensureInit();
  return { ...globalTracker.__storyforge_token_totals! };
}

export function resetTokenTracker(): void {
  globalTracker.__storyforge_token_logs = [];
  globalTracker.__storyforge_token_totals = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}
