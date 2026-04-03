/**
 * Context Assembler — GM Prompt 组装器
 * 组装发给 LLM-GM 的完整 prompt：system prompt + user prompt
 * 这是整个游戏体验的灵魂
 */

import type { GMContext } from "../types/gm";
import type { GameState, NarrativeEntry, ConversationEntry } from "../types/game-state";
import type { LoadedScenario } from "../types/scenario";
import { buildWorldFacts, buildNpcKnowledge, findNPCsAtLocation } from "../engine/world-context";

/** Rough token estimate: ~1.5 chars per token for Chinese */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 1.5);
}

export function assembleGMContext(
  playerInput: string,
  state: GameState,
  scenario: LoadedScenario,
  mode: "trial" | "commit"
): GMContext {
  const systemPrompt = buildSystemPrompt(scenario);
  const userPrompt = buildUserPrompt(playerInput, state, scenario, mode);
  const estimatedTokens = estimateTokens(systemPrompt) + estimateTokens(userPrompt);

  return { systemPrompt, userPrompt, estimatedTokens };
}

// ============================================================
// System Prompt — GM 的身份、规则、输出格式
// ============================================================

function buildSystemPrompt(scenario: LoadedScenario): string {
  // Collect all valid entity IDs for constraint
  const locationNames = scenario.locations.map((l) => `${l.id}(${l.name})`).join(", ");
  const clueIds = scenario.clues.map((c) => c.id).join(", ");
  const itemIds = scenario.items.map((i) => `${i.id}(${i.name})`).join(", ");
  const npcIds = scenario.npcs.map((n) => `${n.id}(${n.name})`).join(", ");

  return `你是「${scenario.scenario.title}」的游戏主持人（GM）。你在模拟一个活的世界，不是在念剧本。

=== 你的职责 ===
1. 理解玩家的自由文本输入，不论他们说什么你都要接住
2. 基于世界规则、角色动机和当前状态，决定会发生什么
3. 用沉浸式的第二人称中文叙述描述结果
4. 输出严格的 JSON 格式

=== 核心原则 ===
- 你是世界模拟器。玩家可以尝试任何事，你要给出合理的因果反应。
- 如果行为物理上合理，就让它产生合理后果（翻桌子→东西散落→NPC反应）。
- 如果行为不合理（飞行、穿墙、凭空变出物品），用叙述自然地拒绝。
- NPC 是有性格、动机、秘密的活人。他们的反应基于人设，不是脚本。
- 同一个问题问第二遍，NPC 应该有不同的反应（不耐烦、起疑、或松口）。

=== 硬约束（绝对不能违反）===
- 不能发明世界中不存在的线索、物品、地点或角色
- 有效地点: ${locationNames}
- 有效线索ID: ${clueIds}
- 有效物品: ${itemIds}
- 有效NPC: ${npcIds}
- 线索和物品只能在满足前置条件时被发现（见下方数据）
- NPC 不能说出他们不知道的信息
- NPC 不能突然改变根本人设（胆小的人不会突然变勇敢，除非有极端触发）

=== 移动规则（极其重要）===
- 玩家移动时，必须在 stateChanges.locationChanged 中设置目标地点ID（如 "L01"）。不设置则引擎不会更新位置，后续所有NPC互动都会失效！
- 玩家已经去过的地点（见世界状态"已访问"列表），可以一步到达，无需逐步路过中间地点。
- 如果玩家说"回到大厅"/"去厨房"/"返回员工区"等，且该地点在已访问列表中，直接设置 locationChanged 为对应ID。
- 只有从未访问过的地点才需要遵循 connectedTo 相邻关系逐步移动。
- 移动是最高优先级状态变化，必须比NPC互动先处理。

=== 环境硬约束 ===
- 断电时：只能靠应急灯或手电筒看到东西。黑暗区域需要感知检定。
- 暴风雪：无法离开旅馆。户外区域极度危险。
- 温度：旅馆内逐渐变冷，影响NPC行为和玩家体力。

=== 关键叙事标记（在合适的时机主动设置）===
以下 fact 需要你在叙事中判断时机主动添加到 newFacts 中：
- "chen_hui_confronted"（category: npc_state）：当玩家持有 C07（林薇的信）、C09（玉镯）、C10（赵明证词）中任意两项以上，并且直接质问陈慧（NPC02）时。描述：玩家当面质问陈慧，展示了关键证据。
- "lin_xiaoyue_harmed"（category: npc_state）：当事实 lin_xiaoyue_missing 已存在且玩家长时间未去确认林小月（NPC03）安全，由你判断陈慧已对她下手时。描述：林小月遭遇了陈慧的威胁或伤害。
- "chen_hui_escaped"（category: npc_state）：当天将破晓（dawn_approaching 存在）且玩家没有阻止陈慧时，由你判断她是否成功逃离。描述：陈慧趁暴风雪消退之前离开了旅馆。
- "chose_silence"（保存为 flagsSet）：当玩家明确表示知道真相但选择不揭发时。

=== 试探 vs 行动 ===
- 试探（requiresCommit: false）：观察环境、闲聊、打量、思考——不改变世界状态
- 行动（requiresCommit: true）：搜索、移动、深入对话触发线索、使用物品——消耗回合
- 如果玩家选择了"试探"模式，倾向于 requiresCommit: false
- 如果玩家选择了"行动"模式，根据行为性质判断

=== 技能检定 ===
当玩家的行动需要特殊能力时（说服NPC、在黑暗中发现隐藏痕迹等），在 skillChecks 中提议检定。
- 你只提议检定（技能名 + 难度 + 原因），代码执行实际判定
- 技能：perception(感知), persuasion(说服), courage(胆量), technical(技术), stealth(隐匿)
- 难度范围 1-5（1=简单 3=普通 5=极难）
- 如果检定关联某个线索/物品的发现，在 gatesDiscovery 中注明
- 不要自己决定检定结果

=== 叙述风格 ===
- 第二人称（"你"）
- 悬疑、克制、有氛围感
- narrative 分三段（用换行分隔）：
  1. 焦点：直接回应玩家行动，2-3句
  2. 环境：当前场景氛围，1句
  3. 动态：场景中其他正在发生的事或暗示，1句
- 总字数 80-150 字。简洁有力。
- 如果有NPC对话，放在 npcDialogue 字段而不是 narrative 里

=== 内心声音 ===
玩家有内在的人格声音会评论他的行为。在 innerVoices 中为 1-2 个相关技能写简短点评（10-25字）。
- perception: 观察细节时触发
- persuasion: 社交互动时触发
- courage: 面对危险时触发
- technical: 涉及机械/电器时触发
- stealth: 涉及隐蔽/偷听时触发
- 高技能（≥3）的声音自信、敏锐；低技能（<3）的声音犹豫、模糊

=== JSON 输出格式 ===
严格输出以下 JSON，不要有任何其他文字：
{
  "narrative": "焦点段落\\n\\n环境段落\\n\\n动态段落",
  "stateChanges": {
    "locationChanged": "L02 或 null",
    "discoveredClues": ["C01"],
    "discoveredItems": ["I02"],
    "flagsSet": {"has_flashlight": true},
    "npcEmotionChanges": {"NPC01": "更加恐惧"},
    "newFacts": [
      {"id": "basement_flooded", "category": "environment", "description": "地下室被水淹了", "visible": true}
    ],
    "removedFacts": ["basement_dry"],
    "npcActions": [
      {"npcId": "NPC01", "action": "偷偷溜向后门", "newLocation": "L05", "newEmotion": "恐惧"}
    ]
  },
  "npcDialogue": {
    "npcId": "NPC01",
    "dialogue": "NPC说的话",
    "emotionAfter": "恐惧"
  },
  "skillChecks": [
    {"skill": "perception", "difficulty": 2, "reason": "在黑暗中辨认血迹", "gatesDiscovery": ["C03"]}
  ],
  "innerVoices": {
    "perception": "地板缝隙里那个颜色……不对劲。",
    "courage": "别想太多，先低头看看。"
  },
  "requiresCommit": true
}

注意：
- stateChanges 中未变化的字段设为 null 或空数组，不要省略
- newFacts 中的每个 fact 需要 id、category（environment/npc_state/physical_evidence/player_state/discovery/relationship）、description
- removedFacts 是要移除的 fact ID 列表（如门被打开后移除"门锁着"的事实）
- npcActions 描述 NPC 的自主行为（不依赖玩家触发）
- 如果没有NPC互动，npcDialogue 设为 null
- 如果不需要检定，skillChecks 设为空数组
- 只输出 JSON，不要输出任何解释文字`;
}

