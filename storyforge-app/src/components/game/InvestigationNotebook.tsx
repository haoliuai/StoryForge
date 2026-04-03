"use client";

import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import type { GameState, WorldFact } from "@/lib/types/game-state";

// === Scenario data shape ===

interface ScenarioNpc { id: string; name: string; location: string; emotionalState: string; }
interface ScenarioLocation { id: string; name: string; description: string; connectedTo: string[]; searchableAreas?: Array<{ id: string; name: string }>; mapPosition: { x: number; y: number }; floor: string; requiredFlags?: string[]; }
interface ScenarioClue { id: string; name: string; description: string; location: string; discoveryMethod: string; }
interface ScenarioItem { id: string; name: string; description: string; }

export interface ScenarioData {
  locations: ScenarioLocation[];
  npcs: ScenarioNpc[];
  clues: ScenarioClue[];
  items: ScenarioItem[];
}

// === Constants ===

const SKILL_NAMES: Record<string, string> = { perception: "感知", persuasion: "说服", courage: "胆量", technical: "技术", stealth: "隐匿", observation: "观察" };
const SKILL_ICONS: Record<string, string> = { perception: "👁", persuasion: "💬", courage: "🔥", technical: "🔧", stealth: "🤫", observation: "👁" };
const STATUS_ICONS: Record<string, string> = { trust: "🟢", cautious: "🟡", hostile: "🔴", dead: "⚫" };

interface InvestigationNotebookProps {
  gameState: GameState;
  scenarioData: ScenarioData;
  onAction: (text: string) => void;
}

// === Animated Tooltip ===

