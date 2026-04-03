import type { GameState } from "../types/game-state";
import type { LoadedScenario } from "../types/scenario";
import type { WorldFacts, NpcKnowledge } from "../types/world-context";

/**
 * globalFlags → 中文可读标签映射
 * 用于让 LLM 理解世界状态变化
 */
const FLAG_LABELS: Record<string, string> = {
  has_flashlight: "玩家持有手电筒",
  basement_accessible: "地下室的门已被打开",
  basement_noise_heard: "地下室传来过巨响",
  chef_panicked: "厨师老张曾试图逃跑并大喊地下埋着不该埋的东西",
};

/**
 * 构建绝对物理事实——所有 NPC 都不可矛盾
 */
export function buildWorldFacts(
  state: GameState,
  scenario: LoadedScenario
): WorldFacts {
  // 玩家持有物品
  const playerItems: Record<string, string> = {};
  for (const itemId of state.inventory) {
    const item = scenario.items.find((i) => i.id === itemId);
    if (item) playerItems[itemId] = item.name;
  }

  // 活跃的 flags 转为中文标签
  const activeFlags: string[] = [];
  for (const [flag, value] of Object.entries(state.globalFlags)) {
    if (value && FLAG_LABELS[flag]) {
      activeFlags.push(FLAG_LABELS[flag]);
    }
  }

  // NPC 当前位置（可能被事件移动过）
  const npcLocations: Record<string, string> = {};
  for (const npc of scenario.npcs) {
    // 检查是否被事件移动过
    const moveEvents = state.firedEvents
      .map((eid) => scenario.events.find((e) => e.id === eid))
      .filter(Boolean);

    let currentLocation = npc.location;
    for (const event of moveEvents) {
      for (const effect of event!.effects) {
        if (effect.type === "npc_move" && effect.target === npc.id) {
          currentLocation = effect.value as string;
        }
      }
    }
    npcLocations[npc.id] = currentLocation;
  }

  return {
    playerItems,
    activeFlags,
    npcLocations,
    firedEvents: [...state.firedEvents],
    worldFacts: [...state.worldFacts],
    worldStatus: {
      turn: state.currentTurn,
      phase: state.currentPhase,
      powerStatus: state.powerStatus,
      weatherStatus: state.weatherStatus,
    },
  };
}

/**
 * 构建单个 NPC 的认知范围——规则引擎驱动
 */
export function buildNpcKnowledge(
  npcId: string,
  state: GameState,
  scenario: LoadedScenario
): NpcKnowledge {
  const npc = scenario.npcs.find((n) => n.id === npcId);
  if (!npc) return { knownFacts: [], witnessedActions: [] };

  const knownFacts: string[] = [];
  const witnessedActions: string[] = [];
  let emotionalOverride: string | undefined;

  // 1. NPC 预定义知识（来自角色数据）
  for (const clueId of npc.knownClues) {
    const clue = scenario.clues.find((c) => c.id === clueId);
    if (clue) {
      knownFacts.push(`你知道：${clue.description}`);
    }
  }

  // 2. 从 witnessLog 中提取该 NPC 亲眼目击的事情
  for (const record of state.witnessLog) {
    if (record.npcIdsPresent.includes(npcId)) {
      witnessedActions.push(record.fact);
    }
  }

  // 3. 公共事件：所有人都能感知到的（如地下室巨响）
  if (state.globalFlags.basement_noise_heard) {
    if (!knownFacts.some((f) => f.includes("巨响"))) {
      knownFacts.push("你听到过地下室传来的巨响，整栋楼都震动了");
    }
  }

  // 4. 事件驱动的情绪变化
  if (npcId === "NPC01" && state.globalFlags.chef_panicked) {
    emotionalOverride = "极度恐惧，想逃离旅馆但被暴风雪困住";
  }

  // 5. 基于玩家发现的线索，NPC 可能感知到的变化
  //    （只有当 NPC 应该知道的线索被发现时）
  for (const clueId of state.discoveredClues) {
    if (npc.knownClues.includes(clueId)) {
      const clue = scenario.clues.find((c) => c.id === clueId);
      if (clue) {
        knownFacts.push(`玩家似乎已经发现了：${clue.name}`);
      }
    }
  }

  // 6. WorldFacts that this NPC witnessed
  for (const fact of state.worldFacts) {
    if (fact.witnesses?.includes(npcId) && fact.visible) {
      knownFacts.push(fact.description);
    }
  }

  // 去重
  const uniqueFacts = [...new Set(knownFacts)];
  const uniqueWitnessed = [...new Set(witnessedActions)];

  return {
    knownFacts: uniqueFacts,
    witnessedActions: uniqueWitnessed,
    emotionalOverride,
  };
}

/**
 * 查找当前位于某地点的所有 NPC ID
 */
export function findNPCsAtLocation(
  scenario: LoadedScenario,
  state: GameState,
  locationId: string
): string[] {
  const npcIds: string[] = [];
  for (const npc of scenario.npcs) {
    // 检查 NPC 是否被事件移动过
    let currentLocation = npc.location;
    for (const eventId of state.firedEvents) {
      const event = scenario.events.find((e) => e.id === eventId);
      if (!event) continue;
      for (const effect of event.effects) {
        if (effect.type === "npc_move" && effect.target === npc.id) {
          currentLocation = effect.value as string;
        }
      }
    }
    if (currentLocation === locationId) {
      npcIds.push(npc.id);
    }
  }
  return npcIds;
}