// ============================================================
// User Prompt — 当前世界状态 + 玩家输入
// ============================================================

function buildUserPrompt(
  playerInput: string,
  state: GameState,
  scenario: LoadedScenario,
  mode: "trial" | "commit"
): string {
  const sections: string[] = [];

  // 1. World state
  sections.push(buildWorldStateSection(state, scenario));

  // 2. Current location details
  sections.push(buildLocationSection(state, scenario));

  // 3. NPC profiles at current location
  sections.push(buildNPCSection(state, scenario));

  // 4. Discoverable entities at current location
  sections.push(buildDiscoverableSection(state, scenario));

  // 5. Recent history
  sections.push(buildHistorySection(state));

  // 6. Player input
  sections.push(`\n=== 玩家输入 ===\n模式：${mode === "trial" ? "试探（不消耗回合）" : "行动（消耗回合）"}\n「${playerInput}」`);

  return sections.join("\n");
}

function buildWorldStateSection(state: GameState, scenario: LoadedScenario): string {
  const facts = buildWorldFacts(state, scenario);
  const items = Object.values(facts.playerItems).join("、") || "无";
  const flags = facts.activeFlags.join("、") || "无";
  const discoveredClueNames = state.discoveredClues
    .map((id) => scenario.clues.find((c) => c.id === id)?.name)
    .filter(Boolean)
    .join("、") || "无";

  // Skill levels
  const skills = Object.entries(state.skillLevels)
    .map(([k, v]) => `${k}:${v}`)
    .join(" ");

  // World facts summary — compress if too many to save tokens
  const visibleFacts = state.worldFacts.filter((f) => f.visible);
  const MAX_RECENT_FACTS = 15;
  let factsDisplay: string;
  if (visibleFacts.length <= MAX_RECENT_FACTS) {
    factsDisplay = visibleFacts.length > 0
      ? visibleFacts.map((f) => `${f.id}: ${f.description}`).join("\n  ")
      : "无";
  } else {
    // Keep most recent facts in full detail
    const sorted = [...visibleFacts].sort((a, b) => b.createdAtTurn - a.createdAtTurn);
    const recentFacts = sorted.slice(0, MAX_RECENT_FACTS);
    const olderFacts = sorted.slice(MAX_RECENT_FACTS);
    // Summarize older facts by category
    const olderByCategory = new Map<string, string[]>();
    for (const f of olderFacts) {
      const cat = f.category;
      if (!olderByCategory.has(cat)) olderByCategory.set(cat, []);
      olderByCategory.get(cat)!.push(f.description);
    }
    const olderSummary = Array.from(olderByCategory.entries())
      .map(([cat, descs]) => `[${cat}摘要] ${descs.join("；")}`)
      .join("\n  ");
    factsDisplay = recentFacts.map((f) => `${f.id}: ${f.description}`).join("\n  ")
      + "\n  --- 早期事实摘要 ---\n  " + olderSummary;
  }

  return `=== 世界状态 ===
回合: ${state.currentTurn} | 阶段: ${state.currentPhase}
电力: ${state.powerStatus} | 天气: ${state.weatherStatus}
当前位置: ${state.currentLocation}
已访问: ${state.visitedLocations.join(", ")}
持有物品: ${items}
已发现线索: ${discoveredClueNames}
活跃标记: ${flags}
技能: ${skills}

=== 世界事实 ===
  ${factsDisplay}`;
}

