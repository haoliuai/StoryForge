import type { LLMProvider } from "@/lib/types/llm";
import type { GameState, ConversationEntry } from "@/lib/types/game-state";
import type { Resolution } from "@/lib/types/action";
import type { LoadedScenario, NPC, Clue } from "@/lib/types/scenario";
import type { WorldFacts, NpcKnowledge } from "@/lib/types/world-context";
import { findLocation, findClue } from "@/lib/scenario/loader";

const LLM_TIMEOUT_MS = 90000; // 90 seconds max per LLM call (local models can be slow)

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`LLM call timed out after ${timeoutMs}ms, using fallback`);
      resolve(fallback);
    }, timeoutMs);
  });
  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timer!);
    return result;
  } catch {
    clearTimeout(timer!);
    return fallback;
  }
}

const SYSTEM_PROMPT = `你是一个悬疑生存文字游戏的叙述者。场景设定在暴风雪夜的山间旅馆「松雾旅舍」。

规则：
- 使用第二人称（"你"）叙述
- 中文输出，风格紧张、克制、有氛围感
- 绝对不能编造规则引擎未给出的新事实、新线索、新角色或新地点
- 你只负责用文学化的方式重新描述规则引擎给出的事实
- 保持悬疑感和紧迫感

回复必须按以下三层结构组织，每层之间空一行：
1.【焦点】直接回应玩家的具体操作。玩家观察了什么就描述那个东西，搜索了哪里就描述搜索过程和发现。这部分必须紧扣玩家的行动对象，不能跑题。2-3句话。
2.【环境】简短的环境氛围补充（风声、光影、温度、气味等），1-2句即可。
3.【动态】场景中其他正在发生的事（NPC的动作、远处的声响等），给玩家下一步行动的暗示。1句话。

不要输出"【焦点】""【环境】""【动态】"这些标签，直接用空行分隔三个段落。总字数控制在120字以内。`;

export async function narrateResolution(
  provider: LLMProvider | null,
  resolution: Resolution,
  state: GameState,
  scenario: LoadedScenario,
  playerInput?: string,
): Promise<string> {
  // No LLM — return raw description
  if (!provider) return resolution.description;

  const location = findLocation(scenario, state.currentLocation);
  const clueNames = resolution.discoveredClues
    .map((id) => findClue(scenario, id)?.name || id)
    .join("、");

  // Find NPCs at current location for the "dynamic" layer
  const npcsHere = scenario.npcs
    .filter((n) => n.location === state.currentLocation)
    .map((n) => n.name);

  const prompt = buildResolutionPrompt(resolution, state, location?.name || "未知地点", clueNames, playerInput || resolution.narrationPrompt, npcsHere);

  try {
    const narration = await withTimeout(
      provider.generate(prompt, SYSTEM_PROMPT),
      LLM_TIMEOUT_MS,
      resolution.description
    );
    return narration || resolution.description;
  } catch (err) {
    console.error("LLM narration failed, using fallback:", err);
    return resolution.description;
  }
}

export async function narrateOpening(
  provider: LLMProvider | null,
  scenario: LoadedScenario,
  state: GameState
): Promise<string> {
  const defaultOpening = [
    `夜里 9 点 17 分，整栋松雾旅舍的灯突然熄灭。`,
    `短暂的死寂之后，应急灯一盏接一盏亮起，把大厅染成暗红色。窗外的风雪砸在玻璃上，发出持续不断的拍击声。前台后面没人，餐厅方向传来瓷器被碰倒的轻响，二楼走廊深处像是有什么东西撞了一下墙。`,
    `你被困在这座山间旅馆里，电话没有回音，手机信号时有时无，而旅馆老板不见了。`,
  ].join("\n\n");

  if (!provider) return defaultOpening;

  const prompt = `请用你的风格重新叙述这个开局场景。以下是需要传达的事实：
- 时间：夜里9点17分
- 松雾旅舍突然停电
- 应急灯亮起，大厅染成暗红色
- 暴风雪持续
- 前台没人，餐厅有瓷器碰倒声，二楼有撞墙声
- 玩家被困在旅馆，电话不通，手机信号不稳
- 旅馆老板不见了
- 玩家需要弄清楚发生了什么、老板去了哪里、能否安全撑到天亮

注意：不要添加任何上述未提到的事实。`;

  try {
    const narration = await withTimeout(
      provider.generate(prompt, SYSTEM_PROMPT),
      LLM_TIMEOUT_MS,
      defaultOpening
    );
    return narration || defaultOpening;
  } catch (err) {
    console.error("LLM opening narration failed, using fallback:", err);
    return defaultOpening;
  }
}