function Tip({ children, content }: { children: React.ReactNode; content: React.ReactNode }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative w-full" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      {children}
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            className="absolute bottom-full left-0 mb-1.5 z-50 px-3 py-2 rounded-lg text-xs border shadow-xl pointer-events-none"
            style={{
              backgroundColor: "#14141f",
              borderColor: "#2a2a3e",
              minWidth: 180,
              maxWidth: 280,
              lineHeight: 1.6,
              color: "var(--color-text)",
            }}
          >
            {content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// === Main Component ===

export default function InvestigationNotebook({ gameState, scenarioData, onAction }: InvestigationNotebookProps) {
  // Track newly discovered clues/items for highlight animation
  const prevCluesRef = useRef<Set<string>>(new Set());
  const prevItemsRef = useRef<Set<string>>(new Set());
  const [newClueIds, setNewClueIds] = useState<Set<string>>(new Set());
  const [newItemIds, setNewItemIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const currentClues = new Set(gameState.discoveredClues || []);
    const currentItems = new Set(gameState.inventory || []);
    const freshClues = new Set<string>();
    const freshItems = new Set<string>();
    for (const id of currentClues) { if (!prevCluesRef.current.has(id)) freshClues.add(id); }
    for (const id of currentItems) { if (!prevItemsRef.current.has(id)) freshItems.add(id); }
    if (freshClues.size > 0) setNewClueIds(freshClues);
    if (freshItems.size > 0) setNewItemIds(freshItems);
    prevCluesRef.current = currentClues;
    prevItemsRef.current = currentItems;
    if (freshClues.size > 0 || freshItems.size > 0) {
      const timer = setTimeout(() => { setNewClueIds(new Set()); setNewItemIds(new Set()); }, 3000);
      return () => clearTimeout(timer);
    }
  }, [gameState.discoveredClues, gameState.inventory]);

  // NPCs encountered
  const encounteredNpcIds = new Set<string>();
  for (const npcId of Object.keys(gameState.npcConversationHistory || {})) {
    if ((gameState.npcConversationHistory[npcId] || []).length > 0) encounteredNpcIds.add(npcId);
  }
  for (const npcId of Object.keys(gameState.npcRelationships || {})) encounteredNpcIds.add(npcId);
  for (const npc of scenarioData.npcs) {
    if (gameState.visitedLocations.includes(npc.location)) encounteredNpcIds.add(npc.id);
  }
  const encounteredNpcs = scenarioData.npcs.filter((n) => encounteredNpcIds.has(n.id));

  // Clues + items data
  const discoveredClueData = (gameState.discoveredClues || []).map((id) => {
    const clue = scenarioData.clues.find((c) => c.id === id);
    return clue || { id, name: id, description: "", location: "", discoveryMethod: "" };
  });
  const inventoryItemData = (gameState.inventory || []).map((id) => {
    const item = scenarioData.items.find((i) => i.id === id || i.name === id);
    return item || { id, name: id, description: "" };
  });

  // Facts
  const envFacts = (gameState.worldFacts || []).filter((f: WorldFact) => f.category === "environment" && f.visible);
  const playerFacts = (gameState.worldFacts || []).filter((f: WorldFact) => f.category === "player_state" && f.visible);

  const locationName = (locId: string) => scenarioData.locations.find((l) => l.id === locId)?.name || locId;

  const skillDesc = (level: number) => {
    if (level >= 3) return { text: "敏锐", color: "#27ae60" };
    if (level === 2) return { text: "一般", color: "#8888a0" };
    return { text: "弱", color: "#c0392b" };
  };

  const npcColor = (id: string) => ({ NPC01: "#e67e22", NPC02: "#e74c3c", NPC03: "#3498db", NPC04: "#95a5a6" }[id] || "#888");

  return (
    <div className="text-xs">
      <style>{`
        @keyframes clueGlow {
          0% { box-shadow: 0 0 0 0 rgba(39, 174, 96, 0.4); }
          50% { box-shadow: 0 0 8px 2px rgba(39, 174, 96, 0.3); }
          100% { box-shadow: 0 0 0 0 rgba(39, 174, 96, 0); }
        }
      `}</style>

      <Accordion defaultValue={["npcs", "clues", "inventory", "environment", "self"]}>

        {/* ===== NPC Profiles ===== */}
        <AccordionItem value="npcs" className="border-b-0">
          <AccordionTrigger className="py-1.5 text-xs hover:no-underline" style={{ color: "var(--color-text-dim)" }}>
            <span className="flex items-center gap-1.5">
              <span>👤</span>
              <span className="font-semibold">人物档案</span>
              <span className="opacity-50 ml-1">({encounteredNpcs.length})</span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-xs">
            {encounteredNpcs.length === 0 ? (
              <p style={{ color: "var(--color-text-dim)" }}>尚未遇到任何人</p>
            ) : (
              <div className="space-y-1">
                {encounteredNpcs.map((npc) => {
                  const rel = gameState.npcRelationships?.[npc.id];
                  const status = rel?.status || "cautious";
                  const color = npcColor(npc.id);
                  const trackedLoc = gameState.npcLocations?.[npc.id] || npc.location;
                  return (
                    <Tip key={npc.id} content={
                      <div>
                        <div className="font-semibold mb-1">{npc.name}</div>
                        {rel?.impression && <div className="mb-1" style={{ color: "#8888a0" }}>{rel.impression}</div>}
                        {rel?.keyDialogue?.length ? (
                          <div style={{ color: "#6a6a8a" }}>
                            {rel.keyDialogue.slice(-2).map((d, i) => <div key={i}>「{d.slice(0, 40)}…」</div>)}
                          </div>
                        ) : null}
                      </div>
                    }>
                      <motion.div
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors hover:bg-[#1e1e2e]"
                        onClick={() => onAction(`和${npc.name}说话`)}
                      >
                        <span className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-bold text-white shrink-0"
                          style={{ backgroundColor: color }}
                        >
                          {npc.name[npc.name.length - 1]}
                        </span>
                        <span style={{ color: "var(--color-text)" }}>{npc.name}</span>
                        <span className="ml-auto text-[10px]" style={{ color: "var(--color-text-dim)" }}>
                          {STATUS_ICONS[status]} {locationName(trackedLoc)}
                        </span>
                      </motion.div>
                    </Tip>
                  );
                })}
              </div>
            )}
          </AccordionContent>
        </AccordionItem>

        {/* ===== Evidence Board ===== */}
        <AccordionItem value="clues" className="border-b-0">
          <AccordionTrigger className="py-1.5 text-xs hover:no-underline" style={{ color: "var(--color-text-dim)" }}>
            <span className="flex items-center gap-1.5">
              <span>🔍</span>
              <span className="font-semibold">证据板</span>
              <span className="opacity-50 ml-1">({discoveredClueData.length})</span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-xs">
            {discoveredClueData.length === 0 ? (
              <p style={{ color: "var(--color-text-dim)" }}>暂无线索</p>
            ) : (
              <div className="space-y-1">
                <AnimatePresence>
                  {discoveredClueData.map((clue) => {
                    const isNew = newClueIds.has(clue.id);
                    return (
                      <Tip key={clue.id} content={
                        <div>
                          {clue.description && <div className="mb-1">{clue.description}</div>}
                          {clue.location && <div style={{ color: "var(--color-text-dim)" }}>发现于：{locationName(clue.location)}</div>}
                        </div>
                      }>
                        <motion.div
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors hover:bg-[#1e1e2e]"
                          style={{
                            borderLeft: isNew ? "2px solid #27ae60" : "2px solid #d4a01730",
                            backgroundColor: isNew ? "rgba(39,174,96,0.1)" : undefined,
                            animation: isNew ? "clueGlow 1.5s ease-in-out" : undefined,
                          }}
                          onClick={() => onAction(`思考${clue.name}`)}
                        >
                          {isNew && <span className="text-[9px] font-bold" style={{ color: "#27ae60" }}>NEW</span>}
                          <span style={{ color: isNew ? "#27ae60" : "#d4a017", fontWeight: 500 }}>{clue.name}</span>
                          {clue.description && (
                            <span className="truncate ml-1" style={{ color: "var(--color-text-dim)", maxWidth: 120 }}>
                              {clue.description.slice(0, 25)}…
                            </span>
                          )}
                        </motion.div>
                      </Tip>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </AccordionContent>
        </AccordionItem>

        {/* ===== Inventory ===== */}
        <AccordionItem value="inventory" className="border-b-0">
          <AccordionTrigger className="py-1.5 text-xs hover:no-underline" style={{ color: "var(--color-text-dim)" }}>
            <span className="flex items-center gap-1.5">
              <span>🎒</span>
              <span className="font-semibold">背包</span>
              <span className="opacity-50 ml-1">({inventoryItemData.length})</span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-xs">
            {inventoryItemData.length === 0 ? (
              <p style={{ color: "var(--color-text-dim)" }}>空</p>
            ) : (
              <div className="space-y-1">
                {inventoryItemData.map((item) => {
                  const isNew = newItemIds.has(item.id) || newItemIds.has(item.name);
                  return (
                    <Tip key={item.id} content={item.description ? <div>{item.description}</div> : <div style={{ color: "var(--color-text-dim)" }}>无描述</div>}>
                      <motion.div
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors hover:bg-[#1e1e2e]"
                        style={{ backgroundColor: isNew ? "rgba(39,174,96,0.1)" : undefined }}
                        onClick={() => onAction(`使用${item.name}`)}
                      >
                        {isNew && <span className="text-[9px] font-bold" style={{ color: "#27ae60" }}>NEW</span>}
                        <span style={{ color: isNew ? "#27ae60" : "var(--color-text)" }}>📦 {item.name}</span>
                      </motion.div>
                    </Tip>
                  );
                })}
              </div>
            )}
          </AccordionContent>
        </AccordionItem>

        {/* ===== Environment ===== */}
        <AccordionItem value="environment" className="border-b-0">
          <AccordionTrigger className="py-1.5 text-xs hover:no-underline" style={{ color: "var(--color-text-dim)" }}>
            <span className="flex items-center gap-1.5">
              <span>🌍</span>
              <span className="font-semibold">环境状态</span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-xs">
            <div className="space-y-1" style={{ color: "var(--color-text-dim)" }}>
              {/* Power + Weather badges */}
              <div className="flex gap-2 mb-2">
                <span className="px-2 py-0.5 rounded text-[10px]"
                  style={{ backgroundColor: "rgba(192,57,43,0.15)", color: "#e74c3c", border: "1px solid rgba(192,57,43,0.3)" }}>
                  {gameState.powerStatus === "off" ? "⚡ 断电中" : "⚡ 通电"}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px]"
                  style={{ backgroundColor: "rgba(52,152,219,0.15)", color: "#3498db", border: "1px solid rgba(52,152,219,0.3)" }}>
                  {gameState.weatherStatus === "storm" ? "🌨 暴风雪" : "☀ 晴"}
                </span>
              </div>
              {envFacts.map((f: WorldFact) => {
                const icon = f.description.includes("停电") || f.description.includes("应急灯") ? "⚡"
                  : f.description.includes("暴风") || f.description.includes("风雪") ? "🌨"
                  : f.description.includes("温度") || f.description.includes("呼出") ? "🌡"
                  : "🔸";
                return (
                  <div key={f.id} className="flex gap-1.5 py-0.5 leading-relaxed">
                    <span className="shrink-0">{icon}</span>
                    <span>{f.description}</span>
                  </div>
                );
              })}
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* ===== Self Status ===== */}
        <AccordionItem value="self" className="border-b-0">
          <AccordionTrigger className="py-1.5 text-xs hover:no-underline" style={{ color: "var(--color-text-dim)" }}>
            <span className="flex items-center gap-1.5">
              <span>🧍</span>
              <span className="font-semibold">自身状态</span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-xs">
            {/* Skills */}
            <div className="mb-2">
              <div className="text-[10px] font-semibold mb-1.5" style={{ color: "var(--color-text-dim)" }}>技能</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                {Object.entries(gameState.skillLevels || {}).map(([skill, level]) => {
                  const desc = skillDesc(level as number);
                  return (
                    <div key={skill} className="flex items-center gap-1">
                      <span className="text-[10px]">{SKILL_ICONS[skill] || "•"}</span>
                      <span style={{ color: "var(--color-text-dim)" }}>{SKILL_NAMES[skill] || skill}</span>
                      <span className="ml-auto text-[10px] font-medium" style={{ color: desc.color }}>{desc.text}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            {/* Player state facts */}
            {playerFacts.length > 0 && (
              <div className="space-y-0.5 pt-1 border-t" style={{ borderColor: "#2a2a3e" }}>
                {playerFacts.map((f: WorldFact) => (
                  <div key={f.id} className="py-0.5" style={{ color: "var(--color-text-dim)" }}>• {f.description}</div>
                ))}
              </div>
            )}
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
