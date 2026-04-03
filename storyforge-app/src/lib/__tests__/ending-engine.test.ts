import { describe, it, expect } from "vitest";
import { checkEnding } from "@/lib/engine/ending-engine";
import { getScenario, freshState, stateWithClues, stateWithFact } from "./helpers/test-fixtures";

describe("checkEnding", () => {
  const scenario = getScenario();

  it("returns null for normal early game state", () => {
    const state = freshState();
    const ending = checkEnding(state, scenario);
    expect(ending).toBeNull();
  });

  it("returns END02 (neutral) when dawn_breaks fact exists", () => {
    const state = stateWithFact("dawn_breaks", "天亮了");
    const ending = checkEnding(state, scenario);

    expect(ending).not.toBeNull();
    expect(ending!.id).toBe("END02");
    expect(ending!.type).toBe("neutral");
  });

  it("returns END03 (bad) when lin_xiaoyue_harmed fact exists", () => {
    const state = stateWithFact("lin_xiaoyue_harmed", "林小月受伤");
    const ending = checkEnding(state, scenario);

    expect(ending).not.toBeNull();
    expect(ending!.id).toBe("END03");
    expect(ending!.type).toBe("bad");
  });

  it("returns END04 (bad) when chen_hui_escaped fact exists", () => {
    const state = stateWithFact("chen_hui_escaped", "陈慧逃跑了");
    const ending = checkEnding(state, scenario);

    expect(ending).not.toBeNull();
    expect(ending!.id).toBe("END04");
    expect(ending!.type).toBe("bad");
  });

  it("END03 takes priority over END02 when both facts exist (priority 18 vs 3)", () => {
    const state = freshState();
    state.worldFacts.push(
      { id: "dawn_breaks", category: "environment", description: "", createdAtTurn: 1, visible: true },
      { id: "lin_xiaoyue_harmed", category: "npc_state", description: "", createdAtTurn: 1, visible: true },
    );

    const ending = checkEnding(state, scenario);

    expect(ending).not.toBeNull();
    expect(ending!.id).toBe("END03");
  });

  it("returns END01 (good) with C07+C09+C10+chen_hui_confronted", () => {
    const state = stateWithClues("C07", "C09", "C10");
    state.worldFacts.push({ id: "chen_hui_confronted", category: "npc_state", description: "", createdAtTurn: 1, visible: true });

    const ending = checkEnding(state, scenario);

    expect(ending).not.toBeNull();
    expect(ending!.id).toBe("END01");
    expect(ending!.type).toBe("good");
  });

  it("does not return END01 without chen_hui_confronted fact", () => {
    const state = stateWithClues("C07", "C09", "C10");
    // No chen_hui_confronted fact

    const ending = checkEnding(state, scenario);

    if (ending) {
      expect(ending.id).not.toBe("END01");
    }
  });

  it("returns END05 (neutral) with C10 + chose_silence flag", () => {
    const state = stateWithClues("C10");
    state.globalFlags["chose_silence"] = true;

    const ending = checkEnding(state, scenario);

    expect(ending).not.toBeNull();
    expect(ending!.id).toBe("END05");
  });
});
