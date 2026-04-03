"use client";

import type { GameState } from "@/lib/types/game-state";

interface CharacterPanelProps {
  gameState: GameState;
  onItemClick?: (input: string) => void;
}

const SKILL_NAMES: Record<string, string> = {
  perception: "感知",
  persuasion: "说服",
  courage: "胆量",
  technical: "技术",
  stealth: "隐匿",
  observation: "感知",
};

const SKILL_ICONS: Record<string, string> = {
  perception: "👁",
  persuasion: "💬",
  courage: "🔥",
  technical: "🔧",
  stealth: "🤫",
  observation: "👁",
};


export default function CharacterPanel({ gameState, onItemClick }: CharacterPanelProps) {
  const maxLevel = 5;
  const xpPerLevel = 3;

  return (
    <div className="space-y-4">
      {/* Skills */}
      <div>
        <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-text-dim)" }}>属性</h3>
        <div className="space-y-1.5">
          {Object.entries(gameState.skillLevels || {}).map(([skill, level]) => {
            const xp = gameState.skillExperience?.[skill] || 0;
            const name = SKILL_NAMES[skill] || skill;
            const icon = SKILL_ICONS[skill] || "⚡";
            const xpPercent = (xp / xpPerLevel) * 100;

            return (
              <div key={skill} className="flex items-center gap-2">
                <span className="text-xs w-4 text-center">{icon}</span>
                <span className="text-xs w-8" style={{ color: "var(--color-text-dim)" }}>{name}</span>
                <div className="flex-1 flex items-center gap-1">
                  {/* Level dots */}
                  {Array.from({ length: maxLevel }).map((_, i) => (
                    <div
                      key={i}
                      className="w-3 h-3 rounded-full border"
                      style={{
                        backgroundColor: i < level ? "var(--color-warning)" : "transparent",
                        borderColor: i < level ? "var(--color-warning)" : "var(--color-surface-light)",
                      }}
                    />
                  ))}
                  {/* XP bar (tiny) */}
                  {level < maxLevel && (
                    <div
                      className="w-8 h-1.5 rounded-full ml-1"
                      style={{ backgroundColor: "var(--color-surface-light)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${xpPercent}%`, backgroundColor: "var(--color-text-dim)" }}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Equipment */}
      <div>
        <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-text-dim)" }}>背包</h3>
        {(gameState.inventory || []).length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-text-dim)" }}>空</p>
        ) : (
          <div className="space-y-1">
            {gameState.inventory.map((item, i) => (
              <div
                key={i}
                className="text-xs px-2 py-1 rounded cursor-pointer transition-colors"
                style={{ backgroundColor: "var(--color-surface-light)" }}
                onClick={() => onItemClick?.(`使用${item}`)}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "#2a2a3e";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "var(--color-surface-light)";
                }}
              >
                {item}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Thought Cabinet */}
      {gameState.thoughtCabinet && (gameState.thoughtCabinet.availableThoughts.length > 0 || gameState.thoughtCabinet.slots.length > 0) && (
        <div>
          <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-text-dim)" }}>
            💭 思维阁 ({gameState.thoughtCabinet.slots.filter((s) => s.status === "internalizing").length}/{gameState.thoughtCabinet.maxSlots})
          </h3>
          <div className="space-y-1">
            {/* Internalizing thoughts */}
            {gameState.thoughtCabinet.slots
              .filter((s) => s.status === "internalizing")
              .map((slot, i) => (
                <div
                  key={`int-${i}`}
                  className="text-xs px-2 py-1.5 rounded"
                  style={{ backgroundColor: "var(--color-surface-light)", borderLeft: "2px solid #e67e22" }}
                >
                  <div className="flex items-center gap-1">
                    <span className="animate-pulse">⏳</span>
                    <span style={{ color: "#e67e22" }}>{slot.thoughtId}</span>
                  </div>
                  <span className="text-xs" style={{ color: "var(--color-text-dim)" }}>内化中…</span>
                </div>
              ))}

            {/* Completed thoughts */}
            {gameState.thoughtCabinet.slots
              .filter((s) => s.status === "complete")
              .map((slot, i) => (
                <div
                  key={`done-${i}`}
                  className="text-xs px-2 py-1 rounded"
                  style={{ backgroundColor: "var(--color-surface-light)", borderLeft: "2px solid #27ae60" }}
                >
                  <span style={{ color: "#27ae60" }}>✓ {slot.thoughtId}</span>
                </div>
              ))}

            {/* Available but not yet internalized */}
            {gameState.thoughtCabinet.availableThoughts
              .filter((id) => !gameState.thoughtCabinet!.slots.some((s) => s.thoughtId === id))
              .map((thoughtId, i) => (
                <div
                  key={`avail-${i}`}
                  className="text-xs px-2 py-1.5 rounded cursor-pointer transition-colors"
                  style={{ backgroundColor: "var(--color-surface-light)", borderLeft: "2px dashed var(--color-text-dim)" }}
                  onClick={() => onItemClick?.(`思考${thoughtId}`)}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.backgroundColor = "#2a2a3e";
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.backgroundColor = "var(--color-surface-light)";
                  }}
                >
                  <span style={{ color: "var(--color-text)" }}>💭 {thoughtId}</span>
                  <span className="block" style={{ color: "var(--color-text-dim)" }}>点击内化</span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Failed Checks (DE retry system) */}
      {(gameState.failedChecks || []).length > 0 && (
        <div>
          <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-text-dim)" }}>
            失败检定 ({gameState.failedChecks.length})
          </h3>
          <div className="space-y-1">
            {gameState.failedChecks.map((fc, i) => {
              const skillLevel = gameState.skillLevels?.[fc.skill] || 0;
              const canRetry = skillLevel >= fc.currentDifficulty;
              const icon = SKILL_ICONS[fc.skill] || "🎲";
              const name = SKILL_NAMES[fc.skill] || fc.skill;
              return (
                <div
                  key={i}
                  className="text-xs px-2 py-1.5 rounded cursor-pointer transition-colors"
                  style={{
                    backgroundColor: "var(--color-surface-light)",
                    borderLeft: `2px solid ${canRetry ? "#27ae60" : "#c0392b"}`,
                  }}
                  onClick={() => onItemClick?.(fc.description)}
                  title={canRetry ? "点击重试这个检定" : `需要 ${name} Lv.${fc.currentDifficulty}，当前 Lv.${skillLevel}`}
                >
                  <div className="flex items-center gap-1">
                    <span>{icon}</span>
                    <span style={{ color: "var(--color-text-dim)" }}>{fc.description}</span>
                  </div>
                  <div className="flex items-center gap-1 mt-0.5" style={{ color: "var(--color-text-dim)" }}>
                    <span>{name} Lv.{skillLevel}/{fc.currentDifficulty}</span>
                    {fc.currentDifficulty < fc.originalDifficulty && (
                      <span style={{ color: "#27ae60" }}>↓{fc.originalDifficulty - fc.currentDifficulty}</span>
                    )}
                    {canRetry && <span style={{ color: "#27ae60", marginLeft: "auto" }}>可重试!</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clues */}
      <div>
        <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-text-dim)" }}>
          已发现线索 ({(gameState.discoveredClues || []).length})
        </h3>
        {(gameState.discoveredClues || []).length === 0 ? (
          <p className="text-xs" style={{ color: "var(--color-text-dim)" }}>暂无</p>
        ) : (
          <div className="space-y-1">
            {gameState.discoveredClues.map((clue, i) => (
              <div
                key={i}
                className="text-xs px-2 py-1 rounded border-l-2"
                style={{ backgroundColor: "var(--color-surface-light)", borderLeftColor: "var(--color-private)" }}
              >
                {clue}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
