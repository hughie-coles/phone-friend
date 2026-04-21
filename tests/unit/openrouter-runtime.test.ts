import { describe, it, expect, vi } from 'vitest';
import { OpenRouterRuntime } from '../../src/backend/runtime/openrouter-runtime.js';
import type { ConversationContext } from '../../src/backend/runtime/conversation-runtime.js';

const makeContext = (overrides?: Partial<ConversationContext>): ConversationContext => ({
  callId: 'call-1',
  objective: 'Get a callback time',
  history: [],
  turnTrigger: 'greeting_timeout',
  ...overrides,
});

const makeMockClient = (toolCallArgs: object) => ({
  chat: {
    completions: {
      create: vi.fn().mockResolvedValue({
        choices: [{
          message: {
            tool_calls: [{
              function: { name: 'conversation_response', arguments: JSON.stringify(toolCallArgs) },
            }],
          },
        }],
      }),
    },
  },
});

describe('OpenRouterRuntime', () => {
  it('returns text and shouldEndCall=false from tool response', async () => {
    const client = makeMockClient({ text: 'Hello there!', should_end_call: false });
    const runtime = new OpenRouterRuntime({ client: client as any });
    const result = await runtime.generateResponse(makeContext());
    expect(result.text).toBe('Hello there!');
    expect(result.shouldEndCall).toBe(false);
    expect(result.endReason).toBeUndefined();
  });

  it('maps should_end_call=true with end_reason to TurnResult', async () => {
    const client = makeMockClient({ text: 'Goodbye!', should_end_call: true, end_reason: 'agent_completed' });
    const runtime = new OpenRouterRuntime({ client: client as any });
    const result = await runtime.generateResponse(makeContext());
    expect(result.shouldEndCall).toBe(true);
    expect(result.endReason).toBe('agent_completed');
  });

  it('throws when model returns no tool call', async () => {
    const client = {
      chat: { completions: { create: vi.fn().mockResolvedValue({ choices: [{ message: { tool_calls: [] } }] }) } },
    };
    const runtime = new OpenRouterRuntime({ client: client as any });
    await expect(runtime.generateResponse(makeContext())).rejects.toThrow('Model did not return a tool call response');
  });

  it('passes model option to chat.completions.create', async () => {
    const client = makeMockClient({ text: 'Hi', should_end_call: false });
    const runtime = new OpenRouterRuntime({ client: client as any, model: 'anthropic/claude-3.5-sonnet' });
    await runtime.generateResponse(makeContext());
    expect(client.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'anthropic/claude-3.5-sonnet' }),
    );
  });

  it('forces tool_choice to conversation_response function', async () => {
    const client = makeMockClient({ text: 'Hi', should_end_call: false });
    const runtime = new OpenRouterRuntime({ client: client as any });
    await runtime.generateResponse(makeContext());
    expect(client.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tool_choice: { type: 'function', function: { name: 'conversation_response' } },
      }),
    );
  });
});
