import type { ParsedAction, Resolution, SkillCheckResult, FailedCheck } from "@/lib/types/action";
import type { LoadedScenario, Location, Clue, NPC, DialogueHint, SkillCheck, Thought } from "@/lib/types/scenario";
import type { GameState } from "@/lib/types/game-state";
import { findLocation, findNPC, findClue, findItem, findNPCsAtLocation } from "@/lib/scenario/loader";

const BASE_DANGER_PER_ROUND = 3;
const SEARCH_DANGER = 2;
const OBSERVE_DANGER = 0;
const TRUTH_PER_CLUE = 10;
const FAILURE_DANGER_BONUS = 2;

// Default requiresCommit by action type
const COMMIT_ACTIONS = new Set(["move", "search", "use_item", "think"]);
const FREE_ACTION_SET = new Set(["observe", "interact"]);

export function resolve(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  let resolution: Resolution;

  switch (action.type) {
    case "observe":
      resolution = resolveObserve(action, state, scenario);
      break;
    case "move":
      resolution = resolveMove(action, state, scenario);
      break;
    case "search":
      resolution = resolveSearch(action, state, scenario);
      break;
    case "talk":
      resolution = resolveTalk(action, state, scenario);
      break;
    case "use_item":
      resolution = resolveUseItem(action, state, scenario);
      break;
    case "think":
      resolution = resolveThink(action, state, scenario);
      break;
    case "interact":
    default:
      resolution = resolveInteract(action, state, scenario);
      break;
  }

  // Set default requiresCommit if not explicitly set
  if (resolution.requiresCommit === undefined) {
    resolution.requiresCommit = COMMIT_ACTIONS.has(action.type);
  }

  return resolution;
}

function resolveObserve(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const location = findLocation(scenario, state.currentLocation);
  const npcsHere = findNPCsAtLocation(scenario, state.currentLocation);
  const discoveredClues: string[] = [];
  const privateResults: string[] = [];
  const skillCheckResults: SkillCheckResult[] = [];
  const newFailedChecks: FailedCheck[] = [];

  // Check for observation-discoverable clues at this location
  for (const clue of scenario.clues) {
    if (
      clue.location === state.currentLocation &&
      clue.discoveryMethod === "observation" &&
      !state.discoveredClues.includes(clue.id) &&
      meetsPrerequisites(clue, state)
    ) {
      if (!clue.skillCheck) {
        // No skill check needed
        discoveredClues.push(clue.id);
        privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
      } else {
        const checkId = `clue_${clue.id}_${clue.skillCheck.skill}`;
        const { passed, result } = performSkillCheck(clue.skillCheck, state, checkId);
        skillCheckResults.push(result);
        if (passed) {
          discoveredClues.push(clue.id);
          privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
          // Remove from failedChecks if it was there
          if (state.failedChecks) {
            const idx = state.failedChecks.findIndex((fc) => fc.checkId === checkId);
            if (idx >= 0) state.failedChecks.splice(idx, 1);
          }
        } else {
          // Record failed check for retry
          if (result.retryable && !state.failedChecks?.find((fc) => fc.checkId === checkId)) {
            newFailedChecks.push({
              checkId,
              skill: clue.skillCheck.skill,
              originalDifficulty: clue.skillCheck.difficulty,
              currentDifficulty: clue.skillCheck.difficulty,
              location: clue.location,
              description: `观察${clue.name}`,
              relatedClueIds: clue.skillCheck.relatedClues || [],
              failedAtTurn: state.currentTurn,
              retryCount: 0,
              maxRetries: clue.skillCheck.maxRetries ?? -1,
            });
          }
        }
      }
    }
  }

  const npcDesc = npcsHere.length > 0
    ? `这里有：${npcsHere.map((n) => n.name).join("、")}。`
    : "";

  // If player specified a target (e.g., "观察烛台"), focus description on it
  const target = action.detail || action.rawInput.replace(/^(观察|看|查看|examine|look)/i, "").trim();
  const hasSpecificTarget = target.length > 0 && target !== location?.name;

  // Check if the target matches a searchable area
  const matchedArea = location?.searchableAreas?.find((a) =>
    target.includes(a.name) || a.name.includes(target)
  );

  let description: string;
  if (hasSpecificTarget) {
    if (matchedArea) {
      description = `你仔细观察了${matchedArea.name}。${matchedArea.description} 如果想深入调查，可以尝试「搜索${matchedArea.name}」。`;
    } else {
      // Generic object observation — give a brief environmental description
      description = `你仔细观察了${target}。它看起来没有什么特别异常的地方。${npcDesc ? "\n" + npcDesc : ""}`;
    }
  } else {
    description = `你环顾了${location?.name || "周围"}。${location?.description || ""} ${npcDesc}`;
  }

  return {
    outcome: discoveredClues.length > 0 ? "success" : "partial_success",
    description,
    discoveredClues,
    discoveredItems: [],
    dangerDelta: OBSERVE_DANGER,
    truthDelta: discoveredClues.length * TRUTH_PER_CLUE,
    flagsSet: {},
    triggeredEvents: [],
    narrationPrompt: buildNarrationPrompt(action, description, discoveredClues, scenario),
    privateResults,
    skillCheckResults: skillCheckResults.length > 0 ? skillCheckResults : undefined,
    newFailedChecks: newFailedChecks.length > 0 ? newFailedChecks : undefined,
  };
}

