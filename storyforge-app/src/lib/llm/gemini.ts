import type { LLMProvider, LLMConfig } from "@/lib/types/llm";
import { logTokenUsage } from "./token-tracker";

export function createGeminiProvider(config: LLMConfig): LLMProvider {
  return {
    id: "gemini",
    name: `Gemini ${config.model}`,
    async generate(prompt: string, systemPrompt: string): Promise<string> {
      const model = config.model || "gemini-2.5-flash";
      const apiKey = config.apiKey;
      const start = Date.now();

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            system_instruction: {
              parts: [{ text: systemPrompt }],
            },
            contents: [
              {
                role: "user",
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              temperature: config.temperature ?? 0.7,
              maxOutputTokens: 2000,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
        }
      );

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`Gemini API error ${res.status}: ${err}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      // Log token usage
      if (data.usageMetadata) {
        logTokenUsage({
          provider: "gemini",
          model,
          purpose: "narration",
          usage: {
            promptTokens: data.usageMetadata.promptTokenCount || 0,
            completionTokens: data.usageMetadata.candidatesTokenCount || 0,
            totalTokens: data.usageMetadata.totalTokenCount || 0,
          },
          latencyMs,
        });
      }

      // Extract text from Gemini response
      const candidate = data.candidates?.[0];
      if (!candidate?.content?.parts?.[0]?.text) {
        throw new Error("Gemini returned empty response");
      }
      return candidate.content.parts[0].text;
    },
  };
}
