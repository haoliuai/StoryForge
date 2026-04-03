/**
 * Game Action Route — 世界模拟架构
 * 玩家输入 → LLM-GM → 物理校验 → 状态更新 → 事件/结局检查
 */

import { NextRequest, NextResponse } from "next/server";
import { loadScenario, findLocation, findThought, findThoughtByClue } from "@/lib/scenario/loader";
import { getGameState, setGameState, updatePhaseByTurn } from "@/lib/store/game-store";
import { checkEvents, applyEventEffects } from "@/lib/engine/event-engine";
import { checkEnding } from "@/lib/engine/ending-engine";
import { toDisplayState } from "@/lib/store/display-state";
import { createLLMProvider } from "@/lib/llm/provider";
import { getTokenTotals } from "@/lib/llm/token-tracker";
import { findNPCsAtLocation } from "@/lib/engine/world-context";
import { consultGameMaster } from "@/lib/gm/game-master";
import { executeSkillChecks, updateFailedCheckDifficulties } from "@/lib/gm/skill-check-executor";
import type { GMResponse } from "@/lib/types/gm";
import type { GameState } from "@/lib/types/game-state";
import type { LoadedScenario } from "@/lib/types/scenario";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { rawInput, llmConfig, mode = "commit" } = body;
    const isTrial = mode === "trial";

    if (!rawInput || typeof rawInput !== "string") {
      return NextResponse.json({ error: "Missing rawInput" }, { status: 400 });
    }

    const state = getGameState();
    if (!state) {
      return NextResponse.json({ error: "No active game. Start a new game first." }, { status: 400 });
    }

    if (state.isEnded) {
      return NextResponse.json({ error: "Game has ended." }, { status: 400 });
    }

    const scenario = loadScenario();
    const llmProvider = llmConfig ? createLLMProvider(llmConfig) : null;

    // 1. Record player action in narrative log
    state.narrativeLog.push({
      turn: state.currentTurn,
      type: isTrial ? "trial" : "action",
      text: isTrial ? `[试探] ${rawInput}` : rawInput,
      timestamp: Date.now(),
    });

    // 2. Consult the Game Master (single LLM call replaces parse → resolve → narrate)
    const gmResponse = await consultGameMaster(rawInput, state, scenario, llmProvider, mode);

    // 3. Execute skill checks if GM proposed any
    let gatedDiscoveries: string[] = [];
    if (gmResponse.skillChecks && gmResponse.skillChecks.length > 0) {
      const checkResult = executeSkillChecks(gmResponse.skillChecks, state);

      // Emit skill check results as narrative entries
      for (const result of checkResult.results) {
        const icon = result.passed ? "✓" : "✗";
        state.narrativeLog.push({
          turn: state.currentTurn,
          type: "skill_check",
          text: `${result.skillName} Lv.${result.playerLevel} vs 难度 ${result.difficulty} → ${result.passed ? "通过" : "失败"} ${icon}`,
          timestamp: Date.now(),
          skillCheck: result,
        });
      }

      // Record new failed checks
      for (const fc of checkResult.newFailedChecks) {
        if (!state.failedChecks.find((e) => e.checkId === fc.checkId)) {
          state.failedChecks.push(fc);
        }
      }

      // Collect gated discoveries to remove
      gatedDiscoveries = checkResult.gatedDiscoveries;

      // Auto-add discoveries for PASSED checks (fix: GM often proposes check but omits discovery from list)
      for (let i = 0; i < gmResponse.skillChecks.length; i++) {
        const check = gmResponse.skillChecks[i];
        const result = checkResult.results[i];
        if (result?.passed && check.gatesDiscovery?.length) {
          if (!gmResponse.stateChanges.discoveredClues) gmResponse.stateChanges.discoveredClues = [];
          for (const id of check.gatesDiscovery) {
            if (!gmResponse.stateChanges.discoveredClues.includes(id)) {
              gmResponse.stateChanges.discoveredClues.push(id);
            }
          }
        }
      }
    }

    // 4. Filter state changes by failed skill checks
    if (gatedDiscoveries.length > 0) {
      filterGatedDiscoveries(gmResponse, gatedDiscoveries);
    }

    // 5. Trial mode + requiresCommit → return preview without applying state
    if (isTrial && gmResponse.requiresCommit) {
      state.narrativeLog.push({
        turn: state.currentTurn,
        type: "trial",
        text: `⚠️ 这个行动将消耗本回合。${gmResponse.narrative.split("\n")[0]}`,
        timestamp: Date.now(),
      });
      state.trialActionsThisTurn += 1;
      setGameState(state);
      return NextResponse.json({
        gameState: toDisplayState(state, scenario),
        narration: gmResponse.narrative,
        isTrialPreview: true,
        tokenUsage: getTokenTotals(),
      });
    }

    // 6. Apply state changes
    if (!isTrial) {
      // Engine-side movement inference: if GM forgot locationChanged, detect from raw input
      inferLocationChange(gmResponse, state, scenario, rawInput);
      applyStateChanges(gmResponse, state, scenario);
      // Engine-driven auto discoveries: if GM forgot to grant clues/items, detect from input + location
      const engineDiscoveries = checkAutoDiscoveries(gmResponse, state, scenario, rawInput);
      // Inject narrative for engine-discovered items/clues (GM didn't narrate these)
      for (const discovery of engineDiscoveries) {
        const desc = discovery.description.length > 50
          ? discovery.description.slice(0, 50) + "……"
          : discovery.description;
        state.narrativeLog.push({
          turn: state.currentTurn,
          type: "inner_voice",
          text: discovery.type === "clue"
            ? `🔍 你注意到了什么——${discovery.name}。${desc}`
            : `🎒 你找到了${discovery.name}。${desc}`,
          timestamp: Date.now(),
          innerVoice: { skill: "perception", icon: "🔍", isHigh: true },
        });
      }
      // Engine-driven auto facts (deterministic, not relying on GM)
      checkAutoWorldFacts(state, scenario, rawInput);
    } else {
      state.trialActionsThisTurn += 1;
    }

    // 7. Record NPC dialogue
    if (gmResponse.npcDialogue) {
      recordNPCConversation(gmResponse, rawInput, state);
    }

    // 8. Record narrative
    state.narrativeLog.push({
      turn: state.currentTurn,
      type: "result",
      text: gmResponse.narrative,
      timestamp: Date.now(),
    });

    // 9. NPC dialogue as separate entry if present
    if (gmResponse.npcDialogue) {
      const npc = scenario.npcs.find((n) => n.id === gmResponse.npcDialogue!.npcId);
      state.narrativeLog.push({
        turn: state.currentTurn,
        type: "result",
        text: `${npc?.name || "某人"}：「${gmResponse.npcDialogue.dialogue}」`,
        timestamp: Date.now(),
      });
    }

    // 10. Inner voices (from GM response or skip)
    if (gmResponse.innerVoices) {
      emitInnerVoices(gmResponse.innerVoices, state);
    }

    // 11. Witness log
    if (!isTrial) {
      recordWitnesses(gmResponse, state, scenario);
    }

    // 12. Thought cabinet updates
    if (!isTrial) {
      updateThoughtCabinet(gmResponse, state, scenario);
    }

    // 13. Update failed check difficulties with newly discovered clues
    const newClues = gmResponse.stateChanges.discoveredClues || [];
    if (newClues.length > 0 && state.failedChecks.length > 0) {
      updateFailedCheckDifficulties(state, newClues);
      // Hint about reduced difficulty
      for (const fc of state.failedChecks) {
        if (fc.currentDifficulty < fc.originalDifficulty) {
          state.narrativeLog.push({
            turn: state.currentTurn,
            type: "inner_voice",
            text: `💡 新发现的线索让你有了新思路……也许可以再试试${fc.description}。`,
            timestamp: Date.now(),
            innerVoice: { skill: fc.skill, icon: "💡", isHigh: true },
          });
        }
      }
    }

    // === Trial mode: return early ===
    if (isTrial) {
      setGameState(state);
      return NextResponse.json({
        gameState: toDisplayState(state, scenario),
        narration: gmResponse.narrative,
        tokenUsage: getTokenTotals(),
      });
    }

    // === Commit mode continues: events, endings, turn advance ===

    // 14. Check events
    const events = checkEvents(state, scenario);
    for (const event of events) {
      applyEventEffects(event, state, scenario);
      state.witnessLog.push({
        turn: state.currentTurn,
        locationId: "global",
        npcIdsPresent: scenario.npcs.map((n) => n.id),
        fact: event.name,
        category: "event_fired",
      });
      if (event.publicNarration) {
        state.narrativeLog.push({
          turn: state.currentTurn,
          type: "event",
          text: event.publicNarration,
          timestamp: Date.now(),
        });
      }
    }

    // 14b. Re-run auto-facts after events (events may have added dawn_breaks / dawn_approaching)
    checkAutoWorldFacts(state, scenario, rawInput);

    // 15. Check ending
    let endingNarration: string | undefined;
    const ending = checkEnding(state, scenario);
    if (ending) {
      state.isEnded = true;
      state.endingId = ending.id;
      endingNarration = `=== ${ending.title} ===\n${ending.description}`;
      state.narrativeLog.push({
        turn: state.currentTurn,
        type: "ending",
        text: endingNarration,
        timestamp: Date.now(),
      });
    } else {
      // 16. Advance turn
      state.currentTurn += 1;
      updatePhaseByTurn(state, scenario);

      // 16a. Thought cabinet completion check
      checkThoughtCompletion(state, scenario);

      // 16b. New turn scene entry
      const location = findLocation(scenario, state.currentLocation);
      const visibleFacts = state.worldFacts.filter((f) => f.visible).slice(-3);
      const factsHint = visibleFacts.length > 0
        ? visibleFacts.map((f) => f.description).join("；")
        : "";
      state.narrativeLog.push({
        turn: state.currentTurn,
        type: "scene",
        text: `—— 第 ${state.currentTurn} 轮 ——\n你在${location?.name || "未知地点"}。${factsHint}`,
        timestamp: Date.now(),
      });

      // 16c. New turn events
      const newTurnEvents = checkEvents(state, scenario);
      for (const event of newTurnEvents) {
        applyEventEffects(event, state, scenario);
        state.witnessLog.push({
          turn: state.currentTurn,
          locationId: "global",
          npcIdsPresent: scenario.npcs.map((n) => n.id),
          fact: event.name,
          category: "event_fired",
        });
        if (event.publicNarration) {
          state.narrativeLog.push({
            turn: state.currentTurn,
            type: "event",
            text: event.publicNarration,
            timestamp: Date.now(),
          });
        }
      }

      // Re-check ending after events
      const postEventEnding = checkEnding(state, scenario);
      if (postEventEnding) {
        state.isEnded = true;
        state.endingId = postEventEnding.id;
        endingNarration = `=== ${postEventEnding.title} ===\n${postEventEnding.description}`;
        state.narrativeLog.push({
          turn: state.currentTurn,
          type: "ending",
          text: endingNarration,
          timestamp: Date.now(),
        });
      }
    }

    setGameState(state);

    return NextResponse.json({
      gameState: toDisplayState(state, scenario),
      narration: gmResponse.narrative,
      endingNarration,
      tokenUsage: getTokenTotals(),
    });
  } catch (error) {
    console.error("Action failed:", error);
    return NextResponse.json({ error: "Action processing failed" }, { status: 500 });
  }
}

