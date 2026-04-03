import { describe, it, expect } from "vitest";
import { initializeGameState, updatePhaseByTurn } from "@/lib/store/game-store";
import { getScenario } from "./helpers/test-fixtures";

describe("initializeGameState", () => {
  const scenario = getScenario();

  it("returns correct initial values", () => {
    const state = initializeGameState(scenario, "R01");

    expect(state.scenarioId).toBe("stormy-night");
    expect(state.characterId).toBe("R01");
    expect(state.currentTurn).toBe(1);
    expect(state.currentPhase).toBe("blackout");
    expect(state.currentLocation).toBe("L01");
    expect(state.powerStatus).toBe("off");
    expect(state.weatherStatus).toBe("storm");
    expect(state.isEnded).toBe(false);
  });

  it("populates starting items from character data", () => {
    const state = initializeGameState(scenario, "R01");
    expect(state.inventory).toContain("I01");
  });

  it("populates skill levels from character baseSkills", () => {
    const state = initializeGameState(scenario, "R01");

    expect(state.skillLevels.perception).toBe(4);
    expect(state.skillLevels.persuasion).toBe(2);
    expect(state.skillLevels.courage).toBe(3);
    expect(state.skillLevels.technical).toBe(1);
    expect(state.skillLevels.stealth).toBe(2);
  });

  it("initializes witnessLog as empty array", () => {
    const state = initializeGameState(scenario, "R01");
    expect(state.witnessLog).toEqual([]);
  });

  it("initializes discoveredClues as empty array", () => {
    const state = initializeGameState(scenario, "R01");
    expect(state.discoveredClues).toEqual([]);
  });

  it("initializes visitedLocations with starting location", () => {
    const state = initializeGameState(scenario, "R01");
    expect(state.visitedLocations).toEqual(["L01"]);
  });

  it("initializes skillExperience with zeros for all skills", () => {
    const state = initializeGameState(scenario, "R01");
    expect(state.skillExperience.perception).toBe(0);
    expect(state.skillExperience.persuasion).toBe(0);
    expect(state.skillExperience.courage).toBe(0);
    expect(state.skillExperience.technical).toBe(0);
    expect(state.skillExperience.stealth).toBe(0);
  });

  it("initializes worldFacts from scenario initialFacts", () => {
    const state = initializeGameState(scenario, "R01");
    const factIds = state.worldFacts.map((f) => f.id);
    expect(factIds).toContain("power_out");
    expect(factIds).toContain("storm_active");
    expect(factIds).toContain("boss_missing");
  });
});

describe("updatePhaseByTurn", () => {
  const scenario = getScenario();

  it("sets phase to blackout at turn 1", () => {
    const state = initializeGameState(scenario, "R01");
    state.currentTurn = 1;
    updatePhaseByTurn(state, scenario);
    expect(state.currentPhase).toBe("blackout");
  });

  it("sets phase to exploration at turn 5", () => {
    const state = initializeGameState(scenario, "R01");
    state.currentTurn = 5;
    updatePhaseByTurn(state, scenario);
    expect(state.currentPhase).toBe("exploration");
  });

  it("sets phase to escalation at turn 12", () => {
    const state = initializeGameState(scenario, "R01");
    state.currentTurn = 12;
    updatePhaseByTurn(state, scenario);
    expect(state.currentPhase).toBe("escalation");
  });
});
