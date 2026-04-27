import { AnthropicRuntime } from './anthropic-runtime.js';
import { OpenRouterRuntime } from './openrouter-runtime.js';
import type { ConversationRuntime } from './conversation-runtime.js';

export function createRuntime(provider = process.env.LLM_PROVIDER ?? 'anthropic'): ConversationRuntime {
  switch (provider) {
    case 'anthropic':
      return new AnthropicRuntime();
    case 'openrouter':
      return new OpenRouterRuntime();
    case 'groq':
      return new OpenRouterRuntime({
        apiKey: process.env.GROQ_API_KEY,
        model: process.env.GROQ_MODEL ?? 'meta-llama/llama-4-scout-17b-16e-instruct',
        baseURL: 'https://api.groq.com/openai/v1',
      });
    default:
      throw new Error(`Unknown LLM_PROVIDER "${provider}". Supported values: anthropic, openrouter, groq`);
  }
}