// ============================================================
// Helper Functions
// ============================================================

function applyStateChanges(gmResponse: GMResponse, state: GameState, scenario: LoadedScenario): void {
  const changes = gmResponse.stateChanges;

  // Location
  if (changes.locationChanged) {
    state.currentLocation = changes.locationChanged;
    if (!state.visitedLocations.includes(changes.locationChanged)) {
      state.visitedLocations.push(changes.locationChanged);
    }
  }

  // Clues — validate location before accepting GM's discovery
  for (const clueId of changes.discoveredClues || []) {
    if (state.discoveredClues.includes(clueId)) continue;
    const clue = scenario.clues.find((c) => c.id === clueId);
    // Reject if clue exists in data but player is at wrong location
    if (clue && clue.location !== state.currentLocation) continue;
    // Reject if prerequisites not met
    if (clue?.requiredFlags && !clue.requiredFlags.every((f) => state.globalFlags[f])) continue;
    state.discoveredClues.push(clueId);
  }

  // Items — validate location before accepting GM's discovery
  for (const itemId of changes.discoveredItems || []) {
    if (state.inventory.includes(itemId)) continue;
    const item = scenario.items.find((i) => i.id === itemId);
    // Reject if item exists in data but player is at wrong location
    if (item && item.location !== state.currentLocation && item.location !== "start") continue;
    {
      state.inventory.push(itemId);
      // Apply item effects
      const item = scenario.items.find((i) => i.id === itemId);
      if (item?.effect) {
        if (item.effect.type === "set_flag") {
          state.globalFlags[item.effect.target] = true;
        }
      }
    }
  }

  // Flags
  if (changes.flagsSet) {
    for (const [flag, value] of Object.entries(changes.flagsSet)) {
      state.globalFlags[flag] = value;
    }
  }

  // World Facts: push newFacts
  if (changes.newFacts) {
    for (const newFact of changes.newFacts) {
      if (!state.worldFacts.some((f) => f.id === newFact.id)) {
        state.worldFacts.push({
          id: newFact.id,
          category: newFact.category,
          description: newFact.description,
          createdAtTurn: state.currentTurn,
          location: newFact.location,
          witnesses: newFact.witnesses,
          visible: newFact.visible,
        });
      }
    }
  }

  // World Facts: remove removedFacts
  if (changes.removedFacts && changes.removedFacts.length > 0) {
    state.worldFacts = state.worldFacts.filter((f) => !changes.removedFacts!.includes(f.id));
  }

  // NPC Actions: process autonomous NPC behavior
  if (changes.npcActions) {
    for (const npcAction of changes.npcActions) {
      const npc = scenario.npcs.find((n) => n.id === npcAction.npcId);
      if (!npc) continue;

      // Move NPC
      if (npcAction.newLocation) {
        npc.location = npcAction.newLocation;
        state.npcLocations[npcAction.npcId] = npcAction.newLocation;
      }

      // Update NPC relationship
      if (npcAction.newRelationship) {
        if (!state.npcRelationships[npcAction.npcId]) {
          state.npcRelationships[npcAction.npcId] = {
            status: npcAction.newRelationship,
            impression: npcAction.action,
            keyDialogue: [],
          };
        } else {
          state.npcRelationships[npcAction.npcId].status = npcAction.newRelationship;
          state.npcRelationships[npcAction.npcId].impression = npcAction.action;
        }
      }

      // Add resulting facts from NPC action
      if (npcAction.resultingFacts) {
        for (const fact of npcAction.resultingFacts) {
          if (!state.worldFacts.some((f) => f.id === fact.id)) {
            state.worldFacts.push({
              id: fact.id,
              category: fact.category,
              description: fact.description,
              createdAtTurn: state.currentTurn,
              location: fact.location,
              witnesses: fact.witnesses,
              visible: fact.visible,
            });
          }
        }
      }

      // Record NPC action as narrative
      if (npcAction.action) {
        state.narrativeLog.push({
          turn: state.currentTurn,
          type: "npc_action",
          text: `${npc.name}${npcAction.action}`,
          timestamp: Date.now(),
        });
      }
    }
  }

  // NPC emotion changes (stored in witness log)
  if (changes.npcEmotionChanges) {
    for (const [npcId, emotion] of Object.entries(changes.npcEmotionChanges)) {
      state.witnessLog.push({
        turn: state.currentTurn,
        locationId: state.currentLocation,
        npcIdsPresent: [npcId],
        fact: `${npcId}的情绪变为：${emotion}`,
        category: "player_action",
      });
    }
  }
}

