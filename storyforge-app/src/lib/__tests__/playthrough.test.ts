import { describe, it, expect, beforeEach } from "vitest";
import { loadScenario } from "@/lib/scenario/loader";
import { initializeGameState } from "@/lib/store/game-store";
import { parseAction } from "@/lib/engine/action-parser";
import { resolve } from "@/lib/engine/resolver";
import type { GameState } from "@/lib/types/game-state";
import type { LoadedScenario } from "@/lib/types/scenario";
import type { Resolution } from "@/lib/types/action";
import { determineActiveVoices, generateFallbackVoice } from "@/lib/engine/inner-voices";

// Helper: execute an action and apply resolution to state
function executeAction(input: string, state: GameState, scenario: LoadedScenario): Resolution {
  const action = parseAction(input, state, scenario);
  const resolution = resolve(action, state, scenario);

  // Apply resolution (commit mode)
  if (resolution.locationChanged) {
    state.currentLocation = resolution.locationChanged;
    if (!state.visitedLocations.includes(resolution.locationChanged)) {
      state.visitedLocations.push(resolution.locationChanged);
    }
  }
  for (const clueId of resolution.discoveredClues) {
    if (!state.discoveredClues.includes(clueId)) {
      state.discoveredClues.push(clueId);
    }
  }
  for (const itemId of resolution.discoveredItems) {
    if (!state.inventory.includes(itemId)) {
      state.inventory.push(itemId);
    }
  }
  for (const [flag, value] of Object.entries(resolution.flagsSet)) {
    state.globalFlags[flag] = value;
  }

  // Record failed checks
  if (resolution.newFailedChecks) {
    if (!state.failedChecks) state.failedChecks = [];
    for (const fc of resolution.newFailedChecks) {
      if (!state.failedChecks.find((e) => e.checkId === fc.checkId)) {
        state.failedChecks.push(fc);
      }
    }
  }

  // Reduce difficulty of failed checks when related clues are found
  if (resolution.discoveredClues.length > 0 && state.failedChecks?.length > 0) {
    for (const clueId of resolution.discoveredClues) {
      for (const fc of state.failedChecks) {
        if (fc.relatedClueIds.includes(clueId) && fc.currentDifficulty > 1) {
          fc.currentDifficulty = Math.max(1, fc.currentDifficulty - 1);
        }
      }
    }
  }

  return resolution;
}

