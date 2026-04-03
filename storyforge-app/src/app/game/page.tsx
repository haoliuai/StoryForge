"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import type { GameState, NarrativeEntry } from "@/lib/types/game-state";
import type { LLMConfig } from "@/lib/types/llm";
import ExploredMap from "@/components/game/ExploredMap";
import InvestigationNotebook from "@/components/game/InvestigationNotebook";
import type { ScenarioData } from "@/components/game/InvestigationNotebook";
import InteractiveText, { type KeywordEntry } from "@/components/game/InteractiveText";
import { motion, AnimatePresence } from "framer-motion";

const DECOY_WORDS = ["窗帘", "壁炉", "花瓶", "画框", "楼梯扶手", "登记簿", "抹布", "烛台", "地毯", "窗户", "镜子", "衣架", "烟灰缸", "茶杯", "报纸", "沙发", "书架", "挂钟"];

// Pricing per 1M tokens (USD)
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  // Gemini 3 series
  "gemini-3-flash-preview":        { input: 0.50, output: 3.00 }, // 注意：有隐藏思考 tokens，实际费用可能更高
  "gemini-3.1-flash-lite-preview": { input: 0.10, output: 0.40 },
  // Gemini 2.5 series
  "gemini-2.5-flash": { input: 0.15, output: 0.60 },
  "gemini-2.5-pro":   { input: 1.25, output: 5.00 },
  // Gemini 2.0 series
  "gemini-2.0-flash": { input: 0.10, output: 0.40 },
  // OpenAI
  "gpt-4o":           { input: 2.50, output: 10.0 },
  "gpt-4o-mini":      { input: 0.15, output: 0.60 },
  // Anthropic
  "claude-sonnet-4-6":         { input: 3.0,  output: 15.0 },
  "claude-haiku-4-5-20251001": { input: 0.25, output: 1.25 },
  "claude-opus-4-6":           { input: 15.0, output: 75.0 },
};

function estimateCost(provider: string, model: string, promptTokens: number, completionTokens: number): string {
  if (provider === "ollama") return "";
  const pricing = MODEL_PRICING[model];
  if (!pricing) return "";
  const cost = (promptTokens / 1_000_000) * pricing.input + (completionTokens / 1_000_000) * pricing.output;
  if (cost < 0.0001) return "<¢0.01";
  if (cost < 0.01) return `¢${(cost * 100).toFixed(2)}`;
  return `$${cost.toFixed(3)}`;
}

function generateNpcAliases(name: string): string[] {
  const aliases = [name];
  // Pattern: 职业+老X → extract 老X and 职业
  // e.g. "厨师老张" → ["厨师老张", "老张", "厨师"]
  const laoMatch = name.match(/^(.+?)(老.+)$/);
  if (laoMatch) {
    aliases.push(laoMatch[2]); // 老张
    aliases.push(laoMatch[1]); // 厨师
    return aliases;
  }
  // Pattern: X老板娘, X老板 etc.
  const bossMatch = name.match(/^(.+?)(老板娘|老板|师傅|大夫|先生|小姐|女士)$/);
  if (bossMatch && bossMatch[1].length >= 1) {
    aliases.push(bossMatch[2]); // 老板娘
    return aliases;
  }
  return aliases;
}

