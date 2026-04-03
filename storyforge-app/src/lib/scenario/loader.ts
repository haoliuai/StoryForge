import type { LoadedScenario, Scenario, Location, Character, NPC, Clue, Item, GameEvent, Ending, Thought } from "@/lib/types/scenario";
import type { EnhancedNPCProfile } from "@/lib/types/gm";

import scenarioData from "@/data/scenarios/stormy-night/scenario.json";
import locationsData from "@/data/scenarios/stormy-night/locations.json";
import charactersData from "@/data/scenarios/stormy-night/characters.json";
import npcsData from "@/data/scenarios/stormy-night/npcs.json";
import cluesData from "@/data/scenarios/stormy-night/clues.json";
import itemsData from "@/data/scenarios/stormy-night/items.json";
import eventsData from "@/data/scenarios/stormy-night/events.json";
import endingsData from "@/data/scenarios/stormy-night/endings.json";
import thoughtsData from "@/data/scenarios/stormy-night/thoughts.json";
import npcProfilesData from "@/data/scenarios/stormy-night/npc-profiles.json";

let cachedScenario: LoadedScenario | null = null;

export function loadScenario(): LoadedScenario {
  if (cachedScenario) return cachedScenario;

  const scenario = scenarioData as Scenario;
  const locations = locationsData as Location[];
  const characters = charactersData as Character[];
  const npcs = npcsData as NPC[];
  const clues = cluesData as Clue[];
  const items = itemsData as Item[];
  const events = eventsData as GameEvent[];
  const endings = endingsData as Ending[];
  const thoughts = thoughtsData as Thought[];
  const npcProfiles = npcProfilesData as unknown as EnhancedNPCProfile[];

  // Validate cross-references
  const locationIds = new Set(locations.map((l) => l.id));
  const clueIds = new Set(clues.map((c) => c.id));
  const itemIds = new Set(items.map((i) => i.id));

  // Validate location connections
  for (const loc of locations) {
    for (const conn of loc.connectedTo) {
      if (!locationIds.has(conn)) {
        console.warn(`Location ${loc.id} references unknown connection: ${conn}`);
      }
    }
  }

  // Validate clue locations
  for (const clue of clues) {
    if (!locationIds.has(clue.location)) {
      console.warn(`Clue ${clue.id} references unknown location: ${clue.location}`);
    }
    if (clue.requiredClues) {
      for (const req of clue.requiredClues) {
        if (!clueIds.has(req)) {
          console.warn(`Clue ${clue.id} requires unknown clue: ${req}`);
        }
      }
    }
  }

  // Validate item locations
  for (const item of items) {
    if (item.location !== "start" && !locationIds.has(item.location)) {
      console.warn(`Item ${item.id} references unknown location: ${item.location}`);
    }
  }

  // Validate NPC locations and clue references
  for (const npc of npcs) {
    if (!locationIds.has(npc.location)) {
      console.warn(`NPC ${npc.id} references unknown location: ${npc.location}`);
    }
    for (const clueId of npc.knownClues) {
      if (!clueIds.has(clueId)) {
        console.warn(`NPC ${npc.id} references unknown clue: ${clueId}`);
      }
    }
  }

  // Validate character starting items
  for (const char of characters) {
    for (const itemId of char.startingItems) {
      if (!itemIds.has(itemId)) {
        console.warn(`Character ${char.id} references unknown item: ${itemId}`);
      }
    }
  }

  cachedScenario = { scenario, locations, characters, npcs, clues, items, events, endings, thoughts, npcProfiles };
  return cachedScenario;
}

// Helper lookup functions
export function findLocation(scenario: LoadedScenario, id: string): Location | undefined {
  return scenario.locations.find((l) => l.id === id);
}

export function findCharacter(scenario: LoadedScenario, id: string): Character | undefined {
  return scenario.characters.find((c) => c.id === id);
}

export function findNPC(scenario: LoadedScenario, id: string): NPC | undefined {
  return scenario.npcs.find((n) => n.id === id);
}

export function findClue(scenario: LoadedScenario, id: string): Clue | undefined {
  return scenario.clues.find((c) => c.id === id);
}

export function findItem(scenario: LoadedScenario, id: string): Item | undefined {
  return scenario.items.find((i) => i.id === id);
}

export function findNPCsAtLocation(scenario: LoadedScenario, locationId: string): NPC[] {
  return scenario.npcs.filter((n) => n.location === locationId);
}

export function findThought(scenario: LoadedScenario, id: string): Thought | undefined {
  return scenario.thoughts.find((t) => t.id === id);
}

export function findThoughtByClue(scenario: LoadedScenario, clueId: string): Thought | undefined {
  return scenario.thoughts.find((t) => t.unlockedByClue === clueId);
}