function recordNPCConversation(gmResponse: GMResponse, playerInput: string, state: GameState): void {
  const dialogue = gmResponse.npcDialogue;
  if (!dialogue) return;

  if (!state.npcConversationHistory[dialogue.npcId]) {
    state.npcConversationHistory[dialogue.npcId] = [];
  }
  state.npcConversationHistory[dialogue.npcId].push(
    { turn: state.currentTurn, speaker: "player", text: playerInput, timestamp: Date.now() },
    { turn: state.currentTurn, speaker: "npc", text: dialogue.dialogue, revealedClue: (gmResponse.stateChanges.discoveredClues || [])[0], timestamp: Date.now() }
  );
}

function emitInnerVoices(voices: Record<string, string>, state: GameState): void {
  const VOICE_ICONS: Record<string, string> = {
    perception: "👁",
    persuasion: "💬",
    courage: "🔥",
    technical: "🔧",
    stealth: "🤫",
  };
  const VOICE_NAMES: Record<string, string> = {
    perception: "感知力",
    persuasion: "说服力",
    courage: "胆量",
    technical: "技术",
    stealth: "隐匿",
  };

  for (const [skill, text] of Object.entries(voices)) {
    if (!text || text.trim().length === 0) continue;
    const icon = VOICE_ICONS[skill] || "💭";
    const isHigh = (state.skillLevels[skill] || 0) >= 3;

    state.narrativeLog.push({
      turn: state.currentTurn,
      type: "inner_voice",
      text: `${VOICE_NAMES[skill] || skill}：${text}`,
      timestamp: Date.now(),
      innerVoice: { skill, icon, isHigh },
    });
  }
}

