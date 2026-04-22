import Anthropic from '@anthropic-ai/sdk';
import { buildSystemPrompt, buildUserContent } from './prompt-builder.js';
import type { ConversationRuntime, ConversationContext, TurnResult, StreamedTurn } from './conversation-runtime.js';
import { JsonTextExtractor } from './conversation-runtime.js';

const RESPONSE_TOOL: Anthropic.Tool = {
  name: 'conversation_response',
  description: 'Produce the next spoken response for the phone conversation turn',
  input_schema: {
    type: 'object' as const,
    properties: {
      text: {
        type: 'string',
        description: 'The text to speak to the callee. Keep it concise and conversational.',
      },
      should_end_call: {
        type: 'boolean',
        description: 'Set true only when the call should end after this utterance.',
      },
      end_reason: {
        type: 'string',
        description: 'Required when should_end_call is true. One of: agent_completed, recipient_declined, recipient_asked_to_end, do_not_contact, irrecoverable.',
      },
    },
    required: ['text', 'should_end_call'],
  },
};

export interface AnthropicRuntimeOptions {
  apiKey?: string;
  model?: string;
}

function logUsage(usage: Anthropic.Usage): void {
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const totalIn = usage.input_tokens + cacheWrite + cacheRead;
  process.stderr.write(
    `[Tokens] total_in=${totalIn} uncached=${usage.input_tokens} cache_write=${cacheWrite} cache_read=${cacheRead} output=${usage.output_tokens}\n`,
  );
}

export class AnthropicRuntime implements ConversationRuntime {
  private client: Anthropic;
  private model: string;

  constructor(options: AnthropicRuntimeOptions = {}) {
    this.client = new Anthropic({ apiKey: options.apiKey ?? process.env.ANTHROPIC_API_KEY });
    this.model = options.model ?? process.env.ANTHROPIC_MODEL ?? 'claude-haiku-4-5-20251001';
  }

  async generateResponse(ctx: ConversationContext): Promise<TurnResult> {
    const systemText = buildSystemPrompt({ objective: ctx.objective, prompt: ctx.prompt });
    const userContent = buildUserContent({ history: ctx.history, turnTrigger: ctx.turnTrigger });

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 512,
      system: [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }],
      tools: [RESPONSE_TOOL],
      tool_choice: { type: 'any' },
      messages: [{ role: 'user', content: userContent }],
    });

    logUsage(response.usage);

    const toolUse = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (!toolUse) throw new Error('Model did not return a tool use response');

    const input = toolUse.input as { text: string; should_end_call: boolean; end_reason?: string };
    return {
      text: input.text,
      shouldEndCall: input.should_end_call,
      endReason: input.end_reason,
    };
  }

  streamResponse(ctx: ConversationContext): StreamedTurn {
    const systemText = buildSystemPrompt({ objective: ctx.objective, prompt: ctx.prompt });
    const userContent = buildUserContent({ history: ctx.history, turnTrigger: ctx.turnTrigger });
    const extractor = new JsonTextExtractor();

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 512,
      system: [{ type: 'text', text: systemText, cache_control: { type: 'ephemeral' } }],
      tools: [RESPONSE_TOOL],
      tool_choice: { type: 'any' },
      messages: [{ role: 'user', content: userContent }],
    });

    const textChunks = (async function* () {
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
          const text = extractor.feed(event.delta.partial_json);
          if (text) yield text;
        }
      }
    })();

    const result = stream.finalMessage().then(msg => {
      logUsage(msg.usage);
      const toolUse = msg.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (!toolUse) throw new Error('No tool use in response');
      const input = toolUse.input as { text: string; should_end_call: boolean; end_reason?: string };
      return { text: input.text, shouldEndCall: input.should_end_call, endReason: input.end_reason };
    });

    return { textChunks, result };
  }
}
