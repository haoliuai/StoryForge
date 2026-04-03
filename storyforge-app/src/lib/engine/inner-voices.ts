import type { ActionType } from "@/lib/types/action";
import type { Resolution } from "@/lib/types/action";
import type { GameState } from "@/lib/types/game-state";

export interface InnerVoiceDefinition {
  skill: string;
  name: string;
  highPersonality: string;
  lowPersonality: string;
  icon: string;
}

export interface InnerVoiceEntry {
  skill: string;
  voiceName: string;
  icon: string;
  level: number;
  isHigh: boolean;
  context: string; // passed to LLM
}

const HIGH_THRESHOLD = 3;

export const VOICE_DEFINITIONS: InnerVoiceDefinition[] = [
  {
    skill: "perception",
    name: "「感知」",
    highPersonality: "敏锐、注意细节、指出被忽略的线索",
    lowPersonality: "模糊、不确定、容易被表象迷惑",
    icon: "👁",
  },
  {
    skill: "persuasion",
    name: "「说服」",
    highPersonality: "洞察人心、读懂言外之意、指出对方破绽",
    lowPersonality: "过度解读、误解意图、自以为是",
    icon: "💬",
  },
  {
    skill: "courage",
    name: "「胆量」",
    highPersonality: "冷静、鼓励面对危险、看到机会",
    lowPersonality: "恐惧、劝阻冒险、夸大危险",
    icon: "🔥",
  },
  {
    skill: "technical",
    name: "「技术」",
    highPersonality: "分析、识别机械和电子线索、提供实用建议",
    lowPersonality: "困惑、误判技术问题、给出错误建议",
    icon: "🔧",
  },
  {
    skill: "stealth",
    name: "「隐匿」",
    highPersonality: "警觉、感知被观察、建议隐蔽行动",
    lowPersonality: "粗心、忽略被窥视的迹象、过于大胆",
    icon: "🤫",
  },
];

// Map action types to relevant skills
const ACTION_SKILL_MAP: Record<string, string[]> = {
  observe: ["perception"],
  search: ["perception", "technical"],
  talk: ["persuasion"],
  move: ["courage", "stealth"],
  use_item: ["technical"],
  interact: ["perception"],
};