function recordWitnesses(gmResponse: GMResponse, state: GameState, scenario: LoadedScenario): void {
  const npcIdsHere = findNPCsAtLocation(scenario, state, state.currentLocation);
  if (npcIdsHere.length === 0) return;

  const changes = gmResponse.stateChanges;

  // Item pickups
  for (const itemId of changes.discoveredItems || []) {
    const item = scenario.items.find((i) => i.id === itemId);
    state.witnessLog.push({
      turn: state.currentTurn,
      locationId: state.currentLocation,
      npcIdsPresent: npcIdsHere,
      fact: `玩家取走了${item?.name || itemId}`,
      category: "item_taken",
    });
  }

  // Clue discoveries
  for (const clueId of changes.discoveredClues || []) {
    const clue = scenario.clues.find((c) => c.id === clueId);
    state.witnessLog.push({
      turn: state.currentTurn,
      locationId: state.currentLocation,
      npcIdsPresent: npcIdsHere,
      fact: `玩家似乎发现了：${clue?.name || clueId}`,
      category: "clue_found",
    });
  }

  // Location changes (witnessed before leaving)
  if (changes.locationChanged) {
    const targetLoc = findLocation(scenario, changes.locationChanged);
    state.witnessLog.push({
      turn: state.currentTurn,
      locationId: state.currentLocation,
      npcIdsPresent: npcIdsHere,
      fact: `玩家前往了${targetLoc?.name || changes.locationChanged}`,
      category: "player_action",
    });
  }
}

