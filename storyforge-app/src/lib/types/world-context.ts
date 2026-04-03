/** 目击记录：某事发生时谁在场 */
export interface WitnessRecord {
  turn: number;
  locationId: string;
  /** 事发时在场的 NPC ID 列表 */
  npcIdsPresent: string[];
  /** 可读的事实描述，如"玩家从前台柜台取走了总钥匙" */
  fact: string;
  category:
    | "item_taken"
    | "item_used"
    | "clue_found"
    | "event_fired"
    | "player_action";
}

/** 物理事实：绝对真相，所有 NPC 不可矛盾 */
export interface WorldFacts {
  /** 玩家持有物品 itemId → 名称 */
  playerItems: Record<string, string>;
  /** 当前生效的 globalFlags 的中文标签 */
  activeFlags: string[];
  /** NPC 当前位置 npcId → locationId */
  npcLocations: Record<string, string>;
  /** 已触发的事件 ID */
  firedEvents: string[];
  /** 世界事实 */
  worldFacts: import("../types/game-state").WorldFact[];
  /** 世界状态 */
  worldStatus: {
    turn: number;
    phase: string;
    powerStatus: string;
    weatherStatus: string;
  };
}

/** 单个 NPC 的认知范围，由规则引擎计算 */
export interface NpcKnowledge {
  /** 该 NPC 知道的事实（紧凑的中文短句） */
  knownFacts: string[];
  /** 该 NPC 亲眼目击的事情 */
  witnessedActions: string[];
  /** 事件引发的情绪覆盖（可选） */
  emotionalOverride?: string;
}
