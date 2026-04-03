import type { LLMProvider, LLMConfig } from "@/lib/types/llm";
import { logTokenUsage } from "./token-tracker";

export function createAnthropicProvider(config: LLMConfig): LLMProvider {
  return {
    id: "anthropic",
    name: `Anthropic ${config.model}`,
    async generate(prompt: string, systemPrompt: string): Promise<string> {
      const baseUrl = config.baseUrl || "https://api.anthropic.com";
      const start = Date.now();

      const res = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey || "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: config.model || "claude-sonnet-4-20250514",
          max_tokens: 300,
          system: systemPrompt,
          messages: [
            { role: "user", content: prompt },
          ],
          temperature: config.temperature ?? 0.7,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`Anthropic API error ${res.status}: ${err}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      // Log token usage
      if (data.usage) {
        logTokenUsage({
          provider: "anthropic",
          model: config.model || "claude-sonnet-4-20250514",
          purpose: "narration",
          usage: {
            promptTokens: data.usage.input_tokens || 0,
            completionTokens: data.usage.output_tokens || 0,
            totalTokens: (data.usage.input_tokens || 0) + (data.usage.output_tokens || 0),
          },
          latencyMs,
        });
      }

      // Extract text from content blocks
      const content = data.content;
      if (Array.isArray(content)) {
        return content
          .filter((block: { type: string }) => block.type === "text")
          .map((block: { text: string }) => block.text)
          .join("");
      }
      return "";
    },
  };
}
