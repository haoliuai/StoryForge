import { describe, it, expect } from "vitest";
import { resolve } from "@/lib/engine/resolver";
import {
  getScenario,
  freshState,
  stateWithItems,
  stateAtLocation,
  stateWithFlags,
  stateWithClues,
} from "./helpers/test-fixtures";
import type { ParsedAction } from "@/lib/types/action";

describe("resolve", () => {
  const scenario = getScenario();

  describe("move", () => {
    it("succeeds moving from L01 to L02 (connected)", () => {
      const state = freshState(); // at L01
      const action: ParsedAction = { type: "move", target: "L02", rawInput: "去厨房" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("success");
      expect(result.locationChanged).toBe("L02");
      expect(result.dangerDelta).toBe(3);
      expect(result.requiresCommit).toBe(true);
    });

    it("fails moving from L01 to L07 (not connected)", () => {
      const state = freshState(); // at L01
      const action: ParsedAction = { type: "move", target: "L07", rawInput: "去发电机房" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("failure");
      expect(result.locationChanged).toBeUndefined();
      expect(result.dangerDelta).toBe(5); // BASE (3) + FAILURE_BONUS (2)
    });

    it("fails moving from L04 to L07 without basement_accessible flag", () => {
      const state = stateAtLocation("L04");
      // L07 requires phase exploration and flag basement_accessible
      // Set phase to exploration so only the flag blocks it
      state.currentPhase = "exploration";
      const action: ParsedAction = { type: "move", target: "L07", rawInput: "去发电机房" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("failure");
      expect(result.locationChanged).toBeUndefined();
    });

    it("succeeds moving from L04 to L07 with basement_accessible flag and exploration phase", () => {
      const state = stateAtLocation("L04");
      state.currentPhase = "exploration";
      state.globalFlags.basement_accessible = true;
      const action: ParsedAction = { type: "move", target: "L07", rawInput: "去发电机房" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("success");
      expect(result.locationChanged).toBe("L07");
    });
  });

  describe("search", () => {
    it("discovers I02 and C01 when searching L01/front_desk", () => {
      const state = freshState(); // at L01, no items/clues yet (except I01 in inventory)
      const action: ParsedAction = { type: "search", target: "front_desk", rawInput: "搜索前台柜台" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("success");
      // I02 is at L01/front_desk
      expect(result.discoveredItems).toContain("I02");
      // C01 is at L01/front_desk, discoveryMethod=search, no skill check
      expect(result.discoveredClues).toContain("C01");
      // C02 requires perception skill >= 2, and character has perception at level 3, so it WILL be found
      expect(result.discoveredClues).toContain("C02");
      // I02 sets has_flashlight flag
      expect(result.flagsSet).toHaveProperty("has_flashlight", true);
    });

    it("does not discover duplicates on second search", () => {
      const state = freshState();
      // Simulate already having found C01 and I02
      state.discoveredClues.push("C01");
      state.inventory.push("I02");

      const action: ParsedAction = { type: "search", target: "front_desk", rawInput: "搜索前台柜台" };
      const result = resolve(action, state, scenario);

      expect(result.discoveredClues).not.toContain("C01");
      expect(result.discoveredItems).not.toContain("I02");
    });

    it("generates witnessableFacts for discovered items", () => {
      const state = freshState();
      const action: ParsedAction = { type: "search", target: "front_desk", rawInput: "搜索前台柜台" };
      const result = resolve(action, state, scenario);

      expect(result.witnessableFacts).toBeDefined();
      expect(result.witnessableFacts!.length).toBeGreaterThan(0);
    });

    it("search requiresCommit defaults to true", () => {
      const state = freshState();
      const action: ParsedAction = { type: "search", target: "front_desk", rawInput: "搜索前台柜台" };
      const result = resolve(action, state, scenario);
      expect(result.requiresCommit).toBe(true);
    });
  });

  describe("talk", () => {
    it("matches NPC02 dialogueHint about 老板", () => {
      const state = freshState(); // at L01 where NPC02 is
      const action: ParsedAction = { type: "talk", target: "NPC02", rawInput: "老板娘，你老公去哪了" };
      const result = resolve(action, state, scenario);

      // "老板" and "老公" are keywords in NPC02's first dialogue hint
      expect(result.outcome).toBeDefined();
      expect(result.npcId).toBe("NPC02");
    });

    it("talk that reveals a clue sets requiresCommit = true", () => {
      const state = freshState(); // at L01
      // Ask specifically about 总钥匙 — NPC02 has hint with keywords ["钥匙","总钥匙","master key","key"] and revealsClue: C01
      // Use only 钥匙 keyword and avoid 老板 keyword to ensure the right hint matches
      const action: ParsedAction = { type: "talk", target: "NPC02", rawInput: "钥匙在哪里" };
      const result = resolve(action, state, scenario);

      expect(result.discoveredClues).toContain("C01");
      expect(result.requiresCommit).toBe(true);
    });

    it("casual talk without clue reveal sets requiresCommit = false", () => {
      const state = freshState();
      // Already have C01 so it won't be revealed again
      state.discoveredClues.push("C01");
      const action: ParsedAction = { type: "talk", target: "NPC02", rawInput: "钥匙在哪里" };
      const result = resolve(action, state, scenario);

      expect(result.requiresCommit).toBe(false);
    });

    it("fails when NPC is not at current location", () => {
      const state = freshState(); // at L01, NPC01 is at L02
      const action: ParsedAction = { type: "talk", target: "NPC01", rawInput: "和厨师聊聊" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("failure");
    });
  });

  describe("use_item", () => {
    it("use I03 sets basement_accessible flag", () => {
      const state = stateWithItems("I03");
      const action: ParsedAction = { type: "use_item", target: "I03", rawInput: "使用地下室钥匙" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("success");
      expect(result.flagsSet).toHaveProperty("basement_accessible", true);
    });

    it("fails when item is not in inventory", () => {
      const state = freshState(); // only has I01
      const action: ParsedAction = { type: "use_item", target: "I03", rawInput: "使用地下室钥匙" };
      const result = resolve(action, state, scenario);

      expect(result.outcome).toBe("failure");
    });
  });

  describe("observe", () => {
    it("observe is a free action (requiresCommit not overridden to true)", () => {
      const state = freshState();
      const action: ParsedAction = { type: "observe", rawInput: "环顾四周" };
      const result = resolve(action, state, scenario);

      // observe is not in COMMIT_ACTIONS set, so default is false
      expect(result.requiresCommit).toBe(false);
    });
  });
});
