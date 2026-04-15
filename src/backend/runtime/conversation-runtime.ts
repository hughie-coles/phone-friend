import type { Speaker, TurnTrigger } from '../../shared/schema/events.js';

export interface TranscriptEntry {
  speaker: Speaker;
  text: string;
  timestamp: string;
}

export interface ConversationContext {
  callId: string;
  objective: string;
  prompt?: string;
  history: TranscriptEntry[];
  turnTrigger: TurnTrigger;
}

export interface TurnResult {
  text: string;
  shouldEndCall: boolean;
  endReason?: string;
}

export interface ConversationRuntime {
  generateResponse(ctx: ConversationContext): Promise<TurnResult>;
}
