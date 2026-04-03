/**
 * Physics Validator — 物理引擎
 * 校验 LLM-GM 返回的 stateChanges 不违反世界规则
 * correctable 错误自动修正，fatal 错误要求重试
 */

import type { GMResponse, GMStateChanges, ValidationResult, ValidationError } from "../types/gm";
import type { GameState } from "../types/game-state";
import type { LoadedScenario } from "../types/scenario";

const VALID_SKILLS = new Set(["perception", "persuasion", "courage", "technical", "stealth"]);
const MAX_DIFFICULTY = 5;
const MIN_DIFFICULTY = 1;

/** Build lookup indices from scenario data (cached per scenario) */
export interface EntityIndex {
  clueIds: Set<string>;
  itemIds: Set<string>;
  locationIds: Set<string>;
  npcIds: Set<string>;
  locationGraph: Map<string, string[]>; // id -> connectedTo
  clueLocations: Map<string, string>; // clueId -> locationId
  cluePrereqs: Map<string, { requiredClues?: string[]; requiredFlags?: string[] }>;
  itemLocations: Map<string, string>; // itemId -> locationId
}

let cachedIndex: EntityIndex | null = null;

export function buildEntityIndex(scenario: LoadedScenario): EntityIndex {
  if (cachedIndex) return cachedIndex;

  const index: EntityIndex = {
    clueIds: new Set(scenario.clues.map((c) => c.id)),
    itemIds: new Set(scenario.items.map((i) => i.id)),
    locationIds: new Set(scenario.locations.map((l) => l.id)),
    npcIds: new Set(scenario.npcs.map((n) => n.id)),
    locationGraph: new Map(),
    clueLocations: new Map(),
    cluePrereqs: new Map(),
    itemLocations: new Map(),
  };

  for (const loc of scenario.locations) {
    index.locationGraph.set(loc.id, loc.connectedTo);
  }
  for (const clue of scenario.clues) {
    index.clueLocations.set(clue.id, clue.location);
    index.cluePrereqs.set(clue.id, {
      requiredClues: clue.requiredClues,
      requiredFlags: clue.requiredFlags,
    });
  }
  for (const item of scenario.items) {
    index.itemLocations.set(item.id, item.location);
  }

  cachedIndex = index;
  return index;
}

/** Reset cache (for testing) */
export function resetEntityIndex(): void {
  cachedIndex = null;
}

