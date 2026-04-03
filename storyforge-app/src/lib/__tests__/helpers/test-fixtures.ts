import { loadScenario } from "@/lib/scenario/loader";
import { initializeGameState } from "@/lib/store/game-store";
import type { GameState } from "@/lib/types/game-state";
import type { LoadedScenario } from "@/lib/types/scenario";

let _scenario: LoadedScenario | null = null;

/** 获取剧本数据（单例缓存） */
export function getScenario(): LoadedScenario {
  if (!_scenario) _scenario = loadScenario();
  return _scenario;
}

/** 创建干净的初始游戏状态 */
export function freshState(): GameState {
  const scenario = getScenario();
  return initializeGameState(scenario, "R01");
}

/** 创建带有指定物品的状态 */
export function stateWithItems(...itemIds: string[]): GameState {
  const state = freshState();
  state.inventory.push(...itemIds);
  return state;
}

/** 创建在指定地点的状态 */
export function stateAtLocation(locationId: string): GameState {
  const state = freshState();
  state.currentLocation = locationId;
  if (!state.visitedLocations.includes(locationId)) {
    state.visitedLocations.push(locationId);
  }
  return state;
}

/** 创建带有指定线索的状态 */
export function stateWithClues(...clueIds: string[]): GameState {
  const state = freshState();
  state.discoveredClues.push(...clueIds);
  return state;
}

/** 创建带有指定 flags 的状态 */
export function stateWithFlags(flags: Record<string, boolean>): GameState {
  const state = freshState();
  Object.assign(state.globalFlags, flags);
  return state;
}

/** 创建指定回合数的状态 */
export function stateAtTurn(turn: number): GameState {
  const state = freshState();
  state.currentTurn = turn;
  return state;
}

/** 创建带有指定 worldFacts 的状态 */
export function stateWithFact(factId: string, description: string = ""): GameState {
  const state = freshState();
  state.worldFacts.push({ id: factId, category: "environment", description, createdAtTurn: 1, visible: true });
  return state;
}
