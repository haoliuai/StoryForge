import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const baseUrl = req.nextUrl.searchParams.get("baseUrl") || "http://localhost:11434";

  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, models: [], error: `Ollama returned ${res.status}` });
    }

    const data = await res.json();
    const models = (data.models || []).map((m: { name: string; size: number }) => ({
      name: m.name,
      size: formatSize(m.size),
    }));

    return NextResponse.json({ ok: true, models });
  } catch {
    return NextResponse.json({ ok: false, models: [], error: "Cannot connect to Ollama" });
  }
}

function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(0)} MB`;
  return `${bytes} B`;
}
