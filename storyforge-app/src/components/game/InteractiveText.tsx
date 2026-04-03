"use client";

import { useState, useCallback, useMemo } from "react";
import ActionPopover from "./ActionPopover";

export interface KeywordEntry {
  text: string;
  aliases: string[];
  type: "npc" | "location" | "area" | "item" | "decoy";
  actions: { icon: string; label: string; input: string }[];
}

interface Props {
  text: string;
  keywords: KeywordEntry[];
  onAction: (input: string) => void;
}

interface Segment {
  text: string;
  keyword?: KeywordEntry;
}

const KW_COLORS: Record<string, string> = {
  npc: "#e67e22",
  location: "#27ae60",
  area: "#2ed8c4",
  item: "#f1c40f",
  decoy: "#2ed8c4",
};

export default function InteractiveText({ text, keywords, onAction }: Props) {
  const [popover, setPopover] = useState<{
    keyword: KeywordEntry;
    position: { x: number; y: number };
  } | null>(null);

  // Words too generic to highlight on their own — they appear everywhere in narrative
  const EXCLUDED_ALIASES = new Set(["旅馆", "旅舍", "老板", "大厅", "前台", "门"]);

  // Build flat list of (alias, keywordEntry) sorted by alias length desc
  const aliasMap = useMemo(() => {
    const pairs: { alias: string; entry: KeywordEntry }[] = [];
    for (const kw of keywords) {
      for (const alias of kw.aliases) {
        // Skip aliases that are too short (< 2 chars) or too generic
        if (alias.length < 2 || EXCLUDED_ALIASES.has(alias)) continue;
        pairs.push({ alias, entry: kw });
      }
    }
    pairs.sort((a, b) => b.alias.length - a.alias.length);
    return pairs;
  }, [keywords]);

  // Split text into segments
  const segments = useMemo(() => {
    if (aliasMap.length === 0) return [{ text }];

    const result: Segment[] = [];
    const matched = new Array(text.length).fill(false);

    // Mark matched regions (longest first)
    const matches: { start: number; end: number; entry: KeywordEntry }[] = [];

    for (const { alias, entry } of aliasMap) {
      let searchFrom = 0;
      while (searchFrom < text.length) {
        const idx = text.indexOf(alias, searchFrom);
        if (idx === -1) break;
        const end = idx + alias.length;

        // Check no overlap with existing matches
        let overlaps = false;
        for (let i = idx; i < end; i++) {
          if (matched[i]) { overlaps = true; break; }
        }

        if (!overlaps) {
          matches.push({ start: idx, end, entry });
          for (let i = idx; i < end; i++) matched[i] = true;
        }

        searchFrom = idx + 1;
      }
    }

    // Sort matches by position
    matches.sort((a, b) => a.start - b.start);

    // Build segments
    let cursor = 0;
    for (const m of matches) {
      if (cursor < m.start) {
        result.push({ text: text.slice(cursor, m.start) });
      }
      result.push({ text: text.slice(m.start, m.end), keyword: m.entry });
      cursor = m.end;
    }
    if (cursor < text.length) {
      result.push({ text: text.slice(cursor) });
    }

    return result;
  }, [text, aliasMap]);

  const handleKeywordClick = useCallback(
    (e: React.MouseEvent, keyword: KeywordEntry) => {
      e.stopPropagation();
      setPopover({
        keyword,
        position: { x: e.clientX, y: e.clientY },
      });
    },
    []
  );

  const handlePopoverSelect = useCallback(
    (input: string) => {
      setPopover(null);
      onAction(input);
    },
    [onAction]
  );

  const handlePopoverClose = useCallback(() => {
    setPopover(null);
  }, []);

  return (
    <span>
      {segments.map((seg, i) =>
        seg.keyword ? (
          <span
            key={i}
            className="kw-highlight cursor-pointer"
            style={{ color: KW_COLORS[seg.keyword.type] || "inherit" }}
            onClick={(e) => handleKeywordClick(e, seg.keyword!)}
          >
            {seg.text}
          </span>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
      {popover && (
        <ActionPopover
          keyword={popover.keyword}
          position={popover.position}
          onSelect={handlePopoverSelect}
          onClose={handlePopoverClose}
        />
      )}
    </span>
  );
}
