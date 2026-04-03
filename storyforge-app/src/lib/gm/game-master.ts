/**
 * Game Master Module — GM 核心调度
 * 组装 context → 调用 LLM → 解析 JSON → 校验 → 返回
 */

import type { GMResponse, GMStateChanges, GMNewFact, GMNpcAction } from "../types/gm";
import type { GameState } from "../types/game-state";
import type { LoadedScenario } from "../types/scenario";
import type { LLMProvider } from "../types/llm";
import { assembleGMContext } from "./context-assembler";
import { validateGMResponse } from "./physics-validator";

/**
 * Consult the Game Master — the single entry point for all player actions.
 */
export async function consultGameMaster(
  playerInput: string,
  state: GameState,
  scenario: LoadedScenario,
  provider: LLMProvider | null,
  mode: "trial" | "commit"
): Promise<GMResponse> {
  // No LLM provider → fallback
  if (!provider) {
    return generateFallbackResponse(playerInput, mode);
  }

  const context = assembleGMContext(playerInput, state, scenario, mode);
  console.log(`[GM] Context assembled: ~${context.estimatedTokens} tokens estimated`);

  // Attempt with network retry
  let rawResponse: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      rawResponse = await provider.generate(context.userPrompt, context.systemPrompt);
      break;
    } catch (error) {
      const isNetwork = error instanceof Error &&
        (error.message.includes("ECONNRESET") || error.message.includes("fetch failed") || error.message.includes("network"));
      if (isNetwork && attempt < 2) {
        console.warn(`[GM] Network error (attempt ${attempt + 1}), retrying in ${(attempt + 1) * 800}ms...`);
        await new Promise((r) => setTimeout(r, (attempt + 1) * 800));
        continue;
      }
      console.error("[GM] LLM call failed:", error);
      return generateFallbackResponse(playerInput, mode);
    }
  }

  if (!rawResponse) return generateFallbackResponse(playerInput, mode);

  const parsed = extractJSON(rawResponse);

  if (!parsed) {
    console.warn("[GM] Failed to parse JSON from LLM response, retrying...");
    return await retryWithRepair(rawResponse, context, provider, state, scenario, mode, playerInput, "JSON 格式无效，请严格输出 JSON");
  }

  // Validate
  const validation = validateGMResponse(parsed, state, scenario);

  if (validation.warnings.length > 0) {
    console.log(`[GM] Validation warnings: ${validation.warnings.join("; ")}`);
  }

  // If no fatal errors (correctable errors are already fixed in sanitizedResponse)
  if (validation.valid || !validation.errors.some((e) => e.severity === "fatal")) {
    if (validation.errors.length > 0) {
      console.log(`[GM] Correctable issues fixed: ${validation.errors.map((e) => e.message).join("; ")}`);
    }
    return validation.sanitizedResponse;
  }

  // Fatal errors → retry with error context
  const fatalMessages = validation.errors.filter((e) => e.severity === "fatal").map((e) => e.message).join("；");
  console.warn(`[GM] Fatal validation errors: ${fatalMessages}, retrying...`);
  return await retryWithRepair(rawResponse, context, provider, state, scenario, mode, playerInput, fatalMessages);
}

/**
 * Retry with a repair prompt that tells the LLM what went wrong.
 */
async function retryWithRepair(
  previousResponse: string,
  context: { systemPrompt: string; userPrompt: string },
  provider: LLMProvider,
  state: GameState,
  scenario: LoadedScenario,
  mode: "trial" | "commit",
  playerInput: string,
  errorReason: string
): Promise<GMResponse> {
  try {
    const repairPrompt = `${context.userPrompt}

=== 重要修正 ===
你上一次的回复存在以下问题：${errorReason}
请严格输出 JSON 格式，不要有任何额外文字。
上次回复的前100字: ${previousResponse.slice(0, 100)}...
请重新回复玩家的输入：「${playerInput}」`;

    const retryResponse = await provider.generate(repairPrompt, context.systemPrompt);
    const parsed = extractJSON(retryResponse);

    if (!parsed) {
      console.error("[GM] Retry also failed to produce valid JSON");
      return generateFallbackResponse(playerInput, mode);
    }

    const validation = validateGMResponse(parsed, state, scenario);
    if (validation.valid) {
      return validation.sanitizedResponse;
    }

    console.error("[GM] Retry produced JSON but failed validation");
    return generateFallbackResponse(playerInput, mode);
  } catch (error) {
    console.error("[GM] Retry failed:", error);
    return generateFallbackResponse(playerInput, mode);
  }
}

/**
 * Extract JSON from LLM response. Handles:
 * - Clean JSON
 * - JSON wrapped in ```json ... ``` code fences
 * - JSON preceded/followed by prose text
 */
