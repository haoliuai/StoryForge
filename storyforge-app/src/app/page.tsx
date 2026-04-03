"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import type { LLMConfig } from "@/lib/types/llm";

interface OllamaModel {
  name: string;
  size: string;
}

interface CheckResult {
  ok: boolean;
  message: string;
}

export default function LandingPage() {
  const router = useRouter();
  const [llmConfig, setLlmConfig] = useState<LLMConfig>({
    provider: "none",
    model: "",
    apiKey: "",
    baseUrl: "",
  });
  const configLoaded = useRef(false);

  // Load from localStorage after mount (avoids SSR hydration mismatch)
  useEffect(() => {
    try {
      const saved = localStorage.getItem("storyforge_llm_config");
      if (saved) setLlmConfig(JSON.parse(saved) as LLMConfig);
    } catch {}
    configLoaded.current = true;
  }, []);

  // Persist to localStorage (only after initial load to avoid overwriting saved config)
  useEffect(() => {
    if (!configLoaded.current) return;
    try {
      localStorage.setItem("storyforge_llm_config", JSON.stringify(llmConfig));
    } catch {}
  }, [llmConfig]);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [ollamaModels, setOllamaModels] = useState<OllamaModel[]>([]);
  const [ollamaLoading, setOllamaLoading] = useState(false);

  const providerDefaults: Record<string, { model: string; baseUrl: string }> = {
    openai: { model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" },
    anthropic: { model: "claude-sonnet-4-20250514", baseUrl: "https://api.anthropic.com" },
    gemini: { model: "gemini-2.5-flash", baseUrl: "" },
    ollama: { model: "", baseUrl: "http://localhost:11434" },
    none: { model: "", baseUrl: "" },
  };

  // Auto-detect Ollama models when provider is ollama
  const fetchOllamaModels = useCallback(async (baseUrl: string) => {
    setOllamaLoading(true);
    setOllamaModels([]);
    try {
      const res = await fetch(`/api/llm/ollama-models?baseUrl=${encodeURIComponent(baseUrl)}`);
      const data = await res.json();
      if (data.ok && data.models.length > 0) {
        setOllamaModels(data.models);
        // Auto-select first model
        setLlmConfig((prev) => ({ ...prev, model: data.models[0].name }));
      }
    } catch { /* ignore */ }
    setOllamaLoading(false);
  }, []);

  function handleProviderChange(provider: LLMConfig["provider"]) {
    const defaults = providerDefaults[provider];
    setLlmConfig((prev) => ({ ...prev, provider, model: defaults.model, baseUrl: defaults.baseUrl }));
    setCheckResult(null);
    setOllamaModels([]);

    if (provider === "ollama") {
      fetchOllamaModels(defaults.baseUrl);
    }
  }

  // Auto-check connection when config changes meaningfully
  const runCheck = useCallback(async (config: LLMConfig) => {
    if (config.provider === "none") {
      setCheckResult({ ok: true, message: "无 LLM 模式，使用原始文本" });
      return;
    }

    // Don't check if missing required fields
    if ((config.provider === "openai" || config.provider === "anthropic" || config.provider === "gemini") && !config.apiKey) {
      setCheckResult(null);
      return;
    }
    if (config.provider === "ollama" && !config.model) {
      setCheckResult(null);
      return;
    }

    setChecking(true);
    try {
      const res = await fetch("/api/llm/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = await res.json();
      setCheckResult(data);
    } catch {
      setCheckResult({ ok: false, message: "检测失败" });
    }
    setChecking(false);
  }, []);

  // Debounced check
  useEffect(() => {
    const timer = setTimeout(() => runCheck(llmConfig), 800);
    return () => clearTimeout(timer);
  }, [llmConfig.provider, llmConfig.model, llmConfig.apiKey, llmConfig.baseUrl, runCheck]);

  const startingMessages = [
    "正在铺设暴风雪...",
    "通知旅馆老板失踪...",
    "检查备用发电机...",
    "给应急灯充电...",
    "在前台摆好登记簿...",
    "叮嘱厨师表演紧张...",
    "往窗外倒雪...",
    "把总钥匙藏好...",
    "调暗走廊灯光...",
    "确认地下室够阴森...",
    "AI 叙述者正在酝酿措辞...",
    "给每个角落添加诡异气氛...",
    "测试壁炉是否够暗...",
  ];

  useEffect(() => {
    if (!loading) return;
    let idx = 0;
    setLoadingMessage(startingMessages[0]);
    const interval = setInterval(() => {
      idx = (idx + 1) % startingMessages.length;
      setLoadingMessage(startingMessages[idx]);
    }, 2500);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  async function handleStart() {
    setLoading(true);
    try {
      localStorage.setItem("storyforge_llm_config", JSON.stringify(llmConfig));
      const res = await fetch("/api/game/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llmConfig }),
      });
      if (!res.ok) throw new Error("Failed to start game");
      const data = await res.json();
      localStorage.setItem("storyforge_game_data", JSON.stringify(data));
      router.push("/game");
    } catch {
      alert("启动游戏失败，请检查配置");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4">
      {/* Title */}
      <div className="text-center mb-12">
        <h1 className="text-5xl font-bold tracking-wider mb-2" style={{ color: "var(--color-accent)", fontFamily: "'Noto Serif SC', Georgia, serif" }}>
          StoryForge
        </h1>
        <p className="text-sm mb-4" style={{ color: "var(--color-text-dim)" }}>
          AI 驱动的文字叙事 RPG
        </p>
        <p className="text-xs italic" style={{ color: "#4a4a6a" }}>
          暴风雪夜，真相与你只有一墙之隔
        </p>
      </div>

      {/* Scenario Card */}
      <div
        className="w-full max-w-md rounded-lg p-6 mb-8 border"
        style={{ backgroundColor: "var(--color-surface)", borderColor: "var(--color-surface-light)" }}
      >
        <h2 className="text-2xl font-semibold mb-2">风暴停电夜</h2>
        <p className="text-sm leading-relaxed" style={{ color: "var(--color-text-dim)" }}>
          暴风雪夜，你被困在一座山间旅馆。灯突然熄灭，老板失踪，备用电源被破坏，通讯中断。
          你需要在天亮前查明真相，并活着离开这里。
        </p>
        <div className="mt-4 flex gap-3 text-xs" style={{ color: "var(--color-text-dim)" }}>
          <span className="px-2 py-1 rounded" style={{ backgroundColor: "var(--color-surface-light)" }}>单人模式</span>
          <span className="px-2 py-1 rounded" style={{ backgroundColor: "var(--color-surface-light)" }}>约 30-60 分钟</span>
          <span className="px-2 py-1 rounded" style={{ backgroundColor: "var(--color-surface-light)" }}>悬疑生存</span>
        </div>
      </div>

      {/* LLM Config */}
      <div
        className="w-full max-w-md rounded-lg p-6 mb-8 border"
        style={{ backgroundColor: "var(--color-surface)", borderColor: "var(--color-surface-light)" }}
      >
        <h3 className="text-sm font-semibold mb-4" style={{ color: "var(--color-text-dim)" }}>
          AI 叙事引擎配置（可选）
        </h3>

        <div className="space-y-3">
          <div>
            <label className="block text-xs mb-1" style={{ color: "var(--color-text-dim)" }}>Provider</label>
            <select
              value={llmConfig.provider}
              onChange={(e) => handleProviderChange(e.target.value as LLMConfig["provider"])}
              className="w-full px-3 py-2 rounded text-sm"
              style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text)" }}
            >
              <option value="none">无（使用原始文本）</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
              <option value="ollama">Ollama（本地）</option>
            </select>
          </div>

          {llmConfig.provider !== "none" && (
            <>
              {/* Model selection */}
              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--color-text-dim)" }}>Model</label>
                {llmConfig.provider === "ollama" && ollamaModels.length > 0 ? (
                  <select
                    value={llmConfig.model}
                    onChange={(e) => setLlmConfig((prev) => ({ ...prev, model: e.target.value }))}
                    className="w-full px-3 py-2 rounded text-sm"
                    style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text)" }}
                  >
                    {ollamaModels.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} ({m.size})
                      </option>
                    ))}
                  </select>
                ) : llmConfig.provider === "ollama" && ollamaLoading ? (
                  <div className="px-3 py-2 rounded text-sm" style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text-dim)" }}>
                    正在检测本地模型...
                  </div>
                ) : llmConfig.provider === "gemini" ? (
                  <select
                    value={llmConfig.model}
                    onChange={(e) => setLlmConfig((prev) => ({ ...prev, model: e.target.value }))}
                    className="w-full px-3 py-2 rounded text-sm"
                    style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text)" }}
                  >
                    <option value="gemini-2.5-flash">gemini-2.5-flash ★ 推荐（快、稳、便宜）</option>
                    <option value="gemini-2.5-pro">gemini-2.5-pro（旗舰，贵 8 倍）</option>
                    <option value="gemini-3-flash-preview">gemini-3-flash-preview（新但有隐性费用风险）</option>
                    <option value="gemini-3.1-flash-lite-preview">gemini-3.1-flash-lite-preview（最便宜，效果待验证）</option>
                  </select>
                ) : (
                  <input
                    type="text"
                    value={llmConfig.model}
                    onChange={(e) => setLlmConfig((prev) => ({ ...prev, model: e.target.value }))}
                    className="w-full px-3 py-2 rounded text-sm"
                    style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text)" }}
                  />
                )}
              </div>

              {/* API Key (not for Ollama) */}
              {llmConfig.provider !== "ollama" && (
                <div>
                  <label className="block text-xs mb-1" style={{ color: "var(--color-text-dim)" }}>API Key</label>
                  <input
                    type="password"
                    value={llmConfig.apiKey}
                    onChange={(e) => setLlmConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                    placeholder="sk-..."
                    className="w-full px-3 py-2 rounded text-sm"
                    style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text)" }}
                  />
                </div>
              )}

              {/* Base URL (not for Gemini) */}
              {llmConfig.provider !== "gemini" && <div>
                <label className="block text-xs mb-1" style={{ color: "var(--color-text-dim)" }}>Base URL</label>
                <input
                  type="text"
                  value={llmConfig.baseUrl}
                  onChange={(e) => {
                    setLlmConfig((prev) => ({ ...prev, baseUrl: e.target.value }));
                    if (llmConfig.provider === "ollama") {
                      fetchOllamaModels(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 rounded text-sm"
                  style={{ backgroundColor: "var(--color-surface-light)", color: "var(--color-text)" }}
                />
              </div>}
            </>
          )}

          {/* Connection Status */}
          <div className="pt-2">
            {checking ? (
              <div className="flex items-center gap-2 text-xs" style={{ color: "var(--color-text-dim)" }}>
                <span className="inline-block w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: "var(--color-warning)" }} />
                检测连接中...
              </div>
            ) : checkResult ? (
              <div className="flex items-center gap-2 text-xs">
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: checkResult.ok ? "var(--color-success)" : "var(--color-accent)" }}
                />
                <span style={{ color: checkResult.ok ? "var(--color-success)" : "var(--color-accent)" }}>
                  {checkResult.message}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Start Button or Loading */}
      {loading ? (
        <div className="text-center space-y-4">
          <div className="flex justify-center">
            <div
              className="w-8 h-8 border-2 rounded-full animate-spin"
              style={{ borderColor: "var(--color-surface-light)", borderTopColor: "var(--color-accent)" }}
            />
          </div>
          <p className="text-sm transition-opacity duration-500" style={{ color: "var(--color-text-dim)" }}>
            {loadingMessage}
          </p>
        </div>
      ) : (
        <button
          onClick={handleStart}
          className="px-8 py-3 rounded-lg text-lg font-semibold transition-all duration-200 cursor-pointer"
          style={{
            backgroundColor: "var(--color-accent)",
            color: "var(--color-text)",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--color-accent-dim)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "var(--color-accent)")}
        >
          开始调查
        </button>
      )}

      {/* Credits */}
      <p className="mt-12 text-[10px] text-center" style={{ color: "#2a2a44" }}>
        Powered by StoryForge Engine + Gemini / Claude
      </p>
    </div>
  );
}
