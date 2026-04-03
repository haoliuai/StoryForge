import { describe, it, expect } from "vitest";
import { parseAction } from "@/lib/engine/action-parser";
import { getScenario, freshState, stateAtLocation, stateWithItems } from "./helpers/test-fixtures";

describe("parseAction", () => {
  const scenario = getScenario();

  describe("search actions", () => {
    it("parses '搜索前台柜台' as search", () => {
      const state = freshState(); // at L01
      const result = parseAction("搜索前台柜台", state, scenario);
      expect(result.type).toBe("search");
    });

    it("resolves search target to front_desk area", () => {
      const state = freshState();
      const result = parseAction("搜索前台柜台", state, scenario);
      expect(result.type).toBe("search");
      expect(result.target).toBe("front_desk");
    });
  });

  describe("move actions", () => {
    it("parses '去厨房' as move with target L02", () => {
      const state = freshState(); // at L01
      const result = parseAction("去厨房", state, scenario);
      expect(result.type).toBe("move");
      expect(result.target).toBe("L02");
    });
  });

  describe("talk actions", () => {
    it("parses '老板娘，你老公去哪了' as talk targeting NPC02", () => {
      const state = freshState(); // at L01 where NPC02 is
      const result = parseAction("老板娘，你老公去哪了", state, scenario);
      expect(result.type).toBe("talk");
      expect(result.target).toBe("NPC02");
    });

    it("parses '和老板娘说：钥匙在哪' as talk targeting NPC02", () => {
      const state = freshState();
      const result = parseAction("和老板娘说：钥匙在哪", state, scenario);
      expect(result.type).toBe("talk");
      expect(result.target).toBe("NPC02");
    });

    it("parses '跟厨师聊聊' at L02 as talk targeting NPC01", () => {
      const state = stateAtLocation("L02"); // NPC01 is at L02
      const result = parseAction("跟厨师聊聊", state, scenario);
      expect(result.type).toBe("talk");
      expect(result.target).toBe("NPC01");
    });
  });

  describe("observe actions", () => {
    it("parses '环顾四周' as observe", () => {
      const state = freshState();
      const result = parseAction("环顾四周", state, scenario);
      expect(result.type).toBe("observe");
    });
  });

  describe("use_item actions", () => {
    it("parses '使用备用手电筒' as use_item targeting I02 when in inventory", () => {
      const state = stateWithItems("I02");
      const result = parseAction("使用备用手电筒", state, scenario);
      expect(result.type).toBe("use_item");
      expect(result.target).toBe("I02");
    });

    it("does not match use_item when item is not in inventory", () => {
      const state = freshState(); // only has I01
      const result = parseAction("使用手电筒", state, scenario);
      // use_item keyword matches but no item target found, falls through
      expect(result.type).toBe("use_item");
      expect(result.target).toBeUndefined();
    });
  });

  describe("interact actions (force words override move)", () => {
    it("parses '一脚踹开门' as interact, not move", () => {
      const state = freshState();
      const result = parseAction("一脚踹开门", state, scenario);
      expect(result.type).toBe("interact");
    });

    it("parses '去走廊尽头的门，一脚踹开' as interact due to force words", () => {
      const state = freshState();
      const result = parseAction("去走廊尽头的门，一脚踹开", state, scenario);
      // "去" matches move keyword, but "踹" is a force word that overrides to interact
      expect(result.type).toBe("interact");
      expect(result.target).toBeUndefined();
    });
  });

  describe("detail and rawInput preservation", () => {
    it("preserves rawInput and trimmed detail", () => {
      const state = freshState();
      const result = parseAction("  去厨房  ", state, scenario);
      expect(result.rawInput).toBe("  去厨房  ");
      expect(result.detail).toBe("去厨房");
    });
  });
});
