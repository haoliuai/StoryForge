import type { GameEvent, LoadedScenario } from "@/lib/types/scenario";
import type { GameState } from "@/lib/types/game-state";

export function checkEvents(state: GameState, scenario: LoadedScenario): GameEvent[] {
  return scenario.events
    .filter((e) => !state.firedEvents.includes(e.id) || e.isRepeatable)
    .filter((e) => evaluateTrigger(e, state));
}

function evaluateTrigger(event: GameEvent, state: GameState): boolean {
  const { type, condition } = event.trigger;

  switch (type) {
    case "turn":
      return condition.turn !== undefined && state.currentTurn === condition.turn;

    case "phase":
      return condition.phase !== undefined && state.currentPhase === condition.phase;

    case "clue_count":
      return condition.clueCount !== undefined && state.discoveredClues.length >= condition.clueCount;

    case "flag":
      return condition.flag !== undefined && state.globalFlags[condition.flag] === true;

    case "location_visit":
      return condition.locationId !== undefined && state.currentLocation === condition.locationId;

    default:
      return false;
  }
}

export function applyEventEffects(event: GameEvent, state: GameState, scenario: LoadedScenario): void {
  for (const effect of event.effects) {
    switch (effect.type) {
      case "add_fact": {
        // Supports: { target: "fact_id", value: "description", category?: "...", visible?: bool }
        const factId = effect.target;
        const factDesc = typeof effect.value === "string" ? effect.value : "";
        if (factId && !state.worldFacts.some((f) => f.id === factId)) {
          state.worldFacts.push({
            id: factId,
            category: (effect.category as import("../types/game-state").FactCategory) || "environment",
            description: factDesc,
            createdAtTurn: state.currentTurn,
            visible: effect.visible !== false,
          });
        }
        break;
      }

      case "remove_fact":
        if (typeof effect.target === "string") {
          state.worldFacts = state.worldFacts.filter((f) => f.id !== effect.target);
        }
        break;

      case "phase_change":
        if (typeof effect.value === "string") {
          state.currentPhase = effect.value;
        }
        break;

      case "npc_move":
        if (effect.target && typeof effect.value === "string") {
          const npc = scenario.npcs.find((n) => n.id === effect.target);
          if (npc) {
            npc.location = effect.value;
          }
        }
        break;

      case "reveal_clue":
        if (typeof effect.target === "string" && !state.discoveredClues.includes(effect.target)) {
          state.discoveredClues.push(effect.target);
        }
        break;

      case "set_flag":
        if (typeof effect.target === "string") {
          state.globalFlags[effect.target] = effect.value !== false;
        }
        break;

    }
  }

  // Mark event as fired
  if (!state.firedEvents.includes(event.id)) {
    state.firedEvents.push(event.id);
  }
}
