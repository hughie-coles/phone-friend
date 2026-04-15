import type { ConversationRuntime, ConversationContext, TurnResult } from '../../src/backend/runtime/conversation-runtime.js';

export class MockConversationRuntime implements ConversationRuntime {
  private responses: TurnResult[] = [];
  calls: ConversationContext[] = [];

  queueResponse(result: TurnResult): void {
    this.responses.push(result);
  }

  async generateResponse(ctx: ConversationContext): Promise<TurnResult> {
    this.calls.push(ctx);
    if (this.responses.length > 0) {
      return this.responses.shift()!;
    }
    return { text: 'Hello, how can I help you?', shouldEndCall: false };
  }
}
