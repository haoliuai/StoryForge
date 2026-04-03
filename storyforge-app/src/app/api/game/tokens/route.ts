import { NextResponse } from "next/server";
import { getTokenTotals, getTokenLogs } from "@/lib/llm/token-tracker";

export async function GET() {
  return NextResponse.json({
    totals: getTokenTotals(),
    logs: getTokenLogs(),
  });
}