export async function narrateEnding(
  provider: LLMProvider | null,
  endingTitle: string,
  endingDescription: string,
  state: GameState
): Promise<string> {
  const defaultText = `【${endingTitle}】\n\n${endingDescription}`;

  if (!provider) return defaultText;

  const prompt = `游戏结束。请用你的风格重新叙述这个结局：

结局类型：${endingTitle}
结局内容：${endingDescription}
玩家最终状态：回合 ${state.currentTurn}，发现了 ${state.discoveredClues.length} 条线索，世界事实 ${state.worldFacts.length} 条。

注意：不要修改结局的核心内容，只是用更有文学感的方式表达。以「【${endingTitle}】」开头。`;

  try {
    const narration = await withTimeout(
      provider.generate(prompt, SYSTEM_PROMPT),
      LLM_TIMEOUT_MS,
      defaultText
    );
    return narration || defaultText;
  } catch (err) {
    console.error("LLM ending narration failed, using fallback:", err);
    return defaultText;
  }
}

export async function narrateEvent(
  provider: LLMProvider | null,
  eventNarration: string,
  state: GameState
): Promise<string> {
  if (!provider) return eventNarration;

  const prompt = `请用你的风格重新叙述这个游戏事件：

事件内容：${eventNarration}
当前轮次：第${state.currentTurn}轮
当前阶段：${state.currentPhase}

注意：不要添加任何未提及的事实，只是让描述更有氛围感。控制在80字以内。`;

  try {
    const narration = await withTimeout(
      provider.generate(prompt, SYSTEM_PROMPT),
      LLM_TIMEOUT_MS,
      eventNarration
    );
    return narration || eventNarration;
  } catch (err) {
    console.error("LLM event narration failed, using fallback:", err);
    return eventNarration;
  }
}

export interface NPCDialogueContext {
  npc: NPC;
  playerInput: string;
  conversationHistory: ConversationEntry[];
  gameState: GameState;
  revealClue?: Clue;
  scenario: LoadedScenario;
  hintResponse?: string; // The matched dialogue hint's response text (used as no-LLM fallback)
  worldFacts?: WorldFacts;
  npcKnowledge?: NpcKnowledge;
}

export async function narrateNPCDialogue(
  provider: LLMProvider | null,
  context: NPCDialogueContext
): Promise<string> {
  const { npc, playerInput, conversationHistory, gameState, revealClue, hintResponse, worldFacts, npcKnowledge } = context;

  // Fallback: use hint response if available, otherwise generic response
  const fallbackResponse = hintResponse
    ? hintResponse
    : revealClue
      ? `${npc.name}犹豫了一下，然后说出了关于「${revealClue.name}」的信息：${revealClue.description}`
      : getDefaultNPCResponse(npc, conversationHistory.length);

  if (!provider) return fallbackResponse;

  const historyText = conversationHistory.length > 0
    ? conversationHistory.slice(-6).map((e) =>
        e.speaker === "player" ? `玩家：${e.text}` : `${npc.name}：${e.text}`
      ).join("\n")
    : "（这是第一次对话）";

  const discoveredClueNames = gameState.discoveredClues
    .map((id) => findClue(context.scenario, id)?.name || id)
    .join("、");

  // Build world context sections for the prompt
  const worldFactsSection: string[] = [];
  if (worldFacts) {
    worldFactsSection.push(``, `【世界事实——绝对不能违背】`);
    const itemNames = Object.values(worldFacts.playerItems);
    if (itemNames.length > 0) {
      worldFactsSection.push(`- 玩家持有物品：${itemNames.join("、")}`);
    }
    for (const flag of worldFacts.activeFlags) {
      worldFactsSection.push(`- ${flag}`);
    }
    worldFactsSection.push(`- 当前状态：第${worldFacts.worldStatus.turn}轮，${worldFacts.worldStatus.weatherStatus === "storm" ? "暴风雪" : "晴天"}，${worldFacts.worldStatus.powerStatus === "off" ? "停电中" : "有电"}`);
  }

  const npcKnowledgeSection: string[] = [];
  if (npcKnowledge) {
    if (npcKnowledge.knownFacts.length > 0) {
      npcKnowledgeSection.push(``, `【你知道的事情】`);
      for (const fact of npcKnowledge.knownFacts) {
        npcKnowledgeSection.push(`- ${fact}`);
      }
    }
    if (npcKnowledge.witnessedActions.length > 0) {
      npcKnowledgeSection.push(``, `【你亲眼看到的】`);
      for (const action of npcKnowledge.witnessedActions) {
        npcKnowledgeSection.push(`- ${action}`);
      }
    }
  }

  const emotionalState = npcKnowledge?.emotionalOverride || npc.emotionalState;

  const prompt = [
    `你扮演「${npc.name}」。`,
    ``,
    `【人设】${npc.personality}`,
    ``,
    `【你知道但不愿说的秘密】`,
    ...npc.secrets.map((s) => `- ${s}`),
    ``,
    `【当前情绪】${emotionalState}`,
    ...worldFactsSection,
    ...npcKnowledgeSection,
    ``,
    `【之前的对话记录】`,
    historyText,
    ``,
    `【当前游戏局势】`,
    `- 第${gameState.currentTurn}轮，阶段：${gameState.currentPhase}`,
    `- 玩家已发现的线索：${discoveredClueNames || "暂无"}`,
    `- 你对玩家的信任度：${conversationHistory.length <= 1 ? "陌生" : conversationHistory.length <= 3 ? "有些警惕" : "开始有所了解"}`,
    ``,
    `【玩家现在对你说】${playerInput}`,
    ``,
    revealClue
      ? `【重要指示】在这次对话中，你需要透露以下信息：「${revealClue.description}」。但你要用自己的方式说出来——可以犹豫、暗示、被迫承认、或者不经意间说漏嘴。不要直接复制这段描述。`
      : `【重要指示】你不会透露任何新的关键信息。根据你的性格和当前情绪给出合理的回应。如果玩家在追问你已经回答过的问题，你可以表现出不耐烦、回避或紧张。`,
    ``,
    `规则：`,
    `- 用第一人称回复，保持角色一致性`,
    `- 不要编造游戏中不存在的事实、地点或人物`,
    `- 如果你亲眼看到了某件事（在【你亲眼看到的】中列出），你必须在对话中体现你知道这件事`,
    `- 如果【你亲眼看到的】中没有提到某件事，你不应该知道它发生了`,
    `- 回复控制在 80 字以内`,
    `- 可以包含动作描写（用括号），如：（攥紧了抹布）`,
  ].join("\n");

  const npcSystemPrompt = `你是一个文字悬疑游戏中的 NPC 角色扮演引擎。你需要根据给定的角色人设、对话历史和游戏状态，以角色的口吻回复玩家的话。保持角色的性格一致性，每次回复都要有微妙的变化，不要重复之前说过的话。`;

  try {
    const dialogue = await withTimeout(
      provider.generate(prompt, npcSystemPrompt),
      LLM_TIMEOUT_MS,
      fallbackResponse
    );
    return dialogue || fallbackResponse;
  } catch (err) {
    console.error("NPC dialogue generation failed, using fallback:", err);
    return fallbackResponse;
  }
}