function filterGatedDiscoveries(gmResponse: GMResponse, gated: string[]): void {
  if (!gmResponse.stateChanges.discoveredClues) return;
  gmResponse.stateChanges.discoveredClues = gmResponse.stateChanges.discoveredClues.filter(
    (id) => !gated.includes(id)
  );
  if (!gmResponse.stateChanges.discoveredItems) return;
  gmResponse.stateChanges.discoveredItems = gmResponse.stateChanges.discoveredItems.filter(
    (id) => !gated.includes(id)
  );
}

function updateThoughtCabinet(gmResponse: GMResponse, state: GameState, scenario: LoadedScenario): void {
  const newClues = gmResponse.stateChanges.discoveredClues || [];
  if (newClues.length === 0 || !state.thoughtCabinet) return;

  for (const clueId of newClues) {
    const thought = findThoughtByClue(scenario, clueId);
    if (thought && !state.thoughtCabinet.availableThoughts.includes(thought.id)) {
      state.thoughtCabinet.availableThoughts.push(thought.id);
      state.narrativeLog.push({
        turn: state.currentTurn,
        type: "inner_voice",
        text: `💭 一个新的想法浮现在脑海中：「${thought.name}」`,
        timestamp: Date.now(),
        innerVoice: { skill: "perception", icon: "💭", isHigh: true },
      });
    }
  }
}

function checkThoughtCompletion(state: GameState, scenario: LoadedScenario): void {
  if (!state.thoughtCabinet) return;

  for (const slot of state.thoughtCabinet.slots) {
    if (slot.status === "internalizing" && state.currentTurn >= slot.completesAtTurn) {
      slot.status = "complete";
      const thought = findThought(scenario, slot.thoughtId);
      if (thought) {
        for (const effect of thought.effects) {
          switch (effect.type) {
            case "skill_bonus":
              state.skillLevels[effect.target] = (state.skillLevels[effect.target] || 0) + (effect.value as number);
              break;
            case "set_flag":
              state.globalFlags[effect.target] = effect.value as boolean;
              break;
          }
        }
        const effectDesc = thought.effects.map((e) => {
          if (e.type === "skill_bonus") return `${getSkillName(e.target)} +${e.value}`;
          return "";
        }).filter(Boolean).join("、");

        state.narrativeLog.push({
          turn: state.currentTurn,
          type: "skill_up",
          text: `💭 想法「${thought.name}」内化完成！${effectDesc}`,
          timestamp: Date.now(),
        });
      }
    }
  }
}

interface EngineDiscovery {
  type: "clue" | "item";
  id: string;
  name: string;
  description: string;
}

/**
 * Engine fallback for clue/item discovery.
 * If the player searches the right area at the right location, auto-grant any
 * matching clues and items that the GM forgot to include in stateChanges.
 * Returns list of engine-granted discoveries (not GM-provided) for narrative injection.
 */
