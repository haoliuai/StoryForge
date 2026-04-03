import { describe, it, expect, beforeEach } from "vitest";
import { loadScenario } from "@/lib/scenario/loader";
import { initializeGameState } from "@/lib/store/game-store";
import { parseAction } from "@/lib/engine/action-parser";
import { resolve } from "@/lib/engine/resolver";
import type { GameState } from "@/lib/types/game-state";
import type { LoadedScenario } from "@/lib/types/scenario";
import type { Resolution } from "@/lib/types/action";

function executeAction(input: string, state: GameState, scenario: LoadedScenario): Resolution {
  const action = parseAction(input, state, scenario);
  const resolution = resolve(action, state, scenario);
  if (resolution.locationChanged) {
    state.currentLocation = resolution.locationChanged;
    if (!state.visitedLocations.includes(resolution.locationChanged)) state.visitedLocations.push(resolution.locationChanged);
  }
  for (const clueId of resolution.discoveredClues) {
    if (!state.discoveredClues.includes(clueId)) state.discoveredClues.push(clueId);
  }
  for (const itemId of resolution.discoveredItems) {
    if (!state.inventory.includes(itemId)) state.inventory.push(itemId);
  }
  for (const [flag, value] of Object.entries(resolution.flagsSet)) {
    state.globalFlags[flag] = value;
  }
  // dangerDelta/truthDelta are computed but not applied in world-fact system
  return resolution;
}

describe("Thought Cabinet", () => {
  let state: GameState;
  let scenario: LoadedScenario;

  beforeEach(() => {
    scenario = loadScenario();
    state = initializeGameState(scenario, "R01");
  });

  it("thoughts.json loads correctly", () => {
    expect(scenario.thoughts.length).toBe(5);
    expect(scenario.thoughts[0].id).toBe("T01");
    expect(scenario.thoughts[0].unlockedByClue).toBe("C01");
    expect(scenario.thoughts[0].effects[0].type).toBe("skill_bonus");
  });

  it("discovering clue C01 unlocks thought T01", () => {
    // Search front desk to find C01
    executeAction("搜索前台柜台", state, scenario);
    expect(state.discoveredClues).toContain("C01");

    // Simulate what API route does: check for thought unlock
    for (const clueId of ["C01"]) {
      const thought = scenario.thoughts.find((t) => t.unlockedByClue === clueId);
      if (thought && !state.thoughtCabinet!.availableThoughts.includes(thought.id)) {
        state.thoughtCabinet!.availableThoughts.push(thought.id);
      }
    }

    expect(state.thoughtCabinet!.availableThoughts).toContain("T01");
  });

  it("think action is parsed correctly", () => {
    // Unlock T01 first
    state.thoughtCabinet!.availableThoughts.push("T01");

    const action = parseAction("思考钥匙的意义", state, scenario);
    expect(action.type).toBe("think");
    expect(action.target).toBe("T01");
  });

  it("think action with partial name match works", () => {
    state.thoughtCabinet!.availableThoughts.push("T01");

    const action = parseAction("思考钥匙", state, scenario);
    expect(action.type).toBe("think");
    expect(action.target).toBe("T01");
  });

  it("resolveThink succeeds when thought is available", () => {
    state.thoughtCabinet!.availableThoughts.push("T01");

    const action = parseAction("思考钥匙的意义", state, scenario);
    const resolution = resolve(action, state, scenario);

    expect(resolution.outcome).toBe("success");
    expect(resolution.requiresCommit).toBe(true);
    expect(resolution.description).toContain("钥匙的意义");
  });

  it("resolveThink fails when thought is not available", () => {
    // Don't unlock any thoughts
    const action = parseAction("思考钥匙的意义", state, scenario);
    const resolution = resolve(action, state, scenario);

    expect(resolution.outcome).toBe("failure");
  });

  it("resolveThink fails when slots are full", () => {
    state.thoughtCabinet!.availableThoughts.push("T01", "T02", "T03", "T04");

    // Fill all 3 slots
    state.thoughtCabinet!.slots.push(
      { thoughtId: "T01", status: "internalizing", startedAtTurn: 1, completesAtTurn: 2 },
      { thoughtId: "T02", status: "internalizing", startedAtTurn: 1, completesAtTurn: 2 },
      { thoughtId: "T03", status: "internalizing", startedAtTurn: 1, completesAtTurn: 2 },
    );

    const action = parseAction("思考蓄意破坏", state, scenario);
    const resolution = resolve(action, state, scenario);

    expect(resolution.outcome).toBe("failure");
    expect(resolution.description).toContain("思维槽已满");
  });

  it("completed slots don't count toward capacity", () => {
    state.thoughtCabinet!.availableThoughts.push("T01", "T02", "T03", "T04");

    // 2 completed + 1 internalizing = only 1 active
    state.thoughtCabinet!.slots.push(
      { thoughtId: "T01", status: "complete", startedAtTurn: 1, completesAtTurn: 2 },
      { thoughtId: "T02", status: "complete", startedAtTurn: 1, completesAtTurn: 2 },
      { thoughtId: "T03", status: "internalizing", startedAtTurn: 1, completesAtTurn: 2 },
    );

    const action = parseAction("思考蓄意破坏", state, scenario);
    const resolution = resolve(action, state, scenario);

    expect(resolution.outcome).toBe("success");
  });

  it("thought completion applies skill bonus", () => {
    // Simulate thought completion (what API route does)
    const thought = scenario.thoughts[0]; // T01: perception +1
    const initialPerception = state.skillLevels.perception || 0;

    state.thoughtCabinet!.slots.push({
      thoughtId: thought.id,
      status: "internalizing",
      startedAtTurn: 1,
      completesAtTurn: 2,
    });

    // Simulate round advance + completion check
    state.currentTurn = 2;
    for (const slot of state.thoughtCabinet!.slots) {
      if (slot.status === "internalizing" && state.currentTurn >= slot.completesAtTurn) {
        slot.status = "complete";
        for (const effect of thought.effects) {
          if (effect.type === "skill_bonus") {
            state.skillLevels[effect.target] = (state.skillLevels[effect.target] || 0) + (effect.value as number);
          }
        }
      }
    }

    expect(state.skillLevels.perception).toBe(initialPerception + 1);
    expect(state.thoughtCabinet!.slots[0].status).toBe("complete");
  });

  it("T05 reduces danger and adds stealth", () => {
    const thought = scenario.thoughts[4]; // T05: stealth +1, danger -10
    expect(thought.id).toBe("T05");
    expect(thought.effects.length).toBe(2);
    expect(thought.effects[0].type).toBe("skill_bonus");
    expect(thought.effects[0].target).toBe("stealth");
    expect(thought.effects[1].type).toBe("reduce_danger");
    expect(thought.effects[1].value).toBe(10);
  });

  it("no target lists available thoughts", () => {
    state.thoughtCabinet!.availableThoughts.push("T01", "T02");

    const action = parseAction("思考", state, scenario);
    const resolution = resolve(action, state, scenario);

    expect(resolution.outcome).toBe("failure");
    expect(resolution.description).toContain("钥匙的意义");
    expect(resolution.description).toContain("有人在隐瞒");
  });
});