function getDefaultNPCResponse(npc: NPC, conversationCount: number): string {
  if (conversationCount === 0) {
    switch (npc.disposition) {
      case "friendly": return `${npc.name}看着你，表情友善："有什么事吗？"`;
      case "fearful": return `${npc.name}缩了缩肩膀，不太敢看你。`;
      case "hostile": return `${npc.name}冷冷地瞥了你一眼。`;
      default: return `${npc.name}看着你，等待你开口。`;
    }
  }
  if (conversationCount >= 3) {
    switch (npc.disposition) {
      case "fearful": return `${npc.name}明显不想再说了，身体不自觉地后退了一步。"别再问了……"`;
      case "hostile": return `${npc.name}转过身去，显然不打算再理你。`;
      default: return `${npc.name}叹了口气："我能说的都说了。"`;
    }
  }
  return `${npc.name}看着你，表情有些复杂。`;
}

function buildResolutionPrompt(
  resolution: Resolution,
  state: GameState,
  locationName: string,
  clueNames: string,
  playerInput: string,
  npcsHere: string[],
): string {
  const lines = [
    `【场景信息】`,
    `地点：${locationName}，第${state.currentTurn}轮`,
    `阶段：${state.currentPhase}，暴风雪，停电中`,
    npcsHere.length > 0 ? `在场NPC：${npcsHere.join("、")}` : `周围没有其他人`,
    ``,
    `【玩家的行动】${playerInput}`,
    ``,
    `【规则引擎判定结果】`,
    `结果：${resolution.outcome === "success" ? "成功" : resolution.outcome === "failure" ? "失败" : "部分成功"}`,
    `描述：${resolution.description}`,
  ];

  if (clueNames) {
    lines.push(`发现线索：${clueNames}`);
  }

  lines.push(
    ``,
    `【输出要求】`,
    `第一段（焦点）：直接描述玩家行动的对象——"${playerInput}"中提到的具体事物。玩家观察什么就描述那个东西的外观、状态、细节。如果没有特别发现，就如实描述这个物件的普通状态。`,
    `第二段（环境）：1-2句当前环境氛围。`,
    `第三段（动态）：1句场景中其他正在发生的事。`,
    `三段之间用空行分隔。不要输出标签。总共120字以内。`
  );

  return lines.join("\n");
}
