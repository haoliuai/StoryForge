import type { GameState } from "@/lib/types/game-state";
import type { LoadedScenario } from "@/lib/types/scenario";

/**
 * Convert internal GameState (with IDs) to a display-friendly version (with names).
 * The internal state keeps IDs for logic; the display state replaces them with human-readable names.
 */
export function toDisplayState(state: GameState, scenario: LoadedScenario): GameState {
  const locationName = scenario.locations.find((l) => l.id === state.currentLocation)?.name || state.currentLocation;

  const phaseName = scenario.scenario.phases.find((p) => p.id === state.currentPhase)?.name || state.currentPhase;

  const clueNames = state.discoveredClues.map((id) => {
    const clue = scenario.clues.find((c) => c.id === id);
    return clue?.name || id;
  });

  const itemNames = state.inventory.map((id) => {
    const item = scenario.items.find((i) => i.id === id);
    return item?.name || id;
  });

  const endingTitle = state.endingId
    ? scenario.endings.find((e) => e.id === state.endingId)?.title || state.endingId
    : undefined;

  // Map thought IDs to names in thoughtCabinet
  const displayThoughtCabinet = state.thoughtCabinet ? {
    ...state.thoughtCabinet,
    availableThoughts: state.thoughtCabinet.availableThoughts.map((id) => {
      const t = scenario.thoughts.find((th) => th.id === id);
      return t?.name || id;
    }),
    slots: state.thoughtCabinet.slots.map((slot) => {
      const t = scenario.thoughts.find((th) => th.id === slot.thoughtId);
      return { ...slot, thoughtId: t?.name || slot.thoughtId };
    }),
  } : undefined;

  return {
    ...state,
    currentLocation: locationName,
    currentPhase: phaseName,
    discoveredClues: clueNames,
    inventory: itemNames,
    endingId: endingTitle,
    thoughtCabinet: displayThoughtCabinet,
    // worldFacts and npcRelationships pass through as-is
  };
}
