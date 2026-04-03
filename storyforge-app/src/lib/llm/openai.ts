import type { LLMProvider, LLMConfig } from "@/lib/types/llm";
import { logTokenUsage } from "./token-tracker";

export function createOpenAIProvider(config: LLMConfig): LLMProvider {
  return {
    id: "openai",
    name: `OpenAI ${config.model}`,
    async generate(prompt: string, systemPrompt: string): Promise<string> {
      const baseUrl = config.baseUrl || "https://api.openai.com/v1";
      const start = Date.now();

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model || "gpt-4o-mini",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
          temperature: config.temperature ?? 0.7,
          max_tokens: 300,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`OpenAI API error ${res.status}: ${err}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      // Log token usage
      if (data.usage) {
        logTokenUsage({
          provider: "openai",
          model: config.model || "gpt-4o-mini",
          purpose: "narration",
          usage: {
            promptTokens: data.usage.prompt_tokens || 0,
            completionTokens: data.usage.completion_tokens || 0,
            totalTokens: data.usage.total_tokens || 0,
          },
          latencyMs,
        });
      }

      return data.choices?.[0]?.message?.content || "";
    },
  };
}
