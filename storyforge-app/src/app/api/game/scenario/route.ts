import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario/loader";

export async function GET() {
  try {
    const scenario = loadScenario();
    return NextResponse.json({
      locations: scenario.locations,
      npcs: scenario.npcs.map((n) => ({
        id: n.id,
        name: n.name,
        location: n.location,
        emotionalState: n.emotionalState || "",
      })),
      clues: scenario.clues.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        location: c.location,
        discoveryMethod: c.discoveryMethod,
      })),
      items: scenario.items.map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description,
      })),
    });
  } catch {
    return NextResponse.json({ locations: [], npcs: [] });
  }
}
