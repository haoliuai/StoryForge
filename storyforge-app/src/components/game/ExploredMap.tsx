"use client";

import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { GameState } from "@/lib/types/game-state";

interface LocationData {
  id: string;
  name: string;
  description: string;
  connectedTo: string[];
  mapPosition: { x: number; y: number };
  floor: string;
  requiredFlags?: string[];
  searchableAreas?: { id: string; name: string }[];
}

interface NPCData {
  id: string;
  name: string;
  location: string;
  emotionalState: string;
}

interface ExploredMapProps {
  locations: LocationData[];
  npcs: NPCData[];
  gameState: GameState;
  onLocationClick?: (locationName: string) => void;
}

const FLOOR_LABELS: Record<string, string> = { "1F": "一层", "2F": "二层", "B1": "地下" };

const NPC_COLORS: Record<string, string> = {
  NPC01: "#e67e22", // 老张 — 橙
  NPC02: "#e74c3c", // 陈慧 — 红
  NPC03: "#3498db", // 林小月 — 蓝
  NPC04: "#95a5a6", // 赵明 — 灰
};

function getNpcShortName(name: string): string {
  // "厨师老张" → "张", "老板娘陈慧" → "慧", "林小月" → "月"
  const last = name[name.length - 1];
  return last;
}

export default function ExploredMap({ locations, npcs, gameState, onLocationClick }: ExploredMapProps) {
  const [hoveredLocation, setHoveredLocation] = useState<string | null>(null);

  const visited = new Set(gameState.visitedLocations);
  const current = gameState.currentLocation;

  const visibleLocations = useMemo(() => {
    const vis = new Set<string>();
    for (const locId of visited) {
      vis.add(locId);
      const loc = locations.find((l) => l.id === locId);
      if (loc) loc.connectedTo.forEach((c) => vis.add(c));
    }
    return vis;
  }, [visited, locations]);

  function isLocked(loc: LocationData): boolean {
    if (!loc.requiredFlags) return false;
    return loc.requiredFlags.some((f) => !gameState.globalFlags[f]);
  }

  function getStatus(loc: LocationData): "current" | "visited" | "known" | "locked" {
    if (loc.id === current) return "current";
    if (visited.has(loc.id)) return "visited";
    if (isLocked(loc)) return "locked";
    return "known";
  }

  function getNPCsAt(locId: string): NPCData[] {
    return npcs.filter((n) => {
      const tracked = gameState.npcLocations?.[n.id];
      return (tracked || n.location) === locId;
    });
  }

  const svgW = 420;
  const svgH = 500;

  const hoveredLoc = hoveredLocation ? locations.find((l) => l.id === hoveredLocation) : null;

  return (
    <div className="relative select-none" style={{ width: "100%" }}>
      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full" style={{ maxHeight: "360px" }}>
        <defs>
          {/* Ambient glow filter */}
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* Stronger glow for current */}
          <filter id="glowStrong" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* Fog gradient for unknown areas */}
          <radialGradient id="fogGrad">
            <stop offset="0%" stopColor="#0a0a0f" stopOpacity="0" />
            <stop offset="100%" stopColor="#0a0a0f" stopOpacity="0.85" />
          </radialGradient>
          {/* Connection gradient */}
          <linearGradient id="connWalked" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#d4a017" stopOpacity="0.8" />
            <stop offset="50%" stopColor="#d4a017" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#d4a017" stopOpacity="0.8" />
          </linearGradient>
        </defs>

        {/* === Floor Regions === */}
        {["2F", "1F", "B1"].map((floor) => {
          const floorLocs = locations.filter((l) => l.floor === floor && visibleLocations.has(l.id));
          if (floorLocs.length === 0) return null;
          const ys = floorLocs.map((l) => l.mapPosition.y);
          const xs = floorLocs.map((l) => l.mapPosition.x);
          const minY = Math.min(...ys) - 40;
          const maxY = Math.max(...ys) + 40;
          const minX = Math.min(...xs) - 70;
          const maxX = Math.max(...xs) + 70;
          return (
            <g key={floor}>
              {/* Floor region */}
              <rect
                x={minX} y={minY}
                width={maxX - minX} height={maxY - minY}
                rx={12}
                fill="none"
                stroke="#252540"
                strokeWidth={1}
                strokeDasharray="6 4"
                opacity={0.5}
              />
              {/* Floor label */}
              <text
                x={minX + 8} y={minY + 14}
                fontSize={9} fill="#3a3a5a"
                fontFamily="monospace" letterSpacing="2"
              >
                {FLOOR_LABELS[floor]}
              </text>
            </g>
          );
        })}

        {/* === Connections === */}
        {locations
          .filter((loc) => visibleLocations.has(loc.id))
          .map((loc) =>
            loc.connectedTo
              .filter((connId) => visibleLocations.has(connId))
              .map((connId) => {
                const conn = locations.find((l) => l.id === connId);
                if (!conn || loc.id > connId) return null;

                const walked = visited.has(loc.id) && visited.has(connId);
                const locked = isLocked(loc) || isLocked(conn);

                return (
                  <g key={`${loc.id}-${connId}`}>
                    {/* Shadow line */}
                    {walked && (
                      <line
                        x1={loc.mapPosition.x} y1={loc.mapPosition.y}
                        x2={conn.mapPosition.x} y2={conn.mapPosition.y}
                        stroke="#d4a017" strokeWidth={4} opacity={0.08}
                        filter="url(#glow)"
                      />
                    )}
                    {/* Main line */}
                    <line
                      x1={loc.mapPosition.x} y1={loc.mapPosition.y}
                      x2={conn.mapPosition.x} y2={conn.mapPosition.y}
                      stroke={walked ? "#d4a017" : "#2a2a44"}
                      strokeWidth={walked ? 1.5 : 0.8}
                      strokeDasharray={walked ? "none" : "3 5"}
                      opacity={locked ? 0.2 : walked ? 0.6 : 0.35}
                    />
                    {/* Animated dot on walked paths */}
                    {walked && !locked && (
                      <circle r={1.5} fill="#d4a017" opacity={0.6}>
                        <animateMotion
                          dur={`${3 + Math.random() * 2}s`}
                          repeatCount="indefinite"
                          path={`M${loc.mapPosition.x},${loc.mapPosition.y} L${conn.mapPosition.x},${conn.mapPosition.y}`}
                        />
                      </circle>
                    )}
                  </g>
                );
              })
          )}

        {/* === Location Nodes === */}
        {locations
          .filter((loc) => visibleLocations.has(loc.id))
          .map((loc) => {
            const status = getStatus(loc);
            const npcsHere = getNPCsAt(loc.id);
            const cx = loc.mapPosition.x;
            const cy = loc.mapPosition.y;
            const w = 100;
            const h = 28;
            const isHovered = hoveredLocation === loc.id;
            const isClickable = visited.has(loc.id) || loc.id === current;

            // Status-driven colors
            const colors = {
              current: { bg: "#2a1215", border: "#c0392b", text: "#f0e0e0", glow: "#c0392b" },
              visited: { bg: "#1a1a28", border: "#555570", text: "#c0c0d0", glow: "none" },
              known: { bg: "#12121e", border: "#2a2a44", text: "#4a4a6a", glow: "none" },
              locked: { bg: "#12121e", border: "#2a2a44", text: "#3a3a5a", glow: "none" },
            }[status];

            return (
              <g
                key={loc.id}
                style={{ cursor: isClickable ? "pointer" : "default" }}
                onMouseEnter={() => { if (isClickable) setHoveredLocation(loc.id); }}
                onMouseLeave={() => setHoveredLocation(null)}
                onClick={() => {
                  if (!onLocationClick) return;
                  if (loc.id === current) onLocationClick(`观察${loc.name}`);
                  else if (isClickable || !isLocked(loc)) onLocationClick(`去${loc.name}`);
                }}
              >
                {/* Current location pulse rings */}
                {status === "current" && (
                  <>
                    <rect
                      x={cx - w / 2 - 4} y={cy - h / 2 - 4}
                      width={w + 8} height={h + 8}
                      rx={10} fill="none"
                      stroke="#c0392b" strokeWidth={1}
                    >
                      <animate attributeName="opacity" values="0.6;0.15;0.6" dur="2.5s" repeatCount="indefinite" />
                      <animate attributeName="stroke-width" values="1;2;1" dur="2.5s" repeatCount="indefinite" />
                    </rect>
                    <rect
                      x={cx - w / 2 - 8} y={cy - h / 2 - 8}
                      width={w + 16} height={h + 16}
                      rx={12} fill="none"
                      stroke="#c0392b" strokeWidth={0.5}
                    >
                      <animate attributeName="opacity" values="0.3;0.05;0.3" dur="3s" repeatCount="indefinite" />
                    </rect>
                  </>
                )}

                {/* Hover highlight */}
                {isHovered && isClickable && (
                  <rect
                    x={cx - w / 2 - 2} y={cy - h / 2 - 2}
                    width={w + 4} height={h + 4}
                    rx={8} fill="none"
                    stroke={status === "current" ? "#c0392b" : "#d4a017"}
                    strokeWidth={1} opacity={0.4}
                  />
                )}

                {/* Room shape */}
                <rect
                  x={cx - w / 2} y={cy - h / 2}
                  width={w} height={h}
                  rx={6}
                  fill={colors.bg}
                  stroke={isHovered ? "#888" : colors.border}
                  strokeWidth={status === "current" ? 1.5 : 0.8}
                  filter={status === "current" ? "url(#glow)" : undefined}
                />

                {/* Inner subtle gradient shine */}
                {(status === "current" || status === "visited") && (
                  <rect
                    x={cx - w / 2 + 1} y={cy - h / 2 + 1}
                    width={w - 2} height={h / 2 - 1}
                    rx={5}
                    fill="white" opacity={0.03}
                  />
                )}

                {/* Location name */}
                <text
                  x={cx} y={cy + 1}
                  textAnchor="middle" dominantBaseline="middle"
                  fontSize={status === "current" ? 11 : 10.5}
                  fill={colors.text}
                  fontFamily="'Noto Serif SC', Georgia, serif"
                  fontWeight={status === "current" ? 600 : 400}
                >
                  {status === "known" && !visited.has(loc.id)
                    ? "？？？"
                    : loc.name.split("/")[0]}
                </text>

                {/* Lock icon */}
                {status === "locked" && (
                  <text x={cx + w / 2 - 12} y={cy + 1} fontSize={10} textAnchor="middle" dominantBaseline="middle" opacity={0.5}>
                    🔒
                  </text>
                )}

                {/* NPC dots below node */}
                {npcsHere.length > 0 && visited.has(loc.id) && (
                  <g>
                    {npcsHere.map((npc, i) => {
                      const dotX = cx - ((npcsHere.length - 1) * 12) / 2 + i * 12;
                      const dotY = cy + h / 2 + 10;
                      const color = NPC_COLORS[npc.id] || "#888";
                      return (
                        <g key={npc.id}>
                          {/* Dot glow */}
                          <circle cx={dotX} cy={dotY} r={6} fill={color} opacity={0.15} filter="url(#glow)" />
                          {/* Dot */}
                          <circle cx={dotX} cy={dotY} r={6} fill={color} opacity={0.85} stroke="#0a0a0f" strokeWidth={1.5} />
                          {/* Initial */}
                          <text
                            x={dotX} y={dotY + 0.5}
                            textAnchor="middle" dominantBaseline="middle"
                            fontSize={7.5} fill="#fff" fontWeight={700}
                            fontFamily="sans-serif"
                          >
                            {getNpcShortName(npc.name)}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}
              </g>
            );
          })}
      </svg>

      {/* === Tooltip === */}
      <AnimatePresence>
        {hoveredLoc && hoveredLocation && (visited.has(hoveredLocation) || hoveredLocation === current) && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.15 }}
            className="absolute z-20 rounded-lg p-3 text-xs border shadow-xl"
            style={{
              backgroundColor: "#14141f",
              borderColor: "#2a2a3e",
              left: `${Math.min(hoveredLoc.mapPosition.x / svgW * 100, 55)}%`,
              top: `${hoveredLoc.mapPosition.y / svgH * 100 + 6}%`,
              maxWidth: "220px",
              pointerEvents: "none",
              backdropFilter: "blur(8px)",
            }}
          >
            <div className="font-semibold mb-1.5" style={{ color: "#e0e0e8", fontSize: "11px" }}>
              {hoveredLoc.name}
            </div>
            <div className="mb-2 leading-relaxed" style={{ color: "#6a6a8a", fontSize: "10px" }}>
              {hoveredLoc.description.slice(0, 80)}...
            </div>

            {getNPCsAt(hoveredLocation).length > 0 && (
              <div className="mb-1.5 flex gap-1.5 flex-wrap">
                {getNPCsAt(hoveredLocation).map((n) => (
                  <span
                    key={n.id}
                    className="px-1.5 py-0.5 rounded text-[9px]"
                    style={{
                      backgroundColor: `${NPC_COLORS[n.id] || "#888"}20`,
                      color: NPC_COLORS[n.id] || "#888",
                      border: `1px solid ${NPC_COLORS[n.id] || "#888"}40`,
                    }}
                  >
                    {n.name.split(/[/（]/)[0]}
                  </span>
                ))}
              </div>
            )}

            {hoveredLoc.searchableAreas && hoveredLoc.searchableAreas.length > 0 && (
              <div style={{ color: "#4a4a6a", fontSize: "9px" }}>
                可搜索：{hoveredLoc.searchableAreas.map((a) => a.name).join("、")}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