function resolveMove(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const currentLoc = findLocation(scenario, state.currentLocation);
  const targetId = action.target;

  if (!targetId) {
    return failureResult(action, "你想去哪里？试试指定一个地点，例如「去厨房」或「去二楼」。", state);
  }

  const targetLoc = findLocation(scenario, targetId);
  if (!targetLoc) {
    return failureResult(action, `你不确定「${action.detail}」在哪里。`, state);
  }

  // Check if connected
  if (!currentLoc?.connectedTo.includes(targetId)) {
    // Find reachable locations and suggest a path
    const reachableNames = (currentLoc?.connectedTo || [])
      .map((id) => findLocation(scenario, id)?.name)
      .filter(Boolean);
    const hint = reachableNames.length > 0
      ? `从这里你可以去：${reachableNames.join("、")}。`
      : "";
    return failureResult(action, `从${currentLoc?.name || "这里"}无法直接到达${targetLoc.name}。${hint}`, state);
  }

  if (targetLoc.requiredFlags) {
    const missingFlag = targetLoc.requiredFlags.find((f) => !state.globalFlags[f]);
    if (missingFlag) {
      return failureResult(action, `${targetLoc.name}的门锁着。你需要找到钥匙或其他方法来打开它——试试搜索员工区域。`, state);
    }
  }

  const description = `你从${currentLoc?.name || "这里"}移动到了${targetLoc.name}。${targetLoc.description}`;

  return {
    outcome: "success",
    description,
    discoveredClues: [],
    discoveredItems: [],
    locationChanged: targetId,
    dangerDelta: BASE_DANGER_PER_ROUND,
    truthDelta: 0,
    flagsSet: {},
    triggeredEvents: [],
    narrationPrompt: buildNarrationPrompt(action, description, [], scenario),
    privateResults: [],
  };
}

