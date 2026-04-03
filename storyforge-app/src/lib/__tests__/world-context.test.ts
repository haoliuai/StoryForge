import { describe, it, expect } from "vitest";
import {
  buildWorldFacts,
  buildNpcKnowledge,
  findNPCsAtLocation,
} from "@/lib/engine/world-context";
import {
  getScenario,
  freshState,
  stateWithItems,
  stateWithFlags,
} from "./helpers/test-fixtures";

describe("buildWorldFacts", () => {
  const scenario = getScenario();

  it("includes player items in playerItems map", () => {
    const state = stateWithItems("I02");
    const facts = buildWorldFacts(state, scenario);

    // freshState already includes I01, stateWithItems adds I02
    expect(facts.playerItems).toHaveProperty("I01", "记者笔记本");
    expect(facts.playerItems).toHaveProperty("I02", "备用手电筒");
  });

  it("includes Chinese labels for active flags", () => {
    const state = stateWithFlags({ has_flashlight: true, basement_accessible: true });
    const facts = buildWorldFacts(state, scenario);

    expect(facts.activeFlags).toContain("玩家持有手电筒");
    expect(facts.activeFlags).toContain("地下室的门已被打开");
  });

  it("does not include flags that are false", () => {
    const state = freshState(); // no flags set
    const facts = buildWorldFacts(state, scenario);

    expect(facts.activeFlags).toHaveLength(0);
  });

  it("includes worldStatus with turn, phase, powerStatus", () => {
    const state = freshState();
    const facts = buildWorldFacts(state, scenario);

    expect(facts.worldStatus.turn).toBe(1);
    expect(facts.worldStatus.phase).toBe("blackout");
    expect(facts.worldStatus.powerStatus).toBe("off");
  });
});

describe("buildNpcKnowledge", () => {
  const scenario = getScenario();

  it("includes witnessedActions for NPC present in witnessLog", () => {
    const state = freshState();
    state.witnessLog.push({
      turn: 1,
      locationId: "L01",
      npcIdsPresent: ["NPC02"],
      fact: "玩家从前台柜台取走了备用手电筒",
      category: "item_taken",
    });

    const knowledge = buildNpcKnowledge("NPC02", state, scenario);
    expect(knowledge.witnessedActions).toContain("玩家从前台柜台取走了备用手电筒");
  });

  it("does not include witnessedActions for NPC NOT present in witnessLog", () => {
    const state = freshState();
    state.witnessLog.push({
      turn: 1,
      locationId: "L01",
      npcIdsPresent: ["NPC02"],
      fact: "玩家从前台柜台取走了备用手电筒",
      category: "item_taken",
    });

    const knowledge = buildNpcKnowledge("NPC01", state, scenario);
    expect(knowledge.witnessedActions).not.toContain("玩家从前台柜台取走了备用手电筒");
  });

  it("sets emotionalOverride for NPC01 when chef_panicked flag is set", () => {
    const state = stateWithFlags({ chef_panicked: true });
    const knowledge = buildNpcKnowledge("NPC01", state, scenario);

    expect(knowledge.emotionalOverride).toBeDefined();
    expect(knowledge.emotionalOverride).toContain("极度恐惧");
  });

  it("does not set emotionalOverride for NPC01 without chef_panicked", () => {
    const state = freshState();
    const knowledge = buildNpcKnowledge("NPC01", state, scenario);

    expect(knowledge.emotionalOverride).toBeUndefined();
  });

  it("includes predefined knownFacts from NPC knownClues", () => {
    const state = freshState();
    // NPC02 knows C01 and C06
    const knowledge = buildNpcKnowledge("NPC02", state, scenario);

    // Should contain knowledge about C01 and C06
    expect(knowledge.knownFacts.some((f) => f.includes("总钥匙"))).toBe(true);
    // C06 description mentions 地下室 and 结构安全问题
    expect(knowledge.knownFacts.some((f) => f.includes("结构安全问题"))).toBe(true);
  });

  it("adds basement_noise_heard public knowledge when flag is set", () => {
    const state = stateWithFlags({ basement_noise_heard: true });
    const knowledge = buildNpcKnowledge("NPC01", state, scenario);

    expect(knowledge.knownFacts.some((f) => f.includes("巨响"))).toBe(true);
  });
});

describe("findNPCsAtLocation", () => {
  const scenario = getScenario();

  it("returns NPC02 at L01", () => {
    const state = freshState();
    const npcs = findNPCsAtLocation(scenario, state, "L01");
    expect(npcs).toContain("NPC02");
    expect(npcs).not.toContain("NPC01");
  });

  it("returns NPC01 at L02", () => {
    const state = freshState();
    const npcs = findNPCsAtLocation(scenario, state, "L02");
    expect(npcs).toContain("NPC01");
    expect(npcs).not.toContain("NPC02");
  });

  it("returns both NPCs at L01 after E04 fires (NPC01 moved to L01)", () => {
    const state = freshState();
    state.firedEvents.push("E04");

    const npcs = findNPCsAtLocation(scenario, state, "L01");
    expect(npcs).toContain("NPC01");
    expect(npcs).toContain("NPC02");
  });
});
