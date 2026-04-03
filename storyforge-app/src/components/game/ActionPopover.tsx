"use client";

import { useEffect, useRef } from "react";
import type { KeywordEntry } from "./InteractiveText";

interface Props {
  keyword: KeywordEntry;
  position: { x: number; y: number };
  onSelect: (input: string) => void;
  onClose: () => void;
}

export default function ActionPopover({ keyword, position, onSelect, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="rounded-lg shadow-lg py-1 min-w-[120px]"
      style={{
        position: "fixed",
        left: position.x,
        top: position.y + 8,
        zIndex: 1000,
        backgroundColor: "#1a1a2e",
        border: "1px solid #2a2a3e",
      }}
    >
      <div
        className="px-3 py-1.5 text-xs font-semibold border-b"
        style={{ color: "var(--color-text-dim)", borderColor: "#2a2a3e" }}
      >
        {keyword.text}
      </div>
      {keyword.actions.map((action, i) => (
        <button
          key={i}
          className="w-full text-left px-3 py-2 text-xs flex items-center gap-2 cursor-pointer transition-colors"
          style={{ color: "var(--color-text)" }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.backgroundColor = "var(--color-surface-light)";
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(action.input);
          }}
        >
          <span>{action.icon}</span>
          <span>{action.label}</span>
        </button>
      ))}
    </div>
  );
}
