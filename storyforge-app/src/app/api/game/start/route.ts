import { NextRequest, NextResponse } from "next/server";
import { loadScenario, findLocation, findCharacter } from "@/lib/scenario/loader";
import { initializeGameState } from "@/lib/store/game-store";
import { checkEvents, applyEventEffects } from "@/lib/engine/event-engine";
import { toDisplayState } from "@/lib/store/display-state";
import { resetTokenTracker, getTokenTotals } from "@/lib/llm/token-tracker";

export async function POST(req: NextRequest) {
  try {
    await req.json().catch(() => ({}));

    // Reset token tracker for new game
    resetTokenTracker();

    const scenario = loadScenario();
    const state = initializeGameState(scenario, "R01");
    const character = findCharacter(scenario, "R01");
    const location = findLocation(scenario, state.currentLocation);

    // Opening narration — fixed text, no LLM needed for consistent opening
    const openingText = `暴风雪在山间旅馆的窗外呼啸。电灯闪了两下，然后一切陷入黑暗。应急灯亮起，投下暗红色的光。\n\n你并不是因为暴风雪才「偶然」住进松雾旅舍的。作为一名调查记者，你追踪一条尘封多年的线索来到这里——这家旅馆很多年前似乎发生过一起被掩盖的事故。\n\n而现在，旅馆老板不见了。`;

    state.narrativeLog.push({
      turn: 1,
      type: "scene",
      text: openingText,
      timestamp: Date.now(),
    });

    // Private opening info
    const privateInfo = character?.secretBackground
      ? `${character.secretBackground}\n\n你的个人目标：${character.personalObjective}`
      : "";

    if (privateInfo) {
      state.narrativeLog.push({
        turn: 1,
        type: "private",
        text: privateInfo,
        timestamp: Date.now(),
      });
    }

    // Check turn-1 events
    const events = checkEvents(state, scenario);
    for (const event of events) {
      applyEventEffects(event, state, scenario);
      if (event.publicNarration) {
        state.narrativeLog.push({
          turn: 1,
          type: "event",
          text: event.publicNarration,
          timestamp: Date.now(),
        });
      }
    }

    // Location hint with interactive context
    const npcsHere = scenario.npcs.filter((n) => n.location === state.currentLocation);
    const npcHint = npcsHere.length > 0
      ? `这里有${npcsHere.map((n) => n.name).join("和")}。`
      : "";
    const areaHint = location?.searchableAreas
      ? `你可以搜索：${location.searchableAreas.map((a) => a.name).join("、")}。`
      : "";

    state.narrativeLog.push({
      turn: 1,
      type: "scene",
      text: `你现在在${location?.name || "大厅"}。${npcHint}${areaHint}`,
      timestamp: Date.now(),
    });

    return NextResponse.json({
      gameState: toDisplayState(state, scenario),
      narration: openingText,
      privateInfo,
      tokenUsage: getTokenTotals(),
    });
  } catch (error) {
    console.error("Failed to start game:", error);
    return NextResponse.json({ error: "Failed to start game" }, { status: 500 });
  }
}