function resolveSearch(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const currentLoc = findLocation(scenario, state.currentLocation);
  const discoveredClues: string[] = [];
  const discoveredItems: string[] = [];
  const privateResults: string[] = [];
  const flagsSet: Record<string, boolean> = {};
  const skillCheckResults: SkillCheckResult[] = [];
  const newFailedChecks: FailedCheck[] = [];

  // Find clues at this location matching search
  for (const clue of scenario.clues) {
    if (
      clue.location === state.currentLocation &&
      (clue.discoveryMethod === "search") &&
      !state.discoveredClues.includes(clue.id) &&
      meetsPrerequisites(clue, state) &&
      (!clue.searchArea || !action.target || clue.searchArea === action.target || !action.target)
    ) {
      if (!clue.skillCheck) {
        discoveredClues.push(clue.id);
        privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
      } else {
        const checkId = `clue_${clue.id}_${clue.skillCheck.skill}`;
        const { passed, result } = performSkillCheck(clue.skillCheck, state, checkId);
        skillCheckResults.push(result);
        if (passed) {
          discoveredClues.push(clue.id);
          privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
          // Remove from failedChecks if retrying
          if (state.failedChecks) {
            const idx = state.failedChecks.findIndex((fc) => fc.checkId === checkId);
            if (idx >= 0) state.failedChecks.splice(idx, 1);
          }
        } else {
          if (result.retryable && !state.failedChecks?.find((fc) => fc.checkId === checkId)) {
            newFailedChecks.push({
              checkId,
              skill: clue.skillCheck.skill,
              originalDifficulty: clue.skillCheck.difficulty,
              currentDifficulty: clue.skillCheck.difficulty,
              location: clue.location,
              description: `搜索${clue.name}`,
              relatedClueIds: clue.skillCheck.relatedClues || [],
              failedAtTurn: state.currentTurn,
              retryCount: 0,
              maxRetries: clue.skillCheck.maxRetries ?? -1,
            });
          }
        }
      }
    }
  }

  // Find items at this location
  for (const item of scenario.items) {
    if (
      item.location === state.currentLocation &&
      !state.inventory.includes(item.id) &&
      (!item.searchArea || !action.target || item.searchArea === action.target)
    ) {
      discoveredItems.push(item.id);
      privateResults.push(`[获得物品] ${item.name}：${item.description}`);
      // Apply item effects immediately
      if (item.effect) {
        if (item.effect.type === "set_flag") {
          flagsSet[item.effect.target] = true;
        }
      }
    }
  }

  const areaName = action.target
    ? currentLoc?.searchableAreas?.find((a) => a.id === action.target)?.name || action.target
    : currentLoc?.name || "周围";

  const found = discoveredClues.length + discoveredItems.length;
  const description = found > 0
    ? `你仔细搜索了${areaName}，发现了一些有价值的东西。`
    : `你搜索了${areaName}，但没有找到特别的东西。`;

  // Generate witnessable facts for NPC awareness
  const witnessableFacts: string[] = [];
  for (const itemId of discoveredItems) {
    const item = findItem(scenario, itemId);
    if (item) witnessableFacts.push(`玩家从${areaName}取走了${item.name}`);
  }
  for (const clueId of discoveredClues) {
    const clue = findClue(scenario, clueId);
    if (clue) witnessableFacts.push(`玩家在${areaName}发现了${clue.name}`);
  }

  return {
    outcome: found > 0 ? "success" : "partial_success",
    description,
    discoveredClues,
    discoveredItems,
    dangerDelta: SEARCH_DANGER,
    truthDelta: discoveredClues.length * TRUTH_PER_CLUE,
    flagsSet,
    triggeredEvents: [],
    narrationPrompt: buildNarrationPrompt(action, description, discoveredClues, scenario),
    privateResults,
    witnessableFacts,
    skillCheckResults: skillCheckResults.length > 0 ? skillCheckResults : undefined,
    newFailedChecks: newFailedChecks.length > 0 ? newFailedChecks : undefined,
  };
}

function resolveTalk(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const npcId = action.target;
  const privateResults: string[] = [];
  const discoveredClues: string[] = [];

  if (!npcId) {
    // Try to find any NPC at current location
    const npcsHere = findNPCsAtLocation(scenario, state.currentLocation);
    if (npcsHere.length === 0) {
      return failureResult(action, "这里没有人可以交谈。", state);
    }
    // Default to first NPC
    return resolveTalkWithNPC(action, npcsHere[0], state, scenario);
  }

  const npc = findNPC(scenario, npcId);
  if (!npc) {
    return failureResult(action, "你找不到要交谈的对象。", state);
  }

  if (npc.location !== state.currentLocation) {
    return failureResult(action, `${npc.name}不在这里。`, state);
  }

  return resolveTalkWithNPC(action, npc, state, scenario);
}

