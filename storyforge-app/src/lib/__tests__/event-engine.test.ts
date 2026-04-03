import { describe, it, expect } from "vitest";
import { checkEvents, applyEventEffects } from "@/lib/engine/event-engine";
import { getScenario, freshState, stateAtTurn, stateWithClues } from "./helpers/test-fixtures";

describe("checkEvents", () => {
  const scenario = getScenario();

  it("triggers E01 at turn 1", () => {
    const state = freshState(); // turn=1
    const events = checkEvents(state, scenario);

    const eventIds = events.map((e) => e.id);
    expect(eventIds).toContain("E01");
  });

  it("does not trigger E04 at turn 1", () => {
    const state = freshState();
    const events = checkEvents(state, scenario);

    const eventIds = events.map((e) => e.id);
    expect(eventIds).not.toContain("E04");
  });

  it("triggers E04 at turn 10", () => {
    const state = stateAtTurn(10);
    const events = checkEvents(state, scenario);

    const eventIds = events.map((e) => e.id);
    expect(eventIds).toContain("E04");
  });

  it("triggers E02 when player has 2 clues", () => {
    const state = stateWithClues("C01", "C02");
    const events = checkEvents(state, scenario);

    const eventIds = events.map((e) => e.id);
    expect(eventIds).toContain("E02");
  });

  it("does not re-trigger an already-fired non-repeatable event", () => {
    const state = freshState(); // turn=1
    state.firedEvents.push("E01");
    const events = checkEvents(state, scenario);

    const eventIds = events.map((e) => e.id);
    expect(eventIds).not.toContain("E01");
  });
});

describe("applyEventEffects", () => {
  const scenario = getScenario();

  it("E01 adds a fact about kitchen sounds", () => {
    const state = freshState();
    const event = scenario.events.find((e) => e.id === "E01")!;

    applyEventEffects(event, state, scenario);

    expect(state.firedEvents).toContain("E01");
    expect(state.worldFacts.some((f) => f.id === "kitchen_sounds_heard")).toBe(true);
  });

  it("E02 moves NPC03 to L01 and sets lin_xiaoyue_appeared flag", () => {
    const state = stateWithClues("C01", "C02");
    const event = scenario.events.find((e) => e.id === "E02")!;

    applyEventEffects(event, state, scenario);

    expect(state.globalFlags.lin_xiaoyue_appeared).toBe(true);
    expect(state.firedEvents).toContain("E02");
    const npc03 = scenario.npcs.find((n) => n.id === "NPC03")!;
    expect(npc03.location).toBe("L01");

    // Restore NPC03 location for other tests
    npc03.location = "L06";
  });

  it("does not add duplicate firedEvent entries", () => {
    const state = freshState();
    state.firedEvents.push("E01");
    const event = scenario.events.find((e) => e.id === "E01")!;

    applyEventEffects(event, state, scenario);

    const count = state.firedEvents.filter((id) => id === "E01").length;
    expect(count).toBe(1);
  });
});