export default function GamePage() {
  const router = useRouter();
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [narrativeLog, setNarrativeLog] = useState<NarrativeEntry[]>([]);
  const [input, setInput] = useState("");
  const [actionMode, setActionMode] = useState<"trial" | "commit">("trial");
  const [showHelp, setShowHelp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittingMessage, setSubmittingMessage] = useState("");
  const [llmConfig, setLlmConfig] = useState<LLMConfig | null>(null);
  const [tokenUsage, setTokenUsage] = useState({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
  const [llmCallCount, setLlmCallCount] = useState(0);
  const [llmLastError, setLlmLastError] = useState<string | null>(null);
  const [scenarioData, setScenarioData] = useState<ScenarioData>({ locations: [], npcs: [], clues: [], items: [] });
  const feedRef = useRef<HTMLDivElement>(null);

  const actionMessages = [
    "GM 正在模拟世界...",
    "命运的齿轮开始转动...",
    "松雾旅舍的某处传来了声响...",
    "厨师紧张地看了你一眼...",
    "暴风雪又猛了一些...",
    "应急灯闪了闪...",
    "有人在黑暗中移动...",
    "旅馆的木质结构发出吱嘎声...",
    "你的直觉告诉你有什么不对...",
    "风雪中隐约传来某种声音...",
    "AI 叙述者正在翻阅剧本...",
  ];

  useEffect(() => {
    if (!submitting) return;
    let idx = Math.floor(Math.random() * actionMessages.length);
    setSubmittingMessage(actionMessages[idx]);
    const interval = setInterval(() => {
      idx = (idx + 1) % actionMessages.length;
      setSubmittingMessage(actionMessages[idx]);
    }, 3000);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitting]);

  useEffect(() => {
    const savedConfig = localStorage.getItem("storyforge_llm_config");
    if (savedConfig) setLlmConfig(JSON.parse(savedConfig));

    const savedData = localStorage.getItem("storyforge_game_data");
    if (savedData) {
      const data = JSON.parse(savedData);
      setGameState(data.gameState);
      setNarrativeLog(data.gameState.narrativeLog || []);
      if (data.tokenUsage) setTokenUsage(data.tokenUsage);
    } else {
      router.push("/");
    }

    // Load scenario data for map
    fetch("/api/game/scenario")
      .then((r) => r.json())
      .then((d) => { if (d.locations) setScenarioData({ locations: d.locations || [], npcs: d.npcs || [], clues: d.clues || [], items: d.items || [] }); })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" });
  }, [narrativeLog]);

  async function handleSubmit() {
    if (!input.trim() || submitting || !gameState) return;
    setSubmitting(true);

    const actionText = input.trim();
    setInput("");

    // Show player action immediately
    const isTrial = actionMode === "trial";
    const playerEntry: NarrativeEntry = {
      turn: gameState.currentTurn,
      type: isTrial ? "trial" : "action",
      text: isTrial ? `[试探] ${actionText}` : actionText,
      timestamp: Date.now(),
    };
    setNarrativeLog((prev) => [...prev, playerEntry]);

    try {
      const res = await fetch("/api/game/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawInput: actionText, llmConfig, mode: actionMode }),
      });
      if (!res.ok) throw new Error("Action failed");
      const data = await res.json();
      setGameState(data.gameState);
      setNarrativeLog(data.gameState.narrativeLog || []);
      if (data.tokenUsage) {
        setTokenUsage(data.tokenUsage);
        if (data.tokenUsage.totalTokens > 0) {
          setLlmCallCount((c) => c + 1);
          setLlmLastError(null);
        }
      }
    } catch {
      setLlmLastError("调用失败");
      const errorEntry: NarrativeEntry = {
        turn: gameState.currentTurn,
        type: "result",
        text: "[ 系统错误，请重试 ]",
        timestamp: Date.now(),
      };
      setNarrativeLog((prev) => [...prev, errorEntry]);
    } finally {
      setSubmitting(false);
    }
  }

  function handleMapClick(action: string) {
    setInput(action);
  }

  // Build keyword dictionary for interactive text highlighting
  const keywords = useMemo<KeywordEntry[]>(() => {
    if (!gameState) return [];
    const kws: KeywordEntry[] = [];

    // NPCs
    for (const npc of (scenarioData.npcs || [])) {
      const name = npc.name as string;
      kws.push({
        text: name,
        aliases: generateNpcAliases(name),
        type: "npc",
        actions: [
          { icon: "💬", label: "和TA说话", input: `和${name}说话` },
          { icon: "👁", label: "观察TA", input: `观察${name}` },
        ],
      });
    }

    // Locations
    for (const loc of (scenarioData.locations || [])) {
      const name = loc.name as string;
      kws.push({
        text: name,
        aliases: [name],
        type: "location",
        actions: [
          { icon: "🚶", label: "前往", input: `去${name}` },
          { icon: "👁", label: "观察", input: `观察${name}` },
        ],
      });

      // Searchable areas of current location
      if (loc.id === gameState.currentLocation && Array.isArray(loc.searchableAreas)) {
        for (const area of loc.searchableAreas) {
          const areaName = (typeof area === "string" ? area : area.name) as string;
          kws.push({
            text: areaName,
            aliases: [areaName],
            type: "area",
            actions: [
              { icon: "🔍", label: "搜索", input: `搜索${areaName}` },
              { icon: "👁", label: "观察", input: `观察${areaName}` },
            ],
          });
        }
      }
    }

    // Inventory items
    for (const item of (gameState.inventory || [])) {
      kws.push({
        text: item,
        aliases: [item],
        type: "item",
        actions: [
          { icon: "✋", label: "使用", input: `使用${item}` },
          { icon: "👁", label: "查看", input: `查看${item}` },
        ],
      });
    }

    // Decoy words
    for (const word of DECOY_WORDS) {
      kws.push({
        text: word,
        aliases: [word],
        type: "decoy",
        actions: [
          { icon: "👁", label: "观察", input: `观察${word}` },
        ],
      });
    }

    return kws;
  }, [scenarioData, gameState]);

  // Dynamic action suggestions based on current location + world facts
  const actionSuggestions = useMemo<{ text: string; urgent?: boolean }[]>(() => {
    if (!gameState || !scenarioData.locations?.length) return [];
    const suggestions: { text: string; urgent?: boolean }[] = [];
    const facts = gameState.worldFacts || [];
    const hasFact = (id: string) => facts.some((f: { id: string }) => f.id === id);

    // === Urgent suggestions from world facts (highest priority) ===
    if (hasFact("lin_xiaoyue_missing") && !hasFact("lin_xiaoyue_safe") && !hasFact("lin_xiaoyue_harmed")) {
      suggestions.push({ text: "去客房区找林小月", urgent: true });
    }
    const hasC09 = gameState.discoveredClues.includes("C09");
    const hasC10 = gameState.discoveredClues.includes("C10");
    const atLobby = gameState.currentLocation === "L01" || gameState.currentLocation === "大厅/前台";
    if ((hasC09 || hasC10) && !hasFact("chen_hui_confronted") && atLobby) {
      suggestions.push({ text: "质问陈慧", urgent: true });
    }
    if (hasFact("dawn_approaching") && !gameState.isEnded) {
      suggestions.push({ text: "天快亮了，做最后的决定", urgent: true });
    }

    // === Location-based suggestions ===
    // gameState.currentLocation is display name on client (e.g. "大厅/前台"), match by id or name
    const currentLoc = scenarioData.locations.find((l: { id: string; name: string }) =>
      l.id === gameState.currentLocation || l.name === gameState.currentLocation
    );
    if (!currentLoc) return suggestions;

    // NPCs at current location — compare by ID since npcLocations uses IDs
    const currentLocId = currentLoc.id;
    const npcsHere = (scenarioData.npcs || []).filter((n: { location: string; id: string }) => {
      const trackedLoc = gameState.npcLocations?.[n.id];
      return (trackedLoc || n.location) === currentLocId;
    });
    for (const npc of npcsHere.slice(0, 2)) {
      suggestions.push({ text: `和${(npc as { name: string }).name}说话` });
    }

    // Searchable areas
    const areas: Array<string | { name: string }> = Array.isArray((currentLoc as { searchableAreas?: Array<string | { name: string }> }).searchableAreas)
      ? (currentLoc as { searchableAreas: Array<string | { name: string }> }).searchableAreas
      : [];
    for (const area of areas.slice(0, 2)) {
      const areaName = typeof area === "string" ? area : area.name;
      suggestions.push({ text: `搜索${areaName}` });
    }

    // Adjacent locations
    const connected: string[] = Array.isArray((currentLoc as { connectedTo?: string[] }).connectedTo)
      ? (currentLoc as { connectedTo: string[] }).connectedTo
      : [];
    for (const locId of connected.slice(0, 2)) {
      const loc = scenarioData.locations.find((l: { id: string }) => l.id === locId);
      if (loc) suggestions.push({ text: `去${(loc as { name: string }).name}` });
    }

    return suggestions.slice(0, 6);
  }, [gameState, scenarioData]);

  if (!gameState) {
    return <div className="min-h-screen flex items-center justify-center">加载中...</div>;
  }

  // No longer using dangerLevel/truthProgress

  return (
    <div className="h-screen flex flex-col">
      {/* Top Bar */}
      <div
        className="flex items-center px-4 py-1.5 text-xs border-b"
        style={{ backgroundColor: "#0c0c14", borderColor: "#1a1a2e" }}
      >
        {/* Left: turn + phase */}
        <div className="flex items-center gap-3">
          <span className="font-mono font-bold text-sm" style={{ color: "var(--color-text)" }}>
            {String(gameState.currentTurn).padStart(2, "0")}
          </span>
          <span className="px-2 py-0.5 rounded text-[10px]" style={{ backgroundColor: "#1a1a2e", color: "#6a6a8a" }}>
            {gameState.currentPhase}
          </span>
          <span className="px-2 py-0.5 rounded text-[10px]"
            style={{ backgroundColor: "rgba(192,57,43,0.12)", color: "#e74c3c", border: "1px solid rgba(192,57,43,0.2)" }}>
            {gameState.powerStatus === "off" ? "⚡断电" : "⚡通电"}
          </span>
          <span className="px-2 py-0.5 rounded text-[10px]"
            style={{ backgroundColor: "rgba(52,152,219,0.12)", color: "#5dade2", border: "1px solid rgba(52,152,219,0.2)" }}>
            {gameState.weatherStatus === "storm" ? "🌨暴风雪" : "☀晴"}
          </span>
        </div>

        {/* Right: help + LLM status */}
        <div className="ml-auto flex items-center gap-2" style={{ color: "#4a4a6a" }}>
          <button
            onClick={() => setShowHelp(!showHelp)}
            className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold cursor-pointer transition-all hover:scale-110"
            style={{ backgroundColor: showHelp ? "#2a2a3e" : "transparent", color: "#4a4a6a", border: "1px solid #2a2a3e" }}
            title="帮助"
          >?</button>
          {llmConfig && llmConfig.provider !== "none" ? (
            <>
              <span
                className="w-1.5 h-1.5 rounded-full inline-block shrink-0"
                style={{ backgroundColor: llmLastError ? "#e74c3c" : "#27ae60" }}
                title={llmLastError || "正常"}
              />
              <span title={llmConfig.model}>
                {({ ollama: "Ollama", openai: "OpenAI", anthropic: "Claude", gemini: "Gemini" } as Record<string,string>)[llmConfig.provider] ?? llmConfig.provider}
                {" · "}
                {llmConfig.model.length > 18 ? llmConfig.model.slice(0, 18) + "…" : llmConfig.model}
              </span>
              {tokenUsage.totalTokens > 0 && (
                <span title={`输入 ${tokenUsage.promptTokens} + 输出 ${tokenUsage.completionTokens}`}>
                  {(tokenUsage.totalTokens / 1000).toFixed(1)}k
                </span>
              )}
              {tokenUsage.totalTokens > 0 && llmConfig.provider !== "ollama" && (() => {
                const cost = estimateCost(llmConfig.provider, llmConfig.model, tokenUsage.promptTokens, tokenUsage.completionTokens);
                return cost ? <span style={{ color: "#27ae60" }}>{cost}</span> : null;
              })()}
            </>
          ) : (
            <span>无 LLM</span>
          )}
        </div>
      </div>

      {/* Help Panel */}
      <AnimatePresence>
        {showHelp && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-b text-xs"
            style={{ backgroundColor: "#0e0e18", borderColor: "#1a1a2e" }}
          >
            <div className="px-4 py-3 flex gap-8">
              <div>
                <span className="font-semibold" style={{ color: "#6a6a8a" }}>模式</span>
                <p style={{ color: "#4a4a6a" }}>👁 试探 — 观察/闲聊，不消耗回合</p>
                <p style={{ color: "#4a4a6a" }}>⚡ 行动 — 搜索/移动/对话，推进剧情</p>
              </div>
              <div>
                <span className="font-semibold" style={{ color: "#6a6a8a" }}>快捷操作</span>
                <p style={{ color: "#4a4a6a" }}>点击地图上的地点 → 快速移动</p>
                <p style={{ color: "#4a4a6a" }}>点击侧边栏的 NPC/物品 → 快速交互</p>
              </div>
              <div>
                <span className="font-semibold" style={{ color: "#6a6a8a" }}>建议词条</span>
                <p style={{ color: "#4a4a6a" }}>输入框上方的 chips 可直接点击</p>
                <p style={{ color: "#4a4a6a" }}>橙色标记 = 紧急建议</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Panel - Map + Character */}
        <div
          className="w-72 flex flex-col border-r overflow-y-auto"
          style={{ backgroundColor: "var(--color-surface)", borderColor: "var(--color-surface-light)" }}
        >
          {/* Map */}
          {scenarioData.locations.length > 0 && (
            <div className="p-3 border-b" style={{ borderColor: "var(--color-surface-light)" }}>
              <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-text-dim)" }}>松雾旅舍</h3>
              <ExploredMap
                locations={scenarioData.locations}
                npcs={scenarioData.npcs}
                gameState={gameState}
                onLocationClick={handleMapClick}
              />
            </div>
          )}

          {/* Investigation Notebook */}
          <div className="p-3 flex-1">
            <InvestigationNotebook gameState={gameState} scenarioData={scenarioData} onAction={setInput} />
          </div>
        </div>

        {/* Center - Narrative Feed + Input */}
        <div className="flex-1 flex flex-col">
          <div ref={feedRef} className="flex-1 overflow-y-auto p-6 space-y-3">
            {narrativeLog.map((entry, i) => (
              <motion.div
                key={`${entry.turn}-${entry.type}-${i}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: "easeOut" }}
              >
                <NarrativeCard entry={entry} keywords={keywords} onAction={setInput} />
              </motion.div>
            ))}
            <AnimatePresence>
              {submitting && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="rounded-lg p-4 border-l-4 text-sm flex items-center gap-3"
                  style={{ backgroundColor: "var(--color-surface)", borderLeftColor: "var(--color-warning)" }}
                >
                  <div
                    className="w-4 h-4 border-2 rounded-full animate-spin shrink-0"
                    style={{ borderColor: "var(--color-surface-light)", borderTopColor: "var(--color-warning)" }}
                  />
                  <span className="transition-opacity duration-300" style={{ color: "var(--color-text-dim)" }}>
                    {submittingMessage}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Action Input */}
          {!gameState.isEnded ? (
            <div className="p-3 border-t" style={{ borderColor: "var(--color-surface-light)", backgroundColor: "rgba(10,10,15,0.5)" }}>
              {/* Suggestion Chips */}
              {actionSuggestions.length > 0 && (
                <div className="flex gap-1.5 flex-wrap mb-2">
                  {actionSuggestions.map((s, i) => (
                    <motion.button
                      key={s.text}
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.2, delay: i * 0.04 }}
                      onClick={() => setInput(s.text)}
                      disabled={submitting}
                      className="px-2.5 py-1 rounded-full text-xs cursor-pointer disabled:opacity-30 transition-all hover:scale-105 active:scale-95"
                      style={{
                        backgroundColor: s.urgent ? "rgba(192,57,43,0.15)" : "rgba(30,30,46,0.8)",
                        color: s.urgent ? "#e74c3c" : "#8888a0",
                        border: s.urgent ? "1px solid rgba(192,57,43,0.35)" : "1px solid #2a2a3e",
                        fontWeight: s.urgent ? 600 : 400,
                      }}
                    >
                      {s.urgent ? "⚠ " : ""}{s.text}
                    </motion.button>
                  ))}
                </div>
              )}

              {/* Input Row */}
              <div className="flex gap-2 items-center">
                {/* Mode indicator dot */}
                <button
                  onClick={() => setActionMode(actionMode === "trial" ? "commit" : "trial")}
                  className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-all hover:scale-110 active:scale-95"
                  style={{
                    backgroundColor: actionMode === "commit" ? "rgba(192,57,43,0.2)" : "rgba(30,30,46,0.8)",
                    border: `1px solid ${actionMode === "commit" ? "rgba(192,57,43,0.4)" : "#2a2a3e"}`,
                  }}
                  title={actionMode === "trial" ? "试探模式：不消耗回合" : "行动模式：消耗回合"}
                >
                  <span className="text-xs">{actionMode === "trial" ? "👁" : "⚡"}</span>
                </button>

                {/* Input */}
                <div className="flex-1 relative">
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) handleSubmit(); }}
                    placeholder={actionMode === "trial" ? "观察、闲聊、查看..." : "搜索、移动、对话..."}
                    disabled={submitting}
                    className="w-full px-4 py-2.5 rounded-lg text-sm outline-none transition-all focus:ring-1"
                    style={{
                      backgroundColor: "#12121e",
                      color: "var(--color-text)",
                      border: "1px solid #2a2a3e",
                      // @ts-expect-error CSS custom property
                      "--tw-ring-color": actionMode === "commit" ? "rgba(192,57,43,0.4)" : "rgba(100,100,140,0.3)",
                    }}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px]" style={{ color: "#4a4a6a" }}>
                    {actionMode === "trial" ? "不消耗回合" : "消耗回合"}
                  </span>
                </div>

                {/* Submit */}
                <button
                  onClick={handleSubmit}
                  disabled={submitting || !input.trim()}
                  className="shrink-0 px-4 py-2.5 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-30 transition-all hover:scale-105 active:scale-95"
                  style={{
                    backgroundColor: actionMode === "trial" ? "rgba(30,30,46,0.8)" : "var(--color-accent)",
                    color: "var(--color-text)",
                    border: actionMode === "trial" ? "1px solid #2a2a3e" : "none",
                  }}
                >
                  {actionMode === "trial" ? "试探" : "行动"}
                </button>
              </div>
            </div>
          ) : (
            <EndingScreen endingId={gameState.endingId} narrativeLog={narrativeLog} gameState={gameState} onReturn={() => router.push("/")} />
          )}
        </div>
      </div>
    </div>
  );
}

// Skill check colors
const SKILL_CHECK_COLORS = {
  pass: "#27ae60",
  fail: "#c0392b",
};

// Inner voice colors by skill
const VOICE_COLORS: Record<string, string> = {
  perception: "#3498db",
  persuasion: "#e67e22",
  courage: "#e74c3c",
  technical: "#95a5a6",
  stealth: "#9b59b6",
};

const ENDING_META: Record<string, { type: "good" | "neutral" | "bad"; label: string; color: string; bg: string }> = {
  END01: { type: "good",    label: "好结局", color: "#27ae60", bg: "rgba(39,174,96,0.1)" },
  END02: { type: "neutral", label: "中性结局", color: "#d4a017", bg: "rgba(212,160,23,0.1)" },
  END03: { type: "bad",     label: "坏结局", color: "#c0392b", bg: "rgba(192,57,43,0.1)" },
  END04: { type: "bad",     label: "坏结局", color: "#c0392b", bg: "rgba(192,57,43,0.1)" },
  END05: { type: "neutral", label: "中性结局", color: "#d4a017", bg: "rgba(212,160,23,0.1)" },
};

function EndingScreen({ endingId, narrativeLog, gameState, onReturn }: {
  endingId?: string;
  narrativeLog: NarrativeEntry[];
  gameState: GameState;
  onReturn: () => void;
}) {
  const endingEntry = narrativeLog.find((e) => e.type === "ending");
  const endingText = endingEntry?.text || "";
  const titleMatch = endingText.match(/^=== (.+?) ===/);
  const title = titleMatch ? titleMatch[1] : "游戏结束";
  const description = endingText.replace(/^=== .+? ===\n?/, "");
  const meta = ENDING_META[endingId || ""] || { type: "neutral" as const, label: "结局", color: "#888", bg: "rgba(128,128,128,0.1)" };

  const stats = [
    { label: "回合", value: gameState.currentTurn },
    { label: "线索", value: (gameState.discoveredClues || []).length },
    { label: "物品", value: (gameState.inventory || []).length },
    { label: "地点", value: (gameState.visitedLocations || []).length },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 1.5 }}
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ backgroundColor: "rgba(5,5,10,0.92)", backdropFilter: "blur(8px)" }}
    >
      <div className="flex flex-col items-center px-8 max-w-xl">
        {/* Type badge */}
        <motion.span
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.5, duration: 0.6 }}
          className="px-4 py-1.5 rounded-full text-xs font-semibold mb-6 tracking-wider"
          style={{ backgroundColor: meta.bg, color: meta.color, border: `1px solid ${meta.color}50` }}
        >
          {meta.label}
        </motion.span>

        {/* Title */}
        <motion.h2
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1, duration: 1 }}
          className="text-3xl font-bold mb-8 text-center"
          style={{ color: meta.color, fontFamily: "'Noto Serif SC', Georgia, serif" }}
        >
          {title}
        </motion.h2>

        {/* Description */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.8, duration: 1.5 }}
          className="text-sm leading-loose mb-10 text-center"
          style={{ color: "#8888a0", whiteSpace: "pre-line", lineHeight: 2 }}
        >
          {description}
        </motion.div>

        {/* Stats row */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 2.8, duration: 0.8 }}
          className="flex gap-6 mb-10"
        >
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col items-center">
              <span className="text-lg font-mono font-bold" style={{ color: meta.color }}>{s.value}</span>
              <span className="text-[10px] mt-0.5" style={{ color: "#4a4a6a" }}>{s.label}</span>
            </div>
          ))}
        </motion.div>

        {/* Divider */}
        <motion.div
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ delay: 3.2, duration: 0.8 }}
          className="w-32 h-px mb-8"
          style={{ backgroundColor: `${meta.color}30` }}
        />

        {/* Return button */}
        <motion.button
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 3.6, duration: 0.6 }}
          onClick={onReturn}
          className="px-8 py-3 rounded-lg text-sm font-semibold cursor-pointer transition-all hover:scale-105 active:scale-95"
          style={{
            backgroundColor: meta.bg,
            color: meta.color,
            border: `1px solid ${meta.color}40`,
          }}
        >
          返回首页
        </motion.button>
      </div>
    </motion.div>
  );
}

function NarrativeCard({ entry, keywords, onAction }: { entry: NarrativeEntry; keywords: KeywordEntry[]; onAction: (input: string) => void }) {
  const styleMap: Record<string, { bg: string; border: string; icon: string; opacity?: number }> = {
    scene: { bg: "var(--color-surface)", border: "var(--color-surface-light)", icon: "" },
    action: { bg: "var(--color-surface-light)", border: "var(--color-accent-dim)", icon: "> " },
    result: { bg: "var(--color-surface)", border: "var(--color-success)", icon: "" },
    event: { bg: "var(--color-surface)", border: "var(--color-warning)", icon: "! " },
    private: { bg: "var(--color-surface)", border: "var(--color-private)", icon: "" },
    ending: { bg: "var(--color-surface)", border: "var(--color-accent)", icon: "" },
    trial: { bg: "transparent", border: "var(--color-text-dim)", icon: "> ", opacity: 0.6 },
    skill_up: { bg: "var(--color-surface)", border: "var(--color-warning)", icon: "⬆ " },
    skill_check: { bg: "var(--color-surface)", border: "var(--color-surface-light)", icon: "🎲 " },
    inner_voice: { bg: "transparent", border: "var(--color-surface-light)", icon: "" },
    npc_action: { bg: "var(--color-surface)", border: "var(--color-warning)", icon: "" },
  };

  // Special rendering for skill check
  if (entry.type === "skill_check" && entry.skillCheck) {
    const check = entry.skillCheck;
    const color = check.passed ? SKILL_CHECK_COLORS.pass : SKILL_CHECK_COLORS.fail;
    return (
      <div
        className="rounded-lg px-3 py-2 text-xs font-mono flex items-center gap-2"
        style={{ backgroundColor: "var(--color-surface)", border: `1px solid ${color}33` }}
      >
        <span style={{ color }}>🎲</span>
        <span style={{ color: "var(--color-text-dim)" }}>{check.skillName}</span>
        <span style={{ color: "var(--color-text)" }}>Lv.{check.playerLevel}</span>
        <span style={{ color: "var(--color-text-dim)" }}>vs</span>
        <span style={{ color: "var(--color-text)" }}>难度 {check.difficulty}</span>
        <span style={{ color: "var(--color-text-dim)" }}>→</span>
        <span style={{ color, fontWeight: 600 }}>{check.passed ? "通过 ✓" : "失败 ✗"}</span>
        {!check.passed && check.retryable && (
          <span style={{ color: "var(--color-text-dim)", marginLeft: "auto" }}>可重试</span>
        )}
      </div>
    );
  }

  // Special rendering for inner voice
  if (entry.type === "inner_voice" && entry.innerVoice) {
    const voiceColor = VOICE_COLORS[entry.innerVoice.skill] || "var(--color-text-dim)";
    return (
      <div
        className="rounded px-3 py-1.5 text-sm italic"
        style={{ color: voiceColor, opacity: 0.85, borderLeft: `2px solid ${voiceColor}40` }}
      >
        {entry.text}
      </div>
    );
  }

  const style = styleMap[entry.type] || styleMap.scene;

  return (
    <div
      className="rounded-lg p-3 border-l-4 text-sm leading-relaxed whitespace-pre-wrap"
      style={{
        backgroundColor: style.bg,
        borderLeftColor: style.border,
        opacity: style.opacity || 1,
        borderStyle: entry.type === "trial" ? "dashed" : "solid",
      }}
    >
      {style.icon && <span style={{ color: style.border }}>{style.icon}</span>}
      <InteractiveText text={entry.text} keywords={keywords} onAction={onAction} />
    </div>
  );
}