function resolveTalkWithNPC(
  action: ParsedAction,
  npc: NPC,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const discoveredClues: string[] = [];
  const privateResults: string[] = [];
  const skillCheckResults: SkillCheckResult[] = [];
  const newFailedChecks: FailedCheck[] = [];
  const input = action.rawInput.toLowerCase();

  // Find best matching dialogue hint by keyword
  let bestHint: DialogueHint | null = null;
  let bestScore = 0;

  for (const hint of npc.dialogueHints) {
    const score = hint.keywords.filter((kw) => input.includes(kw)).length;
    if (score > bestScore) {
      bestScore = score;
      bestHint = hint;
    }
  }

  // Determine if this conversation triggers a clue reveal
  let revealsClue = false;
  if (bestHint?.revealsClue && !state.discoveredClues.includes(bestHint.revealsClue)) {
    if (!bestHint.requiresSkillCheck) {
      revealsClue = true;
      discoveredClues.push(bestHint.revealsClue);
      const clue = findClue(scenario, bestHint.revealsClue);
      if (clue) {
        privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
      }
    } else {
      const checkId = `dialogue_${npc.id}_${bestHint.revealsClue}_${bestHint.requiresSkillCheck.skill}`;
      const { passed, result } = performSkillCheck(bestHint.requiresSkillCheck, state, checkId);
      skillCheckResults.push(result);
      if (passed) {
        revealsClue = true;
        discoveredClues.push(bestHint.revealsClue);
        const clue = findClue(scenario, bestHint.revealsClue);
        if (clue) {
          privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
        }
        // Remove from failedChecks if retrying
        if (state.failedChecks) {
          const idx = state.failedChecks.findIndex((fc) => fc.checkId === checkId);
          if (idx >= 0) state.failedChecks.splice(idx, 1);
        }
      } else {
        if (result.retryable && !state.failedChecks?.find((fc) => fc.checkId === checkId)) {
          newFailedChecks.push({
            checkId,
            skill: bestHint.requiresSkillCheck.skill,
            originalDifficulty: bestHint.requiresSkillCheck.difficulty,
            currentDifficulty: bestHint.requiresSkillCheck.difficulty,
            location: state.currentLocation,
            description: `说服${npc.name}透露信息`,
            relatedClueIds: bestHint.requiresSkillCheck.relatedClues || [],
            failedAtTurn: state.currentTurn,
            retryCount: 0,
            maxRetries: bestHint.requiresSkillCheck.maxRetries ?? -1,
          });
        }
      }
    }
  }

  // Skill experience for persuasion when talking
  const skillExpGained: Record<string, number> = { persuasion: 1 };

  // Description includes the hint response — serves as LLM-free fallback
  const description = bestHint
    ? bestHint.response
    : `你和${npc.name}聊了几句。`;

  // Talk that reveals clues requires commit; casual chat is free (trial)
  const requiresCommit = revealsClue;

  // Generate witnessable facts
  const witnessableFacts: string[] = [];
  for (const clueId of discoveredClues) {
    const clue = findClue(scenario, clueId);
    if (clue) witnessableFacts.push(`玩家从${npc.name}口中得知了${clue.name}`);
  }

  return {
    outcome: revealsClue ? "success" : "partial_success",
    description,
    discoveredClues,
    discoveredItems: [],
    dangerDelta: revealsClue ? BASE_DANGER_PER_ROUND : 0,
    truthDelta: discoveredClues.length * TRUTH_PER_CLUE,
    flagsSet: {},
    triggeredEvents: [],
    narrationPrompt: description,
    privateResults,
    requiresCommit,
    skillExperienceGained: skillExpGained,
    npcDialogue: undefined,
    npcId: npc.id,
    witnessableFacts,
    skillCheckResults: skillCheckResults.length > 0 ? skillCheckResults : undefined,
    newFailedChecks: newFailedChecks.length > 0 ? newFailedChecks : undefined,
  };
}

function resolveUseItem(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const itemId = action.target;

  if (!itemId) {
    return failureResult(action, "你想使用什么物品？", state);
  }

  if (!state.inventory.includes(itemId)) {
    return failureResult(action, "你没有这个物品。", state);
  }

  const item = findItem(scenario, itemId);
  if (!item) {
    return failureResult(action, "找不到这个物品。", state);
  }

  const flagsSet: Record<string, boolean> = {};
  const discoveredClues: string[] = [];
  const privateResults: string[] = [];

  if (item.effect) {
    switch (item.effect.type) {
      case "set_flag":
        flagsSet[item.effect.target] = true;
        privateResults.push(`使用${item.name}产生了效果。`);
        break;
      case "reveal_clue":
        discoveredClues.push(item.effect.target);
        const clue = findClue(scenario, item.effect.target);
        if (clue) privateResults.push(`[发现线索] ${clue.name}：${clue.description}`);
        break;
    }
  }

  const description = `你使用了${item.name}。${item.description}`;
  const dangerDelta = BASE_DANGER_PER_ROUND;

  return {
    outcome: "success",
    description,
    discoveredClues,
    discoveredItems: [],
    dangerDelta,
    truthDelta: discoveredClues.length * TRUTH_PER_CLUE,
    flagsSet,
    triggeredEvents: [],
    narrationPrompt: buildNarrationPrompt(action, description, discoveredClues, scenario),
    privateResults,
    witnessableFacts: [`玩家使用了${item.name}`],
  };
}