function checkAutoDiscoveries(
  gmResponse: GMResponse,
  state: GameState,
  scenario: LoadedScenario,
  rawInput: string
): EngineDiscovery[] {
  const engineDiscoveries: EngineDiscovery[] = [];
  // Remember what GM already provided, so we only narrate engine additions
  const gmProvidedClues = new Set(gmResponse.stateChanges.discoveredClues || []);
  const gmProvidedItems = new Set(gmResponse.stateChanges.discoveredItems || []);

  const SEARCH_TRIGGERS = ["搜索", "检查", "翻找", "查看", "寻找", "打开", "翻开", "查找"];
  const hasSearchIntent = SEARCH_TRIGGERS.some((kw) => rawInput.includes(kw));
  if (!hasSearchIntent) return engineDiscoveries;

  const currentLoc = scenario.locations.find((l) => l.id === state.currentLocation);
  if (!currentLoc) return engineDiscoveries;

  // Match input to a searchable area at current location
  const matchedAreas: string[] = [];
  for (const area of currentLoc.searchableAreas) {
    // Match area name (e.g. "前台柜台", "储物柜", "发电机")
    if (rawInput.includes(area.name) || rawInput.includes(area.id)) {
      matchedAreas.push(area.id);
    }
  }

  // If no specific area matched but player is searching generically at this location,
  // match ALL areas at this location (e.g. "搜索这里" or "搜索周围")
  if (matchedAreas.length === 0) {
    const genericSearchTerms = ["这里", "周围", "房间", "四周", "附近"];
    if (genericSearchTerms.some((kw) => rawInput.includes(kw))) {
      for (const area of currentLoc.searchableAreas) {
        matchedAreas.push(area.id);
      }
    }
  }

  if (matchedAreas.length === 0) return engineDiscoveries;

  // Auto-grant search-discoverable clues
  for (const clue of scenario.clues) {
    if (state.discoveredClues.includes(clue.id)) continue;
    if (clue.location !== state.currentLocation) continue;
    if (clue.discoveryMethod !== "search" && clue.discoveryMethod !== "observation") continue;
    if (clue.searchArea && !matchedAreas.includes(clue.searchArea)) continue;

    // Check prerequisites
    if (clue.requiredClues && !clue.requiredClues.every((c) => state.discoveredClues.includes(c))) continue;
    if (clue.requiredFlags && !clue.requiredFlags.every((f) => state.globalFlags[f])) continue;

    // Skill check: still respect it, but if the GM already passed us this clue, don't block
    // For engine fallback: skip skill-gated clues on first visit, allow if player has related clues
    if (clue.skillCheck) {
      const skill = clue.skillCheck.skill;
      const playerLevel = state.skillLevels[skill] || 0;
      let difficulty = clue.skillCheck.difficulty;
      // Reduce difficulty for related clues found
      if (clue.skillCheck.relatedClues) {
        const found = clue.skillCheck.relatedClues.filter((c) => state.discoveredClues.includes(c)).length;
        difficulty = Math.max(0, difficulty - found);
      }
      if (playerLevel < difficulty) continue;
    }

    state.discoveredClues.push(clue.id);
    if (!gmResponse.stateChanges.discoveredClues) gmResponse.stateChanges.discoveredClues = [];
    if (!gmResponse.stateChanges.discoveredClues.includes(clue.id)) {
      gmResponse.stateChanges.discoveredClues.push(clue.id);
    }
    if (!gmProvidedClues.has(clue.id)) {
      engineDiscoveries.push({ type: "clue", id: clue.id, name: clue.name, description: clue.description });
    }
  }

  // Auto-grant dialogue clues whose prerequisites are ALL met at current location
  // (e.g. C07 at L06 when player already has C05+C06 — no longer needs skill check)
  for (const clue of scenario.clues) {
    if (state.discoveredClues.includes(clue.id)) continue;
    if (clue.location !== state.currentLocation) continue;
    if (clue.discoveryMethod !== "dialogue") continue;
    if (!clue.requiredClues || clue.requiredClues.length === 0) continue;
    if (!clue.requiredClues.every((c) => state.discoveredClues.includes(c))) continue;
    if (clue.requiredFlags && !clue.requiredFlags.every((f) => state.globalFlags[f])) continue;

    // All prerequisites met + player at correct location → auto-grant
    state.discoveredClues.push(clue.id);
    if (!gmResponse.stateChanges.discoveredClues) gmResponse.stateChanges.discoveredClues = [];
    if (!gmResponse.stateChanges.discoveredClues.includes(clue.id)) {
      gmResponse.stateChanges.discoveredClues.push(clue.id);
    }
    if (!gmProvidedClues.has(clue.id)) {
      engineDiscoveries.push({ type: "clue", id: clue.id, name: clue.name, description: clue.description });
    }
  }

  // Auto-grant items
  for (const item of scenario.items) {
    if (state.inventory.includes(item.id)) continue;
    if (item.location !== state.currentLocation) continue;
    if (!item.searchArea || !matchedAreas.includes(item.searchArea)) continue;

    state.inventory.push(item.id);
    if (item.effect?.type === "set_flag") {
      state.globalFlags[item.effect.target] = true;
    }
    if (!gmResponse.stateChanges.discoveredItems) gmResponse.stateChanges.discoveredItems = [];
    if (!gmResponse.stateChanges.discoveredItems.includes(item.id)) {
      gmResponse.stateChanges.discoveredItems.push(item.id);
    }
    if (!gmProvidedItems.has(item.id)) {
      engineDiscoveries.push({ type: "item", id: item.id, name: item.name, description: item.description });
    }
  }

  return engineDiscoveries;
}