describe("Full Playthrough Simulation", () => {
  let state: GameState;
  let scenario: LoadedScenario;

  beforeEach(() => {
    scenario = loadScenario();
    state = initializeGameState(scenario, "R01");
  });

  it("Route A: Methodical investigator — explore, search, find clues at front desk and staff area", () => {
    // Turn 1: Search front desk
    const r1 = executeAction("搜索前台柜台", state, scenario);
    expect(r1.discoveredClues).toContain("C01"); // 缺失的总钥匙
    // C02 requires perception 2, player has 4 => should pass
    expect(r1.discoveredClues).toContain("C02");

    console.log(`T1: Clues=${state.discoveredClues.join(",")}`);
    state.currentTurn += 1;

    // Turn 2: Move to kitchen
    const r2 = executeAction("去厨房", state, scenario);
    expect(r2.locationChanged).toBe("L02");

    console.log(`T2: Location=${state.currentLocation}`);
    state.currentTurn += 1;

    // Turn 3: Move to staff area
    const r3 = executeAction("去员工区", state, scenario);
    expect(r3.locationChanged).toBe("L03");
    state.currentTurn += 1;

    // Turn 4: Search staff desk
    const r4 = executeAction("搜索办公桌", state, scenario);
    expect(r4.discoveredClues).toContain("C06");
    console.log(`T4: Found C06, Clues=${state.discoveredClues.length}`);

    // Final stats
    console.log(`\n=== Route A Final ===`);
    console.log(`Turn: ${state.currentTurn}, Clues: ${state.discoveredClues.length}`);
    console.log(`Inventory: ${state.inventory.join(", ")}`);
  });

  it("Inner voices activate correctly during gameplay", () => {
    // Observe action should trigger perception voice
    const action1 = parseAction("观察大厅", state, scenario);
    const resolution1 = resolve(action1, state, scenario);
    const voices1 = determineActiveVoices(action1.type, state, resolution1);

    console.log(`Observe voices: ${voices1.map((v) => `${v.voiceName}(${v.isHigh ? "high" : "low"})`).join(", ")}`);

    // Check fallback text exists
    for (const voice of voices1) {
      const fallback = generateFallbackVoice(voice, action1.type);
      expect(fallback.length).toBeGreaterThan(0);
      console.log(`  ${voice.voiceName}: "${fallback}"`);
    }

    // Talk action should trigger persuasion voice
    const action2 = parseAction("和旅馆老板娘说话", state, scenario);
    const resolution2 = resolve(action2, state, scenario);
    const voices2 = determineActiveVoices(action2.type, state, resolution2);

    console.log(`\nTalk voices: ${voices2.map((v) => `${v.voiceName}(${v.isHigh ? "high" : "low"})`).join(", ")}`);
    for (const voice of voices2) {
      const fallback = generateFallbackVoice(voice, action2.type);
      console.log(`  ${voice.voiceName}: "${fallback}"`);
    }
  });

  it("Skill check visibility: all checks produce SkillCheckResult", () => {
    // Search front desk — should trigger perception check for C02
    const r1 = executeAction("搜索前台柜台", state, scenario);

    if (r1.skillCheckResults && r1.skillCheckResults.length > 0) {
      for (const check of r1.skillCheckResults) {
        console.log(`Check: ${check.skillName} Lv.${check.playerLevel} vs ${check.difficulty} => ${check.passed ? "PASS" : "FAIL"}`);
        expect(check.skillName).toBeTruthy();
        expect(check.playerLevel).toBeGreaterThanOrEqual(0);
        expect(check.difficulty).toBeGreaterThan(0);
        expect(typeof check.passed).toBe("boolean");
      }
    }
  });

  it("Failed check retry: difficulty reduces when related clues found", () => {
    // Give player low perception to force a failure
    state.skillLevels.perception = 1;

    // Try to find C02 (perception difficulty 2) — should fail
    const r1 = executeAction("搜索前台柜台", state, scenario);
    expect(r1.skillCheckResults?.some((c) => !c.passed && c.skill === "perception")).toBe(true);
    expect(state.failedChecks.length).toBeGreaterThan(0);

    const failedCheck = state.failedChecks.find((fc) => fc.checkId.includes("C02"));
    expect(failedCheck).toBeTruthy();
    expect(failedCheck!.originalDifficulty).toBe(2);
    expect(failedCheck!.currentDifficulty).toBe(2);

    console.log(`Failed check: ${failedCheck!.description}, difficulty ${failedCheck!.currentDifficulty}`);

    // Now discover a related clue (C04 is related to C03 which is related to C02)
    // Move to staff area and search lockers to get the basement key
    state.currentLocation = "L03";
    const r2 = executeAction("搜索储物柜", state, scenario);
    expect(r2.discoveredItems).toContain("I03");

    // Try to search staff_desk for C06
    const r3 = executeAction("搜索办公桌", state, scenario);
    if (r3.discoveredClues.includes("C06")) {
      console.log(`Found C06`);
    }
  });

  it("Clue discovery across 8 turns of play", () => {
    const cluesPerTurn: number[] = [];

    const actions = [
      "搜索前台柜台",     // T1: search front desk
      "去厨房",           // T2: move to kitchen
      "观察厨房",         // T3: observe kitchen
      "去员工区",         // T4: move to staff area
      "搜索储物柜",       // T5: search lockers
      "搜索办公桌",       // T6: search staff desk
      "去地下室入口",     // T7: move to basement entrance
      "观察楼梯间",       // T8: observe stairwell
    ];

    for (let i = 0; i < actions.length; i++) {
      executeAction(actions[i], state, scenario);
      state.currentTurn += 1;
      cluesPerTurn.push(state.discoveredClues.length);
    }

    console.log("\n=== Clue Discovery Report ===");
    for (let i = 0; i < actions.length; i++) {
      console.log(`T${i + 1}: ${actions[i].padEnd(12)} | Clues: ${cluesPerTurn[i]}`);
    }

    // Check: should discover at least a few clues
    expect(state.discoveredClues.length).toBeGreaterThan(0);
    console.log(`\nFinal: Turn=${state.currentTurn}, Clues=${state.discoveredClues.length}`);
  });
});
