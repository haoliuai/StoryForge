import type { ParsedAction, ActionType } from "@/lib/types/action";
import type { LoadedScenario } from "@/lib/types/scenario";
import type { GameState } from "@/lib/types/game-state";

interface KeywordRule {
  type: ActionType;
  keywords: string[];
}

const KEYWORD_RULES: KeywordRule[] = [
  {
    type: "move",
    keywords: ["去", "走", "前往", "移动", "回到", "进入", "上楼", "下楼", "go", "move", "walk", "head", "enter"],
  },
  {
    type: "search",
    keywords: ["搜索", "搜", "翻", "找", "查看", "检查", "打开", "翻找", "调查", "search", "investigate", "rummage", "open", "check"],
  },
  {
    type: "talk",
    keywords: ["说", "问", "聊", "告诉", "和", "跟", "对话", "询问", "talk", "ask", "speak", "tell", "chat"],
  },
  {
    type: "use_item",
    keywords: ["使用", "用", "拿出", "use", "apply", "try"],
  },
  {
    type: "think",
    keywords: ["思考", "内化", "沉思", "琢磨", "想想", "反思", "think", "internalize", "ponder", "contemplate"],
  },
  {
    type: "observe",
    keywords: ["看", "观察", "环顾", "注意", "望", "听", "look", "observe", "watch", "listen", "examine", "scan"],
  },
];