export function validateGMResponse(
  response: GMResponse,
  state: GameState,
  scenario: LoadedScenario
): ValidationResult {
  const index = buildEntityIndex(scenario);
  const errors: ValidationError[] = [];
  const warnings: string[] = [];

  // Deep clone for sanitization
  const sanitized: GMResponse = JSON.parse(JSON.stringify(response));
  const changes = sanitized.stateChanges;

  // 1. Location validity
  if (changes.locationChanged) {
    if (!index.locationIds.has(changes.locationChanged)) {
      errors.push({
        field: "stateChanges.locationChanged",
        message: `Unknown location: ${changes.locationChanged}`,
        severity: "fatal",
      });
    } else {
      // Check connectivity (allow if connected, or if there's a valid flag-based bypass)
      const connections = index.locationGraph.get(state.currentLocation) || [];
      if (!connections.includes(changes.locationChanged) && changes.locationChanged !== state.currentLocation) {
        // Check if indirect path exists (allow 2-hop)
        let reachable = false;
        for (const mid of connections) {
          const midConns = index.locationGraph.get(mid) || [];
          if (midConns.includes(changes.locationChanged)) {
            reachable = true;
            break;
          }
        }
        if (!reachable) {
          // Correctable: remove the move, append a natural narrative hint
          errors.push({
            field: "stateChanges.locationChanged",
            message: `Location ${changes.locationChanged} not reachable from ${state.currentLocation}`,
            severity: "correctable",
          });
          sanitized.narrative += "\n\n你试图前往那个方向，但发现中间没有直接通路——也许需要先找到正确的路径。";
          changes.locationChanged = undefined;
        }
      }

      // Check required flags
      const targetLoc = scenario.locations.find((l) => l.id === changes.locationChanged);
      if (targetLoc?.requiredFlags) {
        for (const flag of targetLoc.requiredFlags) {
          if (!state.globalFlags[flag]) {
            errors.push({
              field: "stateChanges.locationChanged",
              message: `Location ${changes.locationChanged} requires flag: ${flag}`,
              severity: "correctable",
            });
            sanitized.narrative += "\n\n你试图进入，但某种阻碍让你无法通过——也许还缺少什么。";
            changes.locationChanged = undefined;
            break;
          }
        }
      }
    }
  }

  // 2. Clue existence and prerequisites
  if (changes.discoveredClues) {
    changes.discoveredClues = changes.discoveredClues.filter((clueId) => {
      if (!index.clueIds.has(clueId)) {
        errors.push({
          field: "stateChanges.discoveredClues",
          message: `Unknown clue: ${clueId}`,
          severity: "correctable",
        });
        return false;
      }
      if (state.discoveredClues.includes(clueId)) {
        warnings.push(`Clue ${clueId} already discovered, removed`);
        return false;
      }
      // Check prerequisites
      const prereqs = index.cluePrereqs.get(clueId);
      if (prereqs?.requiredClues) {
        for (const req of prereqs.requiredClues) {
          if (!state.discoveredClues.includes(req)) {
            errors.push({
              field: "stateChanges.discoveredClues",
              message: `Clue ${clueId} requires undiscovered clue: ${req}`,
              severity: "correctable",
            });
            return false;
          }
        }
      }
      if (prereqs?.requiredFlags) {
        for (const flag of prereqs.requiredFlags) {
          if (!state.globalFlags[flag]) {
            errors.push({
              field: "stateChanges.discoveredClues",
              message: `Clue ${clueId} requires unset flag: ${flag}`,
              severity: "correctable",
            });
            return false;
          }
        }
      }
      return true;
    });
  }

  // 3. Item existence
  if (changes.discoveredItems) {
    changes.discoveredItems = changes.discoveredItems.filter((itemId) => {
      if (!index.itemIds.has(itemId)) {
        errors.push({
          field: "stateChanges.discoveredItems",
          message: `Unknown item: ${itemId}`,
          severity: "correctable",
        });
        return false;
      }
      if (state.inventory.includes(itemId)) {
        warnings.push(`Item ${itemId} already in inventory, removed`);
        return false;
      }
      return true;
    });
  }

  // 4. NPC presence (for dialogue)
  if (sanitized.npcDialogue) {
    const npcId = sanitized.npcDialogue.npcId;
    if (!index.npcIds.has(npcId)) {
      errors.push({
        field: "npcDialogue.npcId",
        message: `Unknown NPC: ${npcId}`,
        severity: "correctable",
      });
      sanitized.npcDialogue = undefined;
    } else {
      // Check NPC is at player's current location (or target location)
      const targetLoc = changes.locationChanged || state.currentLocation;
      const npcAtLocation = findNPCCurrentLocation(npcId, state, scenario);
      if (npcAtLocation !== targetLoc) {
        warnings.push(`NPC ${npcId} is at ${npcAtLocation}, not at ${targetLoc}. Allowing dialogue but flagging.`);
      }
    }
  }

  // 5. Validate newFacts (must have id, category, description)
  if (changes.newFacts) {
    changes.newFacts = changes.newFacts.filter((fact) => {
      if (!fact.id || typeof fact.id !== "string") {
        errors.push({
          field: "stateChanges.newFacts",
          message: `Fact missing id`,
          severity: "correctable",
        });
        return false;
      }
      if (!fact.category || typeof fact.category !== "string") {
        errors.push({
          field: "stateChanges.newFacts",
          message: `Fact ${fact.id} missing category`,
          severity: "correctable",
        });
        return false;
      }
      if (!fact.description || typeof fact.description !== "string") {
        errors.push({
          field: "stateChanges.newFacts",
          message: `Fact ${fact.id} missing description`,
          severity: "correctable",
        });
        return false;
      }
      return true;
    });
  }

  // 6. Validate npcActions (npcId must exist)
  if (changes.npcActions) {
    changes.npcActions = changes.npcActions.filter((action) => {
      if (!index.npcIds.has(action.npcId)) {
        errors.push({
          field: "stateChanges.npcActions",
          message: `Unknown NPC in npcActions: ${action.npcId}`,
          severity: "correctable",
        });
        return false;
      }
      // Validate newLocation if specified
      if (action.newLocation && !index.locationIds.has(action.newLocation)) {
        warnings.push(`NPC action references unknown location ${action.newLocation}, clearing`);
        action.newLocation = undefined;
      }
      return true;
    });
  }

  // 7. Skill check validity
  if (sanitized.skillChecks) {
    sanitized.skillChecks = sanitized.skillChecks.filter((check) => {
      if (!VALID_SKILLS.has(check.skill)) {
        errors.push({
          field: "skillChecks",
          message: `Unknown skill: ${check.skill}`,
          severity: "correctable",
        });
        return false;
      }
      if (check.difficulty < MIN_DIFFICULTY || check.difficulty > MAX_DIFFICULTY) {
        warnings.push(`Skill check difficulty ${check.difficulty} clamped to [${MIN_DIFFICULTY}, ${MAX_DIFFICULTY}]`);
        check.difficulty = Math.max(MIN_DIFFICULTY, Math.min(MAX_DIFFICULTY, check.difficulty));
      }
      return true;
    });
  }

  // 8. NPC emotion changes — must reference valid NPCs
  if (changes.npcEmotionChanges) {
    for (const npcId of Object.keys(changes.npcEmotionChanges)) {
      if (!index.npcIds.has(npcId)) {
        warnings.push(`Unknown NPC in emotion changes: ${npcId}, removed`);
        delete changes.npcEmotionChanges[npcId];
      }
    }
  }

  // Determine overall validity (fatal errors = invalid)
  const hasFatal = errors.some((e) => e.severity === "fatal");

  return {
    valid: !hasFatal,
    sanitizedResponse: sanitized,
    errors,
    warnings,
  };
}

/** Helper: find NPC's current location accounting for event-driven moves */
function findNPCCurrentLocation(
  npcId: string,
  state: GameState,
  scenario: LoadedScenario
): string {
  const npc = scenario.npcs.find((n) => n.id === npcId);
  if (!npc) return "";
  let currentLocation = npc.location;
  for (const eventId of state.firedEvents) {
    const event = scenario.events.find((e) => e.id === eventId);
    if (!event) continue;
    for (const effect of event.effects) {
      if (effect.type === "npc_move" && effect.target === npcId) {
        currentLocation = effect.value as string;
      }
    }
  }
  return currentLocation;
}