// Simple seeded random for deterministic behavior in tests
function seededRandom(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export function determineActiveVoices(
  actionType: ActionType,
  state: GameState,
  resolution: Resolution,
): InnerVoiceEntry[] {
  const relevantSkills = ACTION_SKILL_MAP[actionType] || ["perception"];
  const activeVoices: InnerVoiceEntry[] = [];
  const seed = state.currentTurn * 100 + (state.narrativeLog?.length || 0);

  // Add danger-context voice if danger is high
  // Add danger-context voice if there are danger-related world facts
  const hasDangerFacts = state.worldFacts?.some((f) => f.category === "environment" && f.id.includes("danger"));
  if (hasDangerFacts && !relevantSkills.includes("courage")) {
    relevantSkills.push("courage");
  }

  // Add stealth voice if NPCs are present and action involves interaction
  if (resolution.npcId && !relevantSkills.includes("stealth")) {
    relevantSkills.push("stealth");
  }

  for (let i = 0; i < relevantSkills.length && activeVoices.length < 2; i++) {
    const skill = relevantSkills[i];
    const level = state.skillLevels[skill] || 1;
    const isHigh = level >= HIGH_THRESHOLD;
    const activationChance = isHigh ? 0.8 : 0.3;
    const roll = seededRandom(seed + i * 7);

    if (roll < activationChance) {
      const def = VOICE_DEFINITIONS.find((v) => v.skill === skill);
      if (!def) continue;

      // Build context string for LLM
      const context = buildVoiceContext(skill, isHigh, actionType, resolution);

      activeVoices.push({
        skill,
        voiceName: def.name,
        icon: def.icon,
        level,
        isHigh,
        context,
      });
    }
  }

  return activeVoices;
}

function buildVoiceContext(
  skill: string,
  isHigh: boolean,
  actionType: string,
  resolution: Resolution,
): string {
  const hasClues = resolution.discoveredClues.length > 0;
  const failed = resolution.outcome === "failure";

  if (skill === "perception") {
    if (hasClues) return isHigh ? "注意到了一个被忽略的细节" : "总觉得哪里不对但说不清楚";
    if (actionType === "observe") return isHigh ? "发现了环境中的一个微妙异常" : "看了半天什么也没注意到";
    return isHigh ? "留意到了某个细节" : "周围一切看起来都差不多";
  }
  if (skill === "persuasion") {
    if (failed) return isHigh ? "这个人在隐瞒什么，换个方式问" : "好像说了什么让对方不高兴的话";
    return isHigh ? "注意对方的微表情和语气变化" : "感觉对方好像有什么话想说但没说";
  }
  if (skill === "courage") {
    if (resolution.dangerDelta > 0) return isHigh ? "危险在增加，但这也意味着接近真相" : "这里太危险了，该离开了";
    return isHigh ? "保持冷静，继续前进" : "总觉得有人在看着你";
  }
  if (skill === "technical") {
    if (actionType === "use_item") return isHigh ? "知道如何正确使用这个工具" : "这东西怎么用来着？";
    return isHigh ? "注意到了一些技术性的痕迹" : "那些电线看起来都一样";
  }
  if (skill === "stealth") {
    return isHigh ? "确保没有人注意到你的行动" : "完全没意识到有人在暗处观察";
  }
  return "";
}

// Fallback text when no LLM is available
const FALLBACK_VOICES: Record<string, Record<string, { high: string; low: string }>> = {
  perception: {
    observe: { high: "注意看，有些东西不太对劲。", low: "看起来……没什么特别的吧？" },
    search: { high: "那个角落，仔细看看。", low: "到处都一样乱，分不清什么重要。" },
    talk: { high: "注意对方的眼神，她在观察你。", low: "她好像说了什么重要的话？" },
    move: { high: "前方有微弱的光，注意脚下。", low: "这里……每个方向看起来都差不多。" },
    use_item: { high: "用之前先检查一下状态。", low: "希望它还能用。" },
    interact: { high: "等等，先仔细看看。", low: "嗯……不太确定该怎么做。" },
  },
  persuasion: {
    observe: { high: "有人在故意隐藏什么。", low: "这些人看起来都很正常。" },
    search: { high: "有人不想让你找到这些。", low: "搜这些有什么用呢？" },
    talk: { high: "她在回避你的问题，继续追问。", low: "是我说错什么了吗……" },
    move: { high: "注意周围人的反应。", low: "走吧，反正也问不出什么。" },
    use_item: { high: "等等，先让他们看到你有这个。", low: "希望没人看到。" },
    interact: { high: "试试用另一种方式。", low: "也许该直接问人。" },
  },
  courage: {
    observe: { high: "不要被表面的平静骗了。", low: "越看越觉得不安……" },
    search: { high: "不管找到什么，面对它。", low: "要不……还是别搜了？" },
    talk: { high: "直接问最尖锐的问题。", low: "别问了，万一惹怒了他。" },
    move: { high: "前进。恐惧是发现真相的代价。", low: "那边太黑了……换个方向吧。" },
    use_item: { high: "该用就用，别犹豫。", low: "万一用坏了怎么办……" },
    interact: { high: "大胆一点，试试看。", low: "还是算了吧，太冒险了。" },
  },
  technical: {
    observe: { high: "那个接线方式不正常。", low: "那些电线……看不懂。" },
    search: { high: "检查一下有没有暗格或机关。", low: "就是一堆杂物吧。" },
    talk: { high: "他说的技术细节对不上。", low: "听不懂他在说什么。" },
    move: { high: "注意地板的承重结构。", low: "希望这楼梯够结实。" },
    use_item: { high: "按正确的顺序操作。", low: "这个开关是往上还是往下？" },
    interact: { high: "这个机构的设计有问题。", low: "呃……需要什么工具？" },
  },
  stealth: {
    observe: { high: "别让任何人注意到你在看。", low: "（完全没意识到有人在身后）" },
    search: { high: "动作轻一点，别出声。", low: "（不小心碰倒了什么东西）" },
    talk: { high: "压低声音，隔墙有耳。", low: "你说话有点太大声了。" },
    move: { high: "靠墙走，避开视线。", low: "（脚步声在走廊里回荡）" },
    use_item: { high: "趁没人注意的时候用。", low: "希望没被人看到。" },
    interact: { high: "先确认周围没有目击者。", low: "（有人从门缝里看着你）" },
  },
};

export function generateFallbackVoice(voice: InnerVoiceEntry, actionType: string): string {
  const skillFallbacks = FALLBACK_VOICES[voice.skill];
  if (!skillFallbacks) return "";
  const actionFallbacks = skillFallbacks[actionType] || skillFallbacks["observe"];
  if (!actionFallbacks) return "";
  return voice.isHigh ? actionFallbacks.high : actionFallbacks.low;
}
