export interface LLMProvider {
  id: string;
  name: string;
  generate(prompt: string, systemPrompt: string): Promise<string>;
}

export interface LLMConfig {
  provider: "openai" | "anthropic" | "ollama" | "gemini" | "none";
  model: string;
  apiKey?: string;
  baseUrl?: string;
  temperature?: number;
}
