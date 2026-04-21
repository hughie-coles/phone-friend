import Anthropic from '@anthropic-ai/sdk';
import { buildPrompt } from './prompt-builder.js';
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

export class AnthropicRuntime implements ConversationRuntime {
  private client: Anthropic;
  private model: string;

  constructor(options: AnthropicRuntimeOptions = {}) {
    this.client = new Anthropic({ apiKey: options.apiKey ?? process.env.ANTHROPIC_API_KEY });
    this.model = options.model ?? 'claude-sonnet-4-6';
  }

  async generateResponse(ctx: ConversationContext): Promise<TurnResult> {
    const promptText = buildPrompt({
      objective: ctx.objective,
      prompt: ctx.prompt,
      history: ctx.history,
      turnTrigger: ctx.turnTrigger,
    });

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 512,
      tools: [RESPONSE_TOOL],
      tool_choice: { type: 'any' },
      messages: [{ role: 'user', content: promptText }],
    });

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
    const promptText = buildPrompt({
      objective: ctx.objective,
      prompt: ctx.prompt,
      history: ctx.history,
      turnTrigger: ctx.turnTrigger,
    });
    const extractor = new JsonTextExtractor();

    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 512,
      tools: [RESPONSE_TOOL],
      tool_choice: { type: 'any' },
      messages: [{ role: 'user', content: promptText }],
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
      const toolUse = msg.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (!toolUse) throw new Error('No tool use in response');
      const input = toolUse.input as { text: string; should_end_call: boolean; end_reason?: string };
      return { text: input.text, shouldEndCall: input.should_end_call, endReason: input.end_reason };
    });

    return { textChunks, result };
  }
}