export function extractJSON(raw: string): GMResponse | null {
  if (!raw || raw.trim().length === 0) return null;

  let text = raw.trim();

  // Try 1: Parse directly
  try {
    return normalizeGMResponse(JSON.parse(text));
  } catch {
    // continue
  }

  // Try 2: Extract from code fence
  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
  if (fenceMatch) {
    try {
      return normalizeGMResponse(JSON.parse(fenceMatch[1].trim()));
    } catch {
      // continue
    }
  }

  // Try 3: Find first { and last }
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return normalizeGMResponse(JSON.parse(text.slice(firstBrace, lastBrace + 1)));
    } catch {
      // continue
    }
  }

  return null;
}

/**
 * Normalize partial or loosely-typed GM responses into a valid GMResponse shape.
 */
function normalizeGMResponse(obj: Record<string, unknown>): GMResponse {
  const stateChanges: GMStateChanges = {
    locationChanged: typeof obj.stateChanges === "object" && obj.stateChanges !== null
      ? (obj.stateChanges as Record<string, unknown>).locationChanged as string | undefined
      : undefined,
    discoveredClues: getStringArray(obj.stateChanges, "discoveredClues"),
    discoveredItems: getStringArray(obj.stateChanges, "discoveredItems"),
    flagsSet: getRecord(obj.stateChanges, "flagsSet"),
    npcEmotionChanges: getStringRecord(obj.stateChanges, "npcEmotionChanges"),
    newFacts: getNewFacts(obj.stateChanges),
    removedFacts: getStringArray(obj.stateChanges, "removedFacts"),
    npcActions: getNpcActions(obj.stateChanges),
  };

  return {
    narrative: typeof obj.narrative === "string" ? obj.narrative : "你的行动产生了一些效果。",
    stateChanges,
    npcDialogue: obj.npcDialogue && typeof obj.npcDialogue === "object"
      ? obj.npcDialogue as GMResponse["npcDialogue"]
      : undefined,
    skillChecks: Array.isArray(obj.skillChecks) ? obj.skillChecks : [],
    innerVoices: obj.innerVoices && typeof obj.innerVoices === "object"
      ? obj.innerVoices as Record<string, string>
      : undefined,
    requiresCommit: typeof obj.requiresCommit === "boolean" ? obj.requiresCommit : false,
  };
}

// Helper functions for safe extraction
function getStringArray(parent: unknown, key: string): string[] {
  if (!parent || typeof parent !== "object") return [];
  const val = (parent as Record<string, unknown>)[key];
  if (Array.isArray(val)) return val.filter((v): v is string => typeof v === "string");
  return [];
}

function getRecord(parent: unknown, key: string): Record<string, boolean> | undefined {
  if (!parent || typeof parent !== "object") return undefined;
  const val = (parent as Record<string, unknown>)[key];
  if (val && typeof val === "object" && !Array.isArray(val)) return val as Record<string, boolean>;
  return undefined;
}

function getStringRecord(parent: unknown, key: string): Record<string, string> | undefined {
  if (!parent || typeof parent !== "object") return undefined;
  const val = (parent as Record<string, unknown>)[key];
  if (val && typeof val === "object" && !Array.isArray(val)) return val as Record<string, string>;
  return undefined;
}

function getNewFacts(parent: unknown): GMNewFact[] | undefined {
  if (!parent || typeof parent !== "object") return undefined;
  const val = (parent as Record<string, unknown>).newFacts;
  if (!Array.isArray(val)) return undefined;
  return val.filter((f): f is GMNewFact =>
    f && typeof f === "object" && typeof (f as GMNewFact).id === "string"
  );
}

function getNpcActions(parent: unknown): GMNpcAction[] | undefined {
  if (!parent || typeof parent !== "object") return undefined;
  const val = (parent as Record<string, unknown>).npcActions;
  if (!Array.isArray(val)) return undefined;
  return val.filter((a): a is GMNpcAction =>
    a && typeof a === "object" && typeof (a as GMNpcAction).npcId === "string"
  );
}

/**
 * Fallback response when LLM is unavailable or returns invalid data.
 * Never consumes a turn (safe default).
 */
function generateFallbackResponse(playerInput: string, mode: "trial" | "commit"): GMResponse {
  return {
    narrative: `你说了「${playerInput}」。周围一切如常。应急灯的暗红色光晕在墙上缓慢游移，空气中弥漫着潮湿和灰尘的味道。\n\n暴风雪在窗外呼啸，偶尔有什么东西撞击着窗框。\n\n也许你可以试试别的方向。`,
    stateChanges: {
      discoveredClues: [],
      discoveredItems: [],
    },
    skillChecks: [],
    requiresCommit: false,
  };
}
