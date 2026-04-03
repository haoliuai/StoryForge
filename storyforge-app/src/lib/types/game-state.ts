import type { WitnessRecord } from "./world-context";
import type { SkillCheckResult, FailedCheck } from "./action";

// ============================================================
// World Fact — 世界事实，游戏状态的原子单位
// ============================================================

export type FactCategory = "environment" | "npc_state" | "physical_evidence" | "player_state" | "discovery" | "relationship";

export interface WorldFact {
  /** Unique identifier, e.g. "npc02_dead", "basement_door_open" */
  id: string;
  category: FactCategory;
  /** Chinese description for GM and player */
  description: string;
  /** When this fact was created */
  createdAtTurn: number;
  /** Where this happened */
  location?: string;
  /** Which NPCs witnessed this */
  witnesses?: string[];
  /** Whether the player knows about this fact */
  visible: boolean;
}

export interface NpcRelationship {
  /** trust / cautious / hostile / dead */
  status: "trust" | "cautious" | "hostile" | "dead";
  /** Chinese description of how they feel about the player */
  impression: string;
  /** Key things the NPC has told the player */
  keyDialogue: string[];
}

// ============================================================
// Game State — 世界事实驱动，无抽象数值
// ============================================================

export interface GameState {
  scenarioId: string;
  characterId: string;

  /** Current turn number (increments per player input) */
  currentTurn: number;
  /** Current narrative phase (driven by facts, not turn number) */
  currentPhase: string;
  currentLocation: string;

  // === World Facts (replaces dangerLevel, truthProgress, and more) ===
  /** All facts about the world — the single source of truth */
  worldFacts: WorldFact[];

  // === Environment (derived from worldFacts, kept for quick access) ===
  powerStatus: "on" | "off";
  weatherStatus: "clear" | "storm" | "storm_severe";

  // === Player knowledge & possessions ===
  discoveredClues: string[];
  inventory: string[];
  visitedLocations: string[];
  globalFlags: Record<string, boolean>;

  // === NPC state ===
  npcConversationHistory: Record<string, ConversationEntry[]>;
  /** NPC attitudes toward the player */
  npcRelationships: Record<string, NpcRelationship>;
  /** NPC current locations — engine-maintained, overrides scenario defaults */
  npcLocations: Record<string, string>;

  // === Events ===
  firedEvents: string[];

  // === Narrative ===
  narrativeLog: NarrativeEntry[];
  isEnded: boolean;
  endingId?: string;

  // === Character progression ===
  skillLevels: Record<string, number>;
  skillExperience: Record<string, number>;

  // === Tracking ===
  trialActionsThisTurn: number;
  witnessLog: WitnessRecord[];
  failedChecks: FailedCheck[];
  thoughtCabinet?: ThoughtCabinet;
}

// ============================================================
// Supporting Types
// ============================================================

export interface ConversationEntry {
  turn: number;
  speaker: "player" | "npc";
  text: string;
  revealedClue?: string;
  timestamp: number;
}

export interface NarrativeEntry {
  turn: number;
  type: "scene" | "action" | "result" | "event" | "private" | "ending" | "trial" | "skill_up" | "skill_check" | "inner_voice" | "npc_action";
  text: string;
  timestamp: number;
  skillCheck?: SkillCheckResult;
  innerVoice?: { skill: string; icon: string; isHigh: boolean };
}

export interface ThoughtSlot {
  thoughtId: string;
  status: "internalizing" | "complete";
  startedAtTurn: number;
  completesAtTurn: number;
}

export interface ThoughtCabinet {
  slots: ThoughtSlot[];
  maxSlots: number;
  availableThoughts: string[];
}