/**
 * Engine-driven world fact injection — deterministic triggers the GM shouldn't need to guess.
 * Called AFTER applyStateChanges so we see the latest state.
 */
function checkAutoWorldFacts(state: GameState, scenario: LoadedScenario, rawInput: string): void {
  // ── chen_hui_confronted ────────────────────────────────────────────────
  // Trigger when: player is at L01, has key clues, NPC02 is at L01,
  // input mentions Chen Hui AND contains confrontation language
  const CONFRONTATION_KEYWORDS = ["质问", "对质", "指控", "告诉你", "推了", "你杀", "你害", "坦白", "说实话", "你知道", "你无处可逃", "无法否认"];
  const CHEN_HUI_NAMES = ["陈慧", "老板娘"];
  const alreadySet = state.worldFacts.some((f) => f.id === "chen_hui_confronted");

  if (!alreadySet) {
    const hasC07 = state.discoveredClues.includes("C07");
    const hasC09 = state.discoveredClues.includes("C09");
    const hasC10 = state.discoveredClues.includes("C10");
    const atLobby = state.currentLocation === "L01";
    const npc02Here = scenario.npcs.find((n) => n.id === "NPC02")?.location === "L01";
    const mentionsChenHui = CHEN_HUI_NAMES.some((name) => rawInput.includes(name));
    const isConfront = mentionsChenHui && CONFRONTATION_KEYWORDS.some((kw) => rawInput.includes(kw));

    // Need at least 2 of 3 key clues + at lobby + confronting Chen Hui
    const keyClueCount = [hasC07, hasC09, hasC10].filter(Boolean).length;
    if (atLobby && npc02Here && keyClueCount >= 2 && isConfront) {
      state.worldFacts.push({
        id: "chen_hui_confronted",
        category: "npc_state",
        description: "玩家当面质问陈慧，展示了关键证据，陈慧无法回避。",
        createdAtTurn: state.currentTurn,
        location: "L01",
        witnesses: ["NPC02"],
        visible: true,
      });
    }
  }

  // ── chen_hui_escaped ───────────────────────────────────────────────────
  // If player has strong evidence (C09 or C10) but didn't confront Chen Hui
  // before dawn → she realizes she's exposed and disappears
  const chenConfronted = state.worldFacts.some((f) => f.id === "chen_hui_confronted");
  const chenEscaped = state.worldFacts.some((f) => f.id === "chen_hui_escaped");
  if (!chenConfronted && !chenEscaped) {
    const hasStrongEvidence = state.discoveredClues.includes("C09") || state.discoveredClues.includes("C10");
    const dawnApproaching = state.worldFacts.some((f) => f.id === "dawn_approaching" || f.id === "dawn_breaks");
    if (hasStrongEvidence && dawnApproaching) {
      state.worldFacts.push({
        id: "chen_hui_escaped",
        category: "npc_state",
        description: "天亮前，陈慧悄悄离开了旅馆。前台空着，保温杯还在，但人已经不在了。",
        createdAtTurn: state.currentTurn,
        location: "L01",
        visible: true,
      });
    }
  }

  // ── lin_xiaoyue_safe / lin_xiaoyue_harmed ─────────────────────────────
  // If she went missing and player visits L06 (her room area) → she's safe
  // If dawn breaks and she was never found → she's harmed
  const xiaoMissing = state.worldFacts.some((f) => f.id === "lin_xiaoyue_missing");
  const xiaoSafe = state.worldFacts.some((f) => f.id === "lin_xiaoyue_safe");
  const xiaoHarmed = state.worldFacts.some((f) => f.id === "lin_xiaoyue_harmed");

  if (xiaoMissing && !xiaoSafe && !xiaoHarmed) {
    if (state.currentLocation === "L06") {
      // Player went to check on her — she's safe
      state.worldFacts.push({
        id: "lin_xiaoyue_safe",
        category: "npc_state",
        description: "你在客房区找到了林小月，她安然无恙，独自坐在她的房间里。",
        createdAtTurn: state.currentTurn,
        location: "L06",
        visible: true,
      });
    } else if (state.worldFacts.some((f) => f.id === "dawn_breaks" || f.id === "dawn_approaching")) {
      // Dawn came and player never checked — too late
      state.worldFacts.push({
        id: "lin_xiaoyue_harmed",
        category: "npc_state",
        description: "天亮时你才想起林小月。她的房间门是反锁的，你来得太晚了。",
        createdAtTurn: state.currentTurn,
        location: "L06",
        visible: true,
      });
    }
  }
}