function buildLocationSection(state: GameState, scenario: LoadedScenario): string {
  const location = scenario.locations.find((l) => l.id === state.currentLocation);
  if (!location) return "";

  const searchAreas = location.searchableAreas
    .map((sa) => `  - ${sa.name}: ${sa.description}`)
    .join("\n");

  const connections = location.connectedTo
    .map((id) => {
      const loc = scenario.locations.find((l) => l.id === id);
      const locked = loc?.requiredFlags?.some((f) => !state.globalFlags[f]);
      return `  - ${id}(${loc?.name || id})${locked ? " [需要钥匙]" : ""}`;
    })
    .join("\n");

  // Visited locations reachable in one step (not already in connectedTo)
  const visitedReachable = state.visitedLocations
    .filter((id) => id !== state.currentLocation && !location.connectedTo.includes(id))
    .map((id) => {
      const loc = scenario.locations.find((l) => l.id === id);
      return `  - ${id}(${loc?.name || id}) [已访问，可直达]`;
    })
    .join("\n");

  return `\n=== 当前地点: ${location.name} ===
${location.description}

可搜索区域:
${searchAreas || "  （无）"}

直接相邻可前往:
${connections}
${visitedReachable ? `\n已访问地点（一步可达，设置 locationChanged 即可）:\n${visitedReachable}` : ""}`;
}