export function parseAction(
  rawInput: string,
  gameState: GameState,
  scenario: LoadedScenario
): ParsedAction {
  const input = rawInput.trim().toLowerCase();

  // Smart action type detection
  // 1. Check if this is a question (哪, 吗, 呢, ？, what, where) — likely talk/observe, not move
  const isQuestion = /[哪吗呢？\?]|where|what|who/.test(input);

  // 2. Check if input references an NPC (bidirectional fuzzy match)
  // Strip quotes, punctuation for cleaner matching
  const cleanInput = input.replace(/[""''「」『』\"\'\`]/g, "").trim();
  const mentionsNPC = scenario.npcs.some((npc) => {
    const names = [npc.name.toLowerCase(), npc.nameEn.toLowerCase()];
    const firstPart = cleanInput.split(/[，,：:！!。.？?]/)[0].trim();
    // "老板娘" matches "旅馆老板娘", and vice versa
    return names.some((n) => cleanInput.includes(n) || n.includes(firstPart));
  });

  // 3. Check if input has explicit talk framing
  const hasTalkFrame =
    // "和老板娘说", "跟厨师聊", "问老板娘", "告诉他"
    /^(和|跟|对|问|告诉)/.test(input) ||
    // "老板娘说/问/聊" pattern with NPC mention
    (/(说|问|聊|告诉|询问)/.test(input) && mentionsNPC) ||
    // "老板娘，..." — direct address with comma (very common Chinese pattern)
    (/^.{1,8}[，,]/.test(input) && mentionsNPC) ||
    // Input is just talking to someone present (mentions NPC + question/statement)
    (mentionsNPC && isQuestion);

  // 4. Determine action type
  let matchedType: ActionType = "interact";

  if (hasTalkFrame) {
    // Clearly a dialogue action
    matchedType = "talk";
  } else {
    // Fall back to keyword matching
    for (const rule of KEYWORD_RULES) {
      if (rule.keywords.some((kw) => input.includes(kw))) {
        matchedType = rule.type;
        break;
      }
    }
  }

  // Determine target
  let target = resolveTarget(input, matchedType, gameState, scenario);

  // Check for physical action words — override move classification
  const forceWords = ["踹", "砸", "撞", "撬", "踢", "拧", "kick", "break", "force", "smash"];
  const gentleInteractWords = ["推", "拉", "敲", "打开", "push", "pull", "knock", "open"];
  const hasForce = forceWords.some((w) => input.includes(w));
  const hasGentleInteract = gentleInteractWords.some((w) => input.includes(w));

  if ((matchedType === "move" || matchedType === "interact") && (hasForce || hasGentleInteract)) {
    matchedType = "interact";
    target = null;
  }
  // Fallback: if move failed to find a location, try talk (NPC?) then search then interact
  else if (matchedType === "move" && !target) {
    const talkTarget = resolveTarget(input, "talk", gameState, scenario);
    if (talkTarget) {
      matchedType = "talk";
      target = talkTarget;
    } else {
      const searchTarget = resolveTarget(input, "search", gameState, scenario);
      if (searchTarget) {
        matchedType = "search";
        target = searchTarget;
      } else {
        matchedType = "interact";
        target = null;
      }
    }
  }
  // Fallback: if talk failed to find an NPC target, check if there's one at current location
  else if (matchedType === "talk" && !target) {
    const npcsHere = scenario.npcs.filter((n) => n.location === gameState.currentLocation);
    if (npcsHere.length === 1) {
      target = npcsHere[0].id;
    }
  }

  return {
    type: matchedType,
    target: target || undefined,
    detail: rawInput.trim(),
    rawInput: rawInput,
  };
}

function resolveTarget(
  input: string,
  actionType: ActionType,
  gameState: GameState,
  scenario: LoadedScenario
): string | null {
  switch (actionType) {
    case "move":
      return matchLocation(input, scenario);
    case "talk":
      return matchNPC(input, gameState, scenario);
    case "search":
      return matchSearchArea(input, gameState, scenario) || matchLocation(input, scenario);
    case "use_item":
      return matchItem(input, gameState, scenario);
    case "think":
      return matchThought(input, gameState, scenario);
    default:
      return null;
  }
}

function matchLocation(input: string, scenario: LoadedScenario): string | null {
  // First pass: exact/substring match (input contains location name)
  for (const loc of scenario.locations) {
    const names = [loc.name, loc.nameEn.toLowerCase(), loc.id.toLowerCase()];
    const parts = loc.name.split("/");
    names.push(...parts.map((p) => p.trim()));

    if (names.some((name) => input.includes(name.toLowerCase()))) {
      return loc.id;
    }
  }
  // Second pass: reverse match (location name contains input keywords)
  // e.g. input "地下室" matches location "地下室入口"
  for (const loc of scenario.locations) {
    const names = [loc.name, loc.nameEn.toLowerCase()];
    const parts = loc.name.split("/");
    names.push(...parts.map((p) => p.trim()));

    if (names.some((name) => name.toLowerCase().includes(input.replace(/^(去|前往|走到|进入)/, "").trim()))) {
      return loc.id;
    }
  }
  return null;
}

function matchNPC(input: string, gameState: GameState, scenario: LoadedScenario): string | null {
  // Helper: check if input and name overlap (bidirectional substring match)
  const fuzzyMatch = (name: string) => {
    const n = name.toLowerCase();
    return input.includes(n) || n.includes(input.replace(/^(和|跟|对|问|告诉|说)/, "").replace(/(说|聊|问|讲).*$/, "").trim());
  };

  // First try NPCs at current location
  const currentLocNPCs = scenario.npcs.filter((n) => n.location === gameState.currentLocation);
  for (const npc of currentLocNPCs) {
    const names = [npc.name, npc.nameEn.toLowerCase(), npc.id.toLowerCase()];
    if (names.some(fuzzyMatch)) {
      return npc.id;
    }
  }
  // If no specific NPC matched but there's one at current location, default to them
  if (currentLocNPCs.length === 1) {
    return currentLocNPCs[0].id;
  }
  // Try all NPCs
  for (const npc of scenario.npcs) {
    const names = [npc.name, npc.nameEn.toLowerCase()];
    if (names.some(fuzzyMatch)) {
      return npc.id;
    }
  }
  return null;
}

function matchSearchArea(
  input: string,
  gameState: GameState,
  scenario: LoadedScenario
): string | null {
  const currentLoc = scenario.locations.find((l) => l.id === gameState.currentLocation);
  if (!currentLoc?.searchableAreas) return null;

  for (const area of currentLoc.searchableAreas) {
    const names = [area.name, area.id];
    if (names.some((name) => input.includes(name.toLowerCase()))) {
      return area.id;
    }
  }
  return null;
}

function matchItem(input: string, gameState: GameState, scenario: LoadedScenario): string | null {
  for (const itemId of gameState.inventory) {
    const item = scenario.items.find((i) => i.id === itemId);
    if (item) {
      const names = [item.name, item.id.toLowerCase()];
      if (names.some((name) => input.includes(name.toLowerCase()))) {
        return item.id;
      }
    }
  }
  return null;
}

function matchThought(input: string, gameState: GameState, scenario: LoadedScenario): string | null {
  const available = gameState.thoughtCabinet?.availableThoughts || [];
  for (const thoughtId of available) {
    const thought = scenario.thoughts.find((t) => t.id === thoughtId);
    if (thought) {
      const names = [thought.name, thought.id.toLowerCase()];
      if (names.some((name) => input.includes(name.toLowerCase()))) {
        return thought.id;
      }
    }
  }
  // Also match by partial name (e.g., "思考钥匙" matches "钥匙的意义")
  for (const thoughtId of available) {
    const thought = scenario.thoughts.find((t) => t.id === thoughtId);
    if (thought) {
      const stripped = input.replace(/^(思考|内化|沉思|琢磨|想想|反思)/, "").trim();
      if (stripped.length > 0 && thought.name.includes(stripped)) {
        return thought.id;
      }
    }
  }
  return null;
}
