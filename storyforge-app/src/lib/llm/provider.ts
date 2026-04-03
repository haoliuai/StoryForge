import type { LLMProvider, LLMConfig } from "@/lib/types/llm";
import { createOpenAIProvider } from "./openai";
import { createAnthropicProvider } from "./anthropic";
import { createOllamaProvider } from "./ollama";
import { createGeminiProvider } from "./gemini";

export function createLLMProvider(config: LLMConfig): LLMProvider | null {
  if (config.provider === "none") return null;

  switch (config.provider) {
    case "openai":
      return createOpenAIProvider(config);
    case "anthropic":
      return createAnthropicProvider(config);
    case "ollama":
      return createOllamaProvider(config);
    case "gemini":
      return createGeminiProvider(config);
    default:
      return null;
  }
}
