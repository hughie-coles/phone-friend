import { AnthropicRuntime } from './anthropic-runtime.js';
import { OpenRouterRuntime } from './openrouter-runtime.js';
import type { ConversationRuntime } from './conversation-runtime.js';

export function createRuntime(provider = process.env.LLM_PROVIDER ?? 'openrouter'): ConversationRuntime {
  switch (provider) {
    case 'anthropic':
      return new AnthropicRuntime();
    case 'openrouter':
      return new OpenRouterRuntime();
    default:
      throw new Error(`Unknown LLM_PROVIDER "${provider}". Supported values: anthropic, openrouter`);
  }
}