/**
 * Engine-side movement inference — if GM narrated movement but forgot to set locationChanged,
 * detect movement intent from raw input and auto-set the target location.
 */
function inferLocationChange(
  gmResponse: GMResponse,
  state: GameState,
  scenario: LoadedScenario,
  rawInput: string
): void {
  // Already set by GM — nothing to do
  if (gmResponse.stateChanges.locationChanged) return;

  // Location keyword map: fragments → locationId (order matters: more specific first)
  const LOCATION_KEYWORDS: Array<[string[], string]> = [
    [["地下室入口", "入口"], "L04"],
    [["地下室", "发电机房", "发电机室"], "L07"],
    [["大厅", "前台", "一楼大厅"], "L01"],
    [["厨房"], "L02"],
    [["员工区", "休息室", "员工休息室"], "L03"],
    [["二楼走廊", "二楼", "走廊"], "L05"],
    [["客房区", "客房"], "L06"],
  ];

  // Movement trigger words — must appear before or near the location name
  const MOVEMENT_TRIGGERS = ["回到", "返回", "去", "前往", "走向", "走到", "到达", "进入", "离开到", "走去"];

  const hasMovementTrigger = MOVEMENT_TRIGGERS.some((kw) => rawInput.includes(kw));
  if (!hasMovementTrigger) return;

  // Find which location the player intends to go to
  let targetLocationId: string | null = null;
  for (const [keywords, locId] of LOCATION_KEYWORDS) {
    if (locId === state.currentLocation) continue; // skip current location
    for (const kw of keywords) {
      if (rawInput.includes(kw)) {
        targetLocationId = locId;
        break;
      }
    }
    if (targetLocationId) break;
  }

  if (!targetLocationId) return;

  // Only allow movement to visited locations or adjacent locations
  const currentLoc = scenario.locations.find((l) => l.id === state.currentLocation);
  const isAdjacent = currentLoc?.connectedTo?.includes(targetLocationId) ?? false;
  const isVisited = state.visitedLocations.includes(targetLocationId);

  if (isAdjacent || isVisited) {
    gmResponse.stateChanges.locationChanged = targetLocationId;
    // Patch GM narrative if it incorrectly described movement as impossible
    const failureHints = ["没有直接通路", "无法前往", "找不到路", "无法抵达"];
    if (failureHints.some((hint) => gmResponse.narrative.includes(hint))) {
      const targetLoc = scenario.locations.find((l) => l.id === targetLocationId);
      gmResponse.narrative = `你迅速穿过熟悉的走廊，回到了${targetLoc?.name || targetLocationId}。` +
        gmResponse.narrative.split("\n").slice(1).join("\n");
    }
  }
}

function getSkillName(skill: string): string {
  const names: Record<string, string> = {
    perception: "感知力",
    persuasion: "说服力",
    courage: "胆量",
    technical: "技术",
    stealth: "隐匿",
  };
  return names[skill] || skill;
}
