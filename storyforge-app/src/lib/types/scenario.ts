// === Scenario Root ===
export interface Scenario {
  id: string;
  title: string;
  titleEn: string;
  description: string;
  setting: string;
  maxRounds?: number;
  phases: Phase[];
  initialState: InitialWorldState;
}

export interface Phase {
  id: string;
  name: string;
  description: string;
  roundRange?: [number, number];
}

export interface InitialWorldState {
  phase: string;
  powerStatus: "on" | "off";
  weatherStatus: "clear" | "storm";
  startingLocationId: string;
  globalFlags: Record<string, boolean>;
  initialFacts?: Array<{
    id: string;
    category: import("../types/game-state").FactCategory;
    description: string;
    location?: string;
    visible: boolean;
  }>;
}

// === Locations ===
export interface Location {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  connectedTo: string[];
  searchableAreas: SearchableArea[];
  requiredFlags?: string[];
  mapPosition: { x: number; y: number };
  floor: "1F" | "2F" | "B1";
}

export interface SearchableArea {
  id: string;
  name: string;
  description: string;
}

// === Characters (playable) ===
export interface Character {
  id: string;
  name: string;
  nameEn: string;
  publicIdentity: string;
  secretBackground: string;
  personalObjective: string;
  baseSkills: Record<string, number>;
  skills: Record<string, number>;
  maxSkillLevel: number;
  startingItems: string[];
}

// === NPCs ===
export interface NPC {
  id: string;
  name: string;
  nameEn: string;
  location: string;
  disposition: "friendly" | "neutral" | "hostile" | "fearful";
  personality: string;
  secrets: string[];
  emotionalState: string;
  knownClues: string[];
  dialogueHints: DialogueHint[];
}

export interface DialogueHint {
  topic: string;
  keywords: string[];
  response: string;
  revealsClue?: string;
  requiresSkillCheck?: SkillCheck;
  revealCondition?: string;
}

export interface SkillCheck {
  skill: string;
  difficulty: number;
  // DE retry mechanics
  retryable?: boolean;         // default true
  maxRetries?: number;         // default -1 (unlimited)
  relatedClues?: string[];     // clue IDs that reduce difficulty when found
  difficultyReduction?: number; // how much each related clue reduces (default 1)
}

// === Clues ===
export interface Clue {
  id: string;
  name: string;
  description: string;
  location: string;
  discoveryMethod: "search" | "dialogue" | "event" | "observation";
  searchArea?: string;
  requiredClues?: string[];
  requiredFlags?: string[];
  skillCheck?: SkillCheck;
}

// === Items ===
export interface Item {
  id: string;
  name: string;
  description: string;
  location: string;
  searchArea?: string;
  effect?: ItemEffect;
}

export interface ItemEffect {
  type: "unlock_location" | "reveal_clue" | "set_flag";
  target: string;
  value?: number;
}

// === Events ===
export interface GameEvent {
  id: string;
  name: string;
  description: string;
  publicNarration: string;
  trigger: EventTrigger;
  effects: EventEffect[];
  isRepeatable: boolean;
}

export interface EventTrigger {
  type: "turn" | "phase" | "clue_count" | "flag" | "location_visit";
  condition: {
    turn?: number;
    phase?: string;
    clueCount?: number;
    flag?: string;
    locationId?: string;
  };
}

export interface EventEffect {
  type: "narration" | "add_fact" | "remove_fact" | "phase_change" | "npc_move" | "reveal_clue" | "set_flag";
  target?: string;
  value?: number | string | boolean;
  /** add_fact: fact category (default "environment") */
  category?: string;
  /** add_fact: visibility (default true) */
  visible?: boolean;
}

// === Endings ===
export interface Ending {
  id: string;
  title: string;
  description: string;
  type: "good" | "neutral" | "bad";
  conditions: EndingCondition[];
  priority: number;
}

export interface EndingCondition {
  type: "fact_exists" | "has_clue" | "has_flag" | "turn" | "phase";
  operator: ">=" | "<=" | "==" | "!=" | ">" | "<";
  value: number | string | boolean;
}

// === Thoughts (DE Thought Cabinet) ===
export interface Thought {
  id: string;
  name: string;
  description: string;
  unlockedByClue: string;
  internalizationRounds: number;
  effects: ThoughtEffect[];
}

export interface ThoughtEffect {
  type: "skill_bonus" | "unlock_dialogue" | "set_flag";
  target: string;
  value: number | string | boolean;
}

// === Loaded scenario bundle ===
export interface LoadedScenario {
  scenario: Scenario;
  locations: Location[];
  characters: Character[];
  npcs: NPC[];
  clues: Clue[];
  items: Item[];
  events: GameEvent[];
  endings: Ending[];
  thoughts: Thought[];
  /** Enhanced NPC profiles for LLM-GM world simulation */
  npcProfiles: import("./gm").EnhancedNPCProfile[];
}