function resolveInteract(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const location = findLocation(scenario, state.currentLocation);
  const input = action.rawInput.toLowerCase();

  // Check if they're trying to force/break something
  const forceWords = ["踹", "砸", "撞", "推", "拉", "撬", "踢", "kick", "break", "force"];
  const isForcing = forceWords.some((w) => input.includes(w));

  // Check if they're referencing a specific area or object
  const matchedArea = location?.searchableAreas?.find((area) =>
    input.includes(area.name) || input.includes(area.id) ||
    area.name.split("").some((char) => char.length > 1 && input.includes(char))
  );

  let description: string;
  if (isForcing) {
    description = `你试图用蛮力解决问题，但这似乎不是正确的方法。在这种老旧的建筑里，暴力行动可能会引来不必要的注意，甚至让情况变得更危险。也许你需要先找到正确的工具或线索。`;
  } else if (matchedArea) {
    description = `你注意到了${matchedArea.name}。${matchedArea.description} 试试「搜索${matchedArea.name}」来仔细调查。`;
  } else {
    // Build helpful suggestions
    const npcsHere = findNPCsAtLocation(scenario, state.currentLocation);
    const suggestions: string[] = [];
    if (location?.searchableAreas && location.searchableAreas.length > 0) {
      suggestions.push(`搜索${location.searchableAreas[0].name}`);
    }
    if (npcsHere.length > 0) {
      suggestions.push(`和${npcsHere[0].name}说话`);
    }
    const reachable = (location?.connectedTo || [])
      .map((id) => findLocation(scenario, id)?.name)
      .filter(Boolean);
    if (reachable.length > 0) {
      suggestions.push(`去${reachable[0]}`);
    }
    const suggestionText = suggestions.length > 0
      ? `\n试试：${suggestions.join("、")}`
      : "";
    description = `你的行动没有产生明显的效果。${suggestionText}`;
  }

  return {
    outcome: "partial_success",
    description,
    discoveredClues: [],
    discoveredItems: [],
    dangerDelta: BASE_DANGER_PER_ROUND,
    truthDelta: 0,
    flagsSet: {},
    triggeredEvents: [],
    narrationPrompt: buildNarrationPrompt(action, description, [], scenario),
    privateResults: [],
  };
}

function resolveThink(
  action: ParsedAction,
  state: GameState,
  scenario: LoadedScenario
): Resolution {
  const thoughtId = action.target;
  const cabinet = state.thoughtCabinet;

  if (!cabinet) {
    return failureResult(action, "思维阁尚未初始化。", state);
  }

  // No target specified — list available thoughts
  if (!thoughtId) {
    const available = cabinet.availableThoughts
      .map((id) => scenario.thoughts.find((t) => t.id === id)?.name)
      .filter(Boolean);
    if (available.length === 0) {
      return failureResult(action, "你目前没有可以内化的想法。发现更多线索后可能会有新的灵感。", state);
    }
    return failureResult(action, `你可以思考：${available.join("、")}。试试「思考${available[0]}」。`, state);
  }

  const thought = scenario.thoughts.find((t) => t.id === thoughtId);
  if (!thought) {
    return failureResult(action, "找不到这个想法。", state);
  }

  // Check if already completed
  if (cabinet.slots.some((s) => s.thoughtId === thoughtId && s.status === "complete")) {
    return failureResult(action, `你已经完全内化了「${thought.name}」。`, state);
  }

  // Check if already internalizing
  if (cabinet.slots.some((s) => s.thoughtId === thoughtId && s.status === "internalizing")) {
    return failureResult(action, `「${thought.name}」正在内化中，需要等待下一轮完成。`, state);
  }

  // Check available
  if (!cabinet.availableThoughts.includes(thoughtId)) {
    return failureResult(action, "你还没有这个想法。继续探索，也许会有新的灵感。", state);
  }

  // Check slot capacity (count only "internalizing" slots)
  const activeSlots = cabinet.slots.filter((s) => s.status === "internalizing").length;
  if (activeSlots >= cabinet.maxSlots) {
    return failureResult(action, `思维槽已满（${activeSlots}/${cabinet.maxSlots}）。等待当前想法内化完成后再试。`, state);
  }

  const description = `你闭上眼睛，开始深入思考「${thought.name}」……${thought.description}`;

  return {
    outcome: "success",
    description,
    discoveredClues: [],
    discoveredItems: [],
    dangerDelta: 0, // Thinking doesn't increase danger
    truthDelta: 0,
    flagsSet: {},
    triggeredEvents: [],
    narrationPrompt: description,
    privateResults: [`[思维阁] 开始内化「${thought.name}」，将在下一轮完成。`],
    requiresCommit: true,
  };
}

