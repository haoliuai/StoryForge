import type { LLMProvider, LLMConfig } from "@/lib/types/llm";
import { logTokenUsage } from "./token-tracker";

export function createOllamaProvider(config: LLMConfig): LLMProvider {
  return {
    id: "ollama",
    name: `Ollama ${config.model}`,
    async generate(prompt: string, systemPrompt: string): Promise<string> {
      const baseUrl = config.baseUrl || "http://localhost:11434";
      const start = Date.now();

      const res = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: config.model || "llama3",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
          stream: false,
          format: "json",
          options: {
            temperature: config.temperature ?? 0.7,
            num_predict: 1000,
          },
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`Ollama API error ${res.status}: ${err}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      // Ollama provides eval_count and prompt_eval_count
      logTokenUsage({
        provider: "ollama",
        model: config.model || "llama3",
        purpose: "narration",
        usage: {
          promptTokens: data.prompt_eval_count || 0,
          completionTokens: data.eval_count || 0,
          totalTokens: (data.prompt_eval_count || 0) + (data.eval_count || 0),
        },
        latencyMs,
      });

      // Strip thinking tags from models like qwen3 that use <think>...</think>
      const raw = data.message?.content || "";
      return raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    },
  };
}
