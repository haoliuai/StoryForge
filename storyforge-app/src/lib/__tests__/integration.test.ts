import { describe, it, expect } from "vitest";
import { parseAction } from "@/lib/engine/action-parser";
import { resolve } from "@/lib/engine/resolver";
import { checkEvents, applyEventEffects } from "@/lib/engine/event-engine";
import { checkEnding } from "@/lib/engine/ending-engine";
import { buildWorldFacts, buildNpcKnowledge, findNPCsAtLocation } from "@/lib/engine/world-context";
import { updatePhaseByTurn } from "@/lib/store/game-store";
import { getScenario, freshState } from "./helpers/test-fixtures";

describe("integration", () => {
  const scenario = getScenario();

  it("full turn: search front desk -> discover items and clues -> advance state", () => {
    const state = freshState();

    // 1. Parse the action
    const parsed = parseAction("搜索前台柜台", state, scenario);
    expect(parsed.type).toBe("search");

    // 2. Resolve the action
    const resolution = resolve(parsed, state, scenario);
    expect(resolution.outcome).toBe("success");
    expect(resolution.discoveredItems).toContain("I02");
    expect(resolution.discoveredClues).toContain("C01");

    // 3. Apply resolution to state
    state.inventory.push(...resolution.discoveredItems);
    state.discoveredClues.push(...resolution.discoveredClues);
    Object.assign(state.globalFlags, resolution.flagsSet);

    expect(state.inventory).toContain("I02");
    expect(state.discoveredClues).toContain("C01");
    expect(state.globalFlags.has_flashlight).toBe(true);

    // 4. Check events
    const events = checkEvents(state, scenario);
    // E01 fires at turn 1
    const e01 = events.find((e) => e.id === "E01");
    expect(e01).toBeDefined();

    // 5. Apply event effects — E01 adds a kitchen_sounds_heard fact
    applyEventEffects(e01!, state, scenario);
    expect(state.worldFacts.some((f) => f.id === "kitchen_sounds_heard")).toBe(true);

    // 6. Check ending (should be null early game)
    const ending = checkEnding(state, scenario);
    expect(ending).toBeNull();
  });

  it("NPC awareness consistency: NPC sees what happens at their location", () => {
    const state = freshState(); // at L01

    // Search front desk at L01 where NPC02 is
    const parsed = parseAction("搜索前台柜台", state, scenario);
    const resolution = resolve(parsed, state, scenario);

    // Record witness facts for NPCs present
    if (resolution.witnessableFacts) {
      const npcsHere = findNPCsAtLocation(scenario, state, state.currentLocation);
      for (const fact of resolution.witnessableFacts) {
        state.witnessLog.push({
          turn: state.currentTurn,
          locationId: state.currentLocation,
          npcIdsPresent: npcsHere,
          fact,
          category: "item_taken",
        });
      }
    }

    // NPC02 at L01 should have witnessed the search
    const npc02Knowledge = buildNpcKnowledge("NPC02", state, scenario);
    expect(npc02Knowledge.witnessedActions.length).toBeGreaterThan(0);

    // NPC01 at L02 should NOT have witnessed it
    const npc01Knowledge = buildNpcKnowledge("NPC01", state, scenario);
    expect(npc01Knowledge.witnessedActions.length).toBe(0);
  });

  it("move -> talk -> clue trigger flow", () => {
    const state = freshState(); // at L01

    // 1. Move to kitchen
    const moveAction = parseAction("去厨房", state, scenario);
    const moveResult = resolve(moveAction, state, scenario);
    expect(moveResult.outcome).toBe("success");
    state.currentLocation = moveResult.locationChanged!;

    // 2. Talk to chef about 地下室 (reveals C04)
    const talkAction = parseAction("跟厨师聊聊地下室", state, scenario);
    expect(talkAction.type).toBe("talk");
    expect(talkAction.target).toBe("NPC01");

    const talkResult = resolve(talkAction, state, scenario);
    expect(talkResult.npcId).toBe("NPC01");
    expect(talkResult.discoveredClues).toContain("C04");
    expect(talkResult.requiresCommit).toBe(true);
  });

  it("multi-turn simulation with phase updates", () => {
    const state = freshState();

    // --- Turn 1 ---
    // Search front desk
    const search1 = resolve(
      { type: "search", target: "front_desk", rawInput: "搜索前台柜台" },
      state,
      scenario
    );
    state.inventory.push(...search1.discoveredItems);
    state.discoveredClues.push(...search1.discoveredClues);
    Object.assign(state.globalFlags, search1.flagsSet);

    // Check and apply turn 1 events
    for (const event of checkEvents(state, scenario)) {
      applyEventEffects(event, state, scenario);
    }

    // Advance to turn 5
    state.currentTurn = 5;
    updatePhaseByTurn(state, scenario);
    expect(state.currentPhase).toBe("exploration");

    // --- Move to staff area ---
    const move1 = resolve(
      { type: "move", target: "L03", rawInput: "去员工区" },
      state,
      scenario
    );
    expect(move1.outcome).toBe("success");
    state.currentLocation = move1.locationChanged!;

    // Search lockers to get I03 (basement key)
    const search2 = resolve(
      { type: "search", target: "lockers", rawInput: "搜索储物柜" },
      state,
      scenario
    );
    state.inventory.push(...search2.discoveredItems);
    state.discoveredClues.push(...search2.discoveredClues);
    Object.assign(state.globalFlags, search2.flagsSet);

    // I03 should be found and basement_accessible flag set
    expect(search2.discoveredItems).toContain("I03");
    expect(search2.flagsSet).toHaveProperty("basement_accessible", true);

    // Verify no ending yet
    const ending = checkEnding(state, scenario);
    expect(ending).toBeNull();

    // Verify world facts include initial facts
    const worldFacts = buildWorldFacts(state, scenario);
    expect(worldFacts.playerItems).toHaveProperty("I03");
  });
});
