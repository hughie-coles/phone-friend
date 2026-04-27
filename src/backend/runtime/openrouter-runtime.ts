import OpenAI from 'openai';
import type { ChatCompletionTool } from 'openai/resources/chat/completions.js';
import { buildPrompt } from './prompt-builder.js';
import type { ConversationRuntime, ConversationContext, TurnResult, StreamedTurn } from './conversation-runtime.js';
import { JsonTextExtractor } from './conversation-runtime.js';

const RESPONSE_TOOL: ChatCompletionTool = {
  type: 'function',
  function: {
    name: 'conversation_response',
    description: 'Produce the next spoken response for the phone conversation turn',
    parameters: {
      type: 'object',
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
  },
};

export interface OpenRouterRuntimeOptions {
  apiKey?: string;
  model?: string;
  baseURL?: string;
  client?: OpenAI;
}

export class OpenRouterRuntime implements ConversationRuntime {
  private client: OpenAI;
  private model: string;

  constructor(options: OpenRouterRuntimeOptions = {}) {
    this.client = options.client ?? new OpenAI({
      apiKey: options.apiKey ?? process.env.OPENROUTER_API_KEY,
      baseURL: options.baseURL ?? 'https://openrouter.ai/api/v1',
      defaultHeaders: {
        'HTTP-Referer': process.env.OPENROUTER_SITE_URL ?? '',
        'X-Title': 'phone-friend',
      },
    });
    this.model = options.model ?? process.env.OPENROUTER_MODEL ?? 'arcee-ai/trinity-large-preview:free';
  }

  async generateResponse(ctx: ConversationContext): Promise<TurnResult> {
    const promptText = buildPrompt({
      objective: ctx.objective,
      prompt: ctx.prompt,
      history: ctx.history,
      turnTrigger: ctx.turnTrigger,
    });

    const response = await this.client.chat.completions.create({
      model: this.model,
      max_tokens: 512,
      tools: [RESPONSE_TOOL],
      tool_choice: { type: 'function', function: { name: 'conversation_response' } },
      messages: [{ role: 'user', content: promptText }],
    });

    const toolCall = response.choices[0]?.message?.tool_calls?.[0];
    if (!toolCall || !('function' in toolCall)) throw new Error('Model did not return a tool call response');

    const input = JSON.parse((toolCall as { function: { arguments: string } }).function.arguments) as {
      text: string;
      should_end_call: boolean;
      end_reason?: string;
    };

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
    let fullArgs = '';
    let resolveResult!: (r: TurnResult) => void;
    let rejectResult!: (e: unknown) => void;
    const result = new Promise<TurnResult>((res, rej) => { resolveResult = res; rejectResult = rej; });

    const self = this;
    const textChunks = (async function* () {
      try {
        const stream = await self.client.chat.completions.create({
          model: self.model,
          max_tokens: 512,
          tools: [RESPONSE_TOOL],
          tool_choice: { type: 'function', function: { name: 'conversation_response' } },
          stream: true as const,
          messages: [{ role: 'user', content: promptText }],
        });
        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta?.tool_calls?.[0]?.function?.arguments ?? '';
          if (delta) {
            fullArgs += delta;
            const text = extractor.feed(delta);
            if (text) yield text;
          }
        }
        const input = JSON.parse(fullArgs) as { text: string; should_end_call: boolean; end_reason?: string };
        resolveResult({ text: input.text, shouldEndCall: input.should_end_call, endReason: input.end_reason });
      } catch (e) {
        rejectResult(e);
        throw e;
      }
    })();

    return { textChunks, result };
  }
}