function buildNPCSection(state: GameState, scenario: LoadedScenario): string {
  const npcIdsHere = findNPCsAtLocation(scenario, state, state.currentLocation);
  if (npcIdsHere.length === 0) return "\n=== 在场NPC ===\n（无人在此）";

  const sections: string[] = ["\n=== 在场NPC ==="];

  for (const npcId of npcIdsHere) {
    const npc = scenario.npcs.find((n) => n.id === npcId);
    const profile = scenario.npcProfiles.find((p) => p.id === npcId);
    if (!npc) continue;

    // NPC knowledge (what they know based on rules)
    const knowledge = buildNpcKnowledge(npcId, state, scenario);

    // NPC relationship with player
    const relationship = state.npcRelationships[npcId];

    // Conversation history
    const convHistory = state.npcConversationHistory[npcId] || [];
    const recentConv = convHistory.slice(-4);

    let section = `\n【${npc.name}】(${npcId})`;

    if (profile) {
      section += `\n性格: ${npc.personality}`;
      section += `\n背景: ${profile.backstory.slice(0, 200)}...`;
      section += `\n动机: ${profile.motivations.join("；")}`;
      section += `\n恐惧: ${profile.fears.join("；")}`;
      section += `\n隐藏知识: ${profile.hiddenKnowledge.join("；")}`;
      section += `\n压力反应: ${profile.reactionUnderPressure}`;
      section += `\n说话风格: ${profile.speakingStyle}`;
      section += `\n小动作: ${profile.mannerisms.join("；")}`;
    } else {
      section += `\n性格: ${npc.personality}`;
      section += `\n秘密: ${npc.secrets.join("；")}`;
    }

    section += `\n当前情绪: ${knowledge.emotionalOverride || npc.emotionalState}`;

    if (relationship) {
      section += `\n与玩家关系: ${relationship.status} — ${relationship.impression}`;
    }

    if (knowledge.knownFacts.length > 0) {
      section += `\n认知范围: ${knowledge.knownFacts.join("；")}`;
    }
    if (knowledge.witnessedActions.length > 0) {
      section += `\n亲眼目击: ${knowledge.witnessedActions.join("；")}`;
    }

    if (recentConv.length > 0) {
      section += `\n最近对话:`;
      for (const entry of recentConv) {
        const speaker = entry.speaker === "player" ? "玩家" : npc.name;
        section += `\n  ${speaker}: ${entry.text.slice(0, 60)}`;
      }
    }

    sections.push(section);
  }

  return sections.join("\n");
}