// === Helpers ===

function failureResult(action: ParsedAction, description: string, state: GameState): Resolution {
  return {
    outcome: "failure",
    description,
    discoveredClues: [],
    discoveredItems: [],
    dangerDelta: BASE_DANGER_PER_ROUND + FAILURE_DANGER_BONUS,
    truthDelta: 0,
    flagsSet: {},
    triggeredEvents: [],
    narrationPrompt: description,
    privateResults: [],
    requiresCommit: false,
  };
}

function meetsPrerequisites(clue: Clue, state: GameState): boolean {
  if (clue.requiredClues) {
    if (!clue.requiredClues.every((c) => state.discoveredClues.includes(c))) return false;
  }
  if (clue.requiredFlags) {
    if (!clue.requiredFlags.every((f) => state.globalFlags[f])) return false;
  }
  return true;
}

const SKILL_NAMES: Record<string, string> = {
  perception: "感知力",
  persuasion: "说服力",
  courage: "胆量",
  technical: "技术",
  stealth: "隐匿",
  observation: "感知力",
};

export function getSkillDisplayName(skill: string): string {
  return SKILL_NAMES[skill] || skill;
}

interface SkillCheckOutcome {
  passed: boolean;
  result: SkillCheckResult;
}

function performSkillCheck(
  check: SkillCheck,
  state: GameState,
  checkId?: string,
): SkillCheckOutcome {
  const playerLevel = state.skillLevels[check.skill] || 0;

  // Check if there's a failed check with reduced difficulty
  let effectiveDifficulty = check.difficulty;
  if (checkId) {
    const existingFailed = state.failedChecks?.find((fc) => fc.checkId === checkId);
    if (existingFailed) {
      effectiveDifficulty = existingFailed.currentDifficulty;
    }
  }

  const passed = playerLevel >= effectiveDifficulty;

  return {
    passed,
    result: {
      skill: check.skill,
      skillName: getSkillDisplayName(check.skill),
      playerLevel,
      difficulty: effectiveDifficulty,
      passed,
      checkId,
      retryable: check.retryable !== false, // default true
    },
  };
}

// Backwards-compatible simple check (no structured result needed)
function passSkillCheck(
  check: SkillCheck | undefined,
  state: GameState,
): boolean {
  if (!check) return true;
  const playerLevel = state.skillLevels[check.skill] || 0;
  return playerLevel >= check.difficulty;
}

function getDefaultResponse(npc: NPC): string {
  switch (npc.disposition) {
    case "friendly":
      return `${npc.name}友善地看着你，但似乎没什么特别想说的。也许你可以问些更具体的问题。`;
    case "fearful":
      return `${npc.name}缩了缩身子，不太敢直视你。也许你需要问对问题才能让他开口。`;
    case "hostile":
      return `${npc.name}冷冷地看了你一眼，显然不想搭理你。`;
    case "neutral":
    default:
      return `${npc.name}看着你，等待你的问题。`;
  }
}

function buildNarrationPrompt(
  action: ParsedAction,
  description: string,
  discoveredClues: string[],
  scenario: LoadedScenario
): string {
  const clueNames = discoveredClues
    .map((id) => {
      const clue = scenario.clues.find((c) => c.id === id);
      return clue?.name || id;
    })
    .join("、");

  return [
    `玩家行动：${action.rawInput}`,
    `结果：${description}`,
    clueNames ? `发现线索：${clueNames}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
