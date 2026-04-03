import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const { provider, model, apiKey, baseUrl } = await req.json();

    switch (provider) {
      case "openai":
        return await checkOpenAI(apiKey, baseUrl, model);
      case "anthropic":
        return await checkAnthropic(apiKey, baseUrl, model);
      case "ollama":
        return await checkOllama(baseUrl, model);
      case "gemini":
        return await checkGemini(apiKey, model);
      case "none":
        return NextResponse.json({ ok: true, message: "无 LLM 模式，使用原始文本" });
      default:
        return NextResponse.json({ ok: false, message: "未知的 provider" });
    }
  } catch {
    return NextResponse.json({ ok: false, message: "检测请求失败" });
  }
}

async function checkOpenAI(apiKey: string, baseUrl: string, model: string) {
  if (!apiKey) return NextResponse.json({ ok: false, message: "请填入 API Key" });

  try {
    const url = `${baseUrl || "https://api.openai.com/v1"}/models`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const err = await res.text().catch(() => "");
      if (res.status === 401) return NextResponse.json({ ok: false, message: "API Key 无效" });
      return NextResponse.json({ ok: false, message: `OpenAI 返回 ${res.status}: ${err.slice(0, 100)}` });
    }

    return NextResponse.json({ ok: true, message: `已连接 OpenAI，使用模型 ${model}` });
  } catch {
    return NextResponse.json({ ok: false, message: "无法连接 OpenAI API" });
  }
}

async function checkAnthropic(apiKey: string, baseUrl: string, model: string) {
  if (!apiKey) return NextResponse.json({ ok: false, message: "请填入 API Key" });

  try {
    // Anthropic doesn't have a lightweight /models endpoint, so we send a minimal message
    const url = `${baseUrl || "https://api.anthropic.com"}/v1/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: model || "claude-sonnet-4-20250514",
        max_tokens: 1,
        messages: [{ role: "user", content: "hi" }],
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      if (res.status === 401) return NextResponse.json({ ok: false, message: "API Key 无效" });
      if (res.status === 404) return NextResponse.json({ ok: false, message: `模型 ${model} 不存在` });
      return NextResponse.json({ ok: false, message: `Anthropic 返回 ${res.status}` });
    }

    return NextResponse.json({ ok: true, message: `已连接 Anthropic，使用模型 ${model}` });
  } catch {
    return NextResponse.json({ ok: false, message: "无法连接 Anthropic API" });
  }
}

async function checkGemini(apiKey: string, model: string) {
  if (!apiKey) return NextResponse.json({ ok: false, message: "请填入 API Key" });

  try {
    const m = model || "gemini-2.5-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${m}?key=${apiKey}`,
      { signal: AbortSignal.timeout(8000) }
    );

    if (!res.ok) {
      if (res.status === 400 || res.status === 403) return NextResponse.json({ ok: false, message: "API Key 无效" });
      if (res.status === 404) return NextResponse.json({ ok: false, message: `模型 ${m} 不存在` });
      return NextResponse.json({ ok: false, message: `Gemini 返回 ${res.status}` });
    }

    return NextResponse.json({ ok: true, message: `已连接 Gemini，使用模型 ${m}` });
  } catch {
    return NextResponse.json({ ok: false, message: "无法连接 Gemini API" });
  }
}

async function checkOllama(baseUrl: string, model: string) {
  try {
    const url = `${baseUrl || "http://localhost:11434"}/api/tags`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });

    if (!res.ok) {
      return NextResponse.json({ ok: false, message: "Ollama 服务未响应" });
    }

    const data = await res.json();
    const models = (data.models || []).map((m: { name: string }) => m.name);

    if (model && !models.some((m: string) => m === model || m.startsWith(model))) {
      return NextResponse.json({ ok: false, message: `模型 ${model} 未安装。可用：${models.join(", ")}` });
    }

    return NextResponse.json({ ok: true, message: `Ollama 已连接，使用模型 ${model}` });
  } catch {
    return NextResponse.json({ ok: false, message: "无法连接 Ollama（确认 ollama serve 正在运行）" });
  }
}