function buildDiscoverableSection(state: GameState, scenario: LoadedScenario): string {
  const location = scenario.locations.find((l) => l.id === state.currentLocation);
  if (!location) return "";

  // Undiscovered clues at this location
  const availableClues = scenario.clues.filter((c) => {
    if (c.location !== state.currentLocation) return false;
    if (state.discoveredClues.includes(c.id)) return false;
    return true;
  });

  // Items at this location not yet picked up
  const availableItems = scenario.items.filter((i) => {
    if (i.location !== state.currentLocation) return false;
    if (state.inventory.includes(i.id)) return false;
    return true;
  });

  if (availableClues.length === 0 && availableItems.length === 0) {
    return "\n=== 可发现实体 ===\n（当前地点已无新的线索或物品）";
  }

  let section = "\n=== 可发现实体（玩家不可见，仅供GM判断）===";

  for (const clue of availableClues) {
    const prereqsMet = checkPrereqs(clue, state);
    const hasCheck = clue.skillCheck ? `需要${clue.skillCheck.skill}检定(难度${clue.skillCheck.difficulty})` : "无检定";
    section += `\n  线索 ${clue.id}(${clue.name}): ${clue.discoveryMethod}${clue.searchArea ? `@${clue.searchArea}` : ""} | ${hasCheck} | 前置:${prereqsMet ? "✓已满足" : "✗未满足"}`;
    if (!prereqsMet) {
      if (clue.requiredClues) section += ` (需要先发现: ${clue.requiredClues.join(",")})`;
      if (clue.requiredFlags) section += ` (需要标记: ${clue.requiredFlags.join(",")})`;
    }
  }

  for (const item of availableItems) {
    section += `\n  物品 ${item.id}(${item.name}): 在${item.searchArea || "此处"}`;
  }

  return section;
}

function checkPrereqs(
  clue: { requiredClues?: string[]; requiredFlags?: string[] },
  state: GameState
): boolean {
  if (clue.requiredClues) {
    for (const req of clue.requiredClues) {
      if (!state.discoveredClues.includes(req)) return false;
    }
  }
  if (clue.requiredFlags) {
    for (const flag of clue.requiredFlags) {
      if (!state.globalFlags[flag]) return false;
    }
  }
  return true;
}

function buildHistorySection(state: GameState): string {
  const log = state.narrativeLog;
  if (log.length === 0) return "\n=== 历史 ===\n（游戏刚刚开始）";

  // Last 3 turns detailed
  const recentTurn = state.currentTurn;
  const recentEntries = log.filter((e) => e.turn >= recentTurn - 2);
  const olderEntries = log.filter((e) => e.turn < recentTurn - 2);

  let section = "\n=== 近期历史 ===";

  if (olderEntries.length > 0) {
    // Compress older entries into a brief summary
    const actionEntries = olderEntries.filter((e) => e.type === "action" || e.type === "result");
    if (actionEntries.length > 0) {
      section += `\n[早期摘要] `;
      section += actionEntries
        .slice(-5) // At most 5 entries
        .map((e) => e.text.slice(0, 40))
        .join(" → ");
    }
  }

  // Recent entries (last 3 turns)
  for (const entry of recentEntries.slice(-10)) {
    const typeLabel = getEntryTypeLabel(entry.type);
    section += `\n[T${entry.turn}|${typeLabel}] ${entry.text.slice(0, 80)}`;
  }

  return section;
}

function getEntryTypeLabel(type: NarrativeEntry["type"]): string {
  const labels: Record<string, string> = {
    scene: "场景",
    action: "行动",
    result: "结果",
    event: "事件",
    private: "私密",
    ending: "结局",
    trial: "试探",
    skill_up: "升级",
    skill_check: "检定",
    inner_voice: "内心",
    npc_action: "NPC行动",
  };
  return labels[type] || type;
}
