import type { GameState, WorldFact } from "@/lib/types/game-state";
import type { LoadedScenario } from "@/lib/types/scenario";
import { findCharacter } from "@/lib/scenario/loader";

// Use globalThis to survive HMR in dev mode
const globalStore = globalThis as unknown as { __storyforge_game?: GameState | null };

export function getGameState(): GameState | null {
  return globalStore.__storyforge_game ?? null;
}

export function setGameState(state: GameState): void {
  globalStore.__storyforge_game = state;
}

export function clearGameState(): void {
  globalStore.__storyforge_game = null;
}

export function initializeGameState(scenario: LoadedScenario, characterId: string = "R01"): GameState {
  const character = findCharacter(scenario, characterId);
  const init = scenario.scenario.initialState;

  const baseSkills = character?.baseSkills || character?.skills || {};

  // Convert initialFacts from scenario to WorldFact[]
  const worldFacts: WorldFact[] = (init.initialFacts || []).map((f) => ({
    id: f.id,
    category: f.category,
    description: f.description,
    createdAtTurn: 1,
    location: f.location,
    visible: f.visible,
  }));

  const state: GameState = {
    scenarioId: scenario.scenario.id,
    characterId,
    currentTurn: 1,
    currentPhase: init.phase,
    currentLocation: init.startingLocationId,
    worldFacts,
    powerStatus: init.powerStatus,
    weatherStatus: init.weatherStatus,
    discoveredClues: [],
    inventory: character?.startingItems ? [...character.startingItems] : [],
    visitedLocations: [init.startingLocationId],
    globalFlags: { ...init.globalFlags },
    firedEvents: [],
    narrativeLog: [],
    isEnded: false,
    npcConversationHistory: {},
    npcRelationships: {},
    npcLocations: Object.fromEntries(scenario.npcs.map((n) => [n.id, n.location])),
    skillLevels: { ...baseSkills },
    skillExperience: Object.fromEntries(Object.keys(baseSkills).map((k) => [k, 0])),
    trialActionsThisTurn: 0,
    witnessLog: [],
    failedChecks: [],
    thoughtCabinet: { slots: [], maxSlots: 3, availableThoughts: [] },
  };

  globalStore.__storyforge_game = state;
  return state;
}

/**
 * Update phase based on turn number as a rough heuristic.
 * The GM will override via phase_change events for more precise control.
 */
export function updatePhaseByTurn(state: GameState, scenario: LoadedScenario): void {
  // First check if any phase has a roundRange that matches
  for (const phase of scenario.scenario.phases) {
    if (phase.roundRange && state.currentTurn >= phase.roundRange[0] && state.currentTurn <= phase.roundRange[1]) {
      state.currentPhase = phase.id;
      return;
    }
  }

  // Fallback: turn-based heuristic
  const phaseIds = scenario.scenario.phases.map((p) => p.id);
  if (state.currentTurn <= 3 && phaseIds.length >= 1) {
    state.currentPhase = phaseIds[0]; // blackout
  } else if (state.currentTurn <= 10 && phaseIds.length >= 2) {
    state.currentPhase = phaseIds[1]; // exploration
  } else if (state.currentTurn <= 15 && phaseIds.length >= 3) {
    state.currentPhase = phaseIds[2]; // escalation
  } else if (phaseIds.length >= 4) {
    state.currentPhase = phaseIds[3]; // climax
  }
}
