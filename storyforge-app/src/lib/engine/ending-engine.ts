import type { Ending, LoadedScenario } from "@/lib/types/scenario";
import type { GameState } from "@/lib/types/game-state";

export function checkEnding(state: GameState, scenario: LoadedScenario): Ending | null {
  // Sort by priority descending (higher priority checked first)
  const sortedEndings = [...scenario.endings].sort((a, b) => b.priority - a.priority);

  for (const ending of sortedEndings) {
    if (evaluateAllConditions(ending, state)) {
      return ending;
    }
  }

  // Force ending if max turns exceeded (when maxRounds is defined)
  if (scenario.scenario.maxRounds && state.currentTurn > scenario.scenario.maxRounds) {
    // Find a fallback ending (lowest priority neutral/bad)
    const fallback = sortedEndings[sortedEndings.length - 1];
    return fallback || null;
  }

  return null;
}

function evaluateAllConditions(ending: Ending, state: GameState): boolean {
  return ending.conditions.every((cond) => evaluateCondition(cond, state));
}

function evaluateCondition(
  condition: { type: string; operator: string; value: number | string | boolean },
  state: GameState
): boolean {
  let actual: number | string | boolean;

  switch (condition.type) {
    case "fact_exists":
      // Check if a world fact with the given ID exists
      actual = state.worldFacts.some((f) => f.id === (condition.value as string));
      return condition.operator === "==" ? actual === true : actual === false;
    case "has_clue":
      // For has_clue, value is the clue ID string, operator is == or !=
      actual = state.discoveredClues.includes(condition.value as string);
      return condition.operator === "==" ? actual === true : actual === false;
    case "has_flag":
      actual = state.globalFlags[condition.value as string] === true;
      return condition.operator === "==" ? actual === true : actual === false;
    case "turn":
      actual = state.currentTurn;
      break;
    case "phase":
      actual = state.currentPhase;
      break;
    default:
      return false;
  }

  return compare(actual, condition.operator, condition.value);
}

function compare(
  actual: number | string | boolean,
  operator: string,
  expected: number | string | boolean
): boolean {
  switch (operator) {
    case ">=": return actual >= expected;
    case "<=": return actual <= expected;
    case "==": return actual === expected;
    case "!=": return actual !== expected;
    case ">":  return actual > expected;
    case "<":  return actual < expected;
    default:   return false;
  }
}
