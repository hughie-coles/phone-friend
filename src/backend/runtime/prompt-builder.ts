import { SYSTEM_RULES, HARD_CONSTRAINTS, DEFAULT_PROMPT } from '../../shared/constants/templates.js';
import type { TranscriptEntry } from './conversation-runtime.js';
import type { TurnTrigger } from '../../shared/schema/events.js';

export interface PromptInput {
  objective: string;
  prompt?: string;
  history: TranscriptEntry[];
  turnTrigger: TurnTrigger;
}

// Static prefix — suitable for system prompt caching
export function buildSystemPrompt(input: { objective: string; prompt?: string }): string {
  return [
    `SYSTEM RULES\n${SYSTEM_RULES}`,
    `ROLE / PERSONA\n${input.prompt ?? DEFAULT_PROMPT}`,
    `OBJECTIVE\n${input.objective}`,
    `HARD CONSTRAINTS\n${HARD_CONSTRAINTS}`,
  ].join('\n\n');
}

// Dynamic per-turn content — history + instruction
export function buildUserContent(input: { history: TranscriptEntry[]; turnTrigger: TurnTrigger }): string {
  const historyText = input.history.length > 0
    ? input.history.map(e => `${e.speaker}: ${e.text}`).join('\n')
    : '(none yet)';
  const turnInstruction = input.turnTrigger === 'greeting_timeout'
    ? 'No valid opening utterance was received from the callee. Start the conversation now.'
    : "Respond to the callee's latest utterance.";
  return `CONVERSATION HISTORY\n${historyText}\n\nTURN INSTRUCTION\n${turnInstruction}`;
}

// Combined for runtimes that don't support split system/user (e.g. OpenRouter)
export function buildPrompt(input: PromptInput): string {
  const historyText = input.history.length > 0
    ? input.history.map(e => `${e.speaker}: ${e.text}`).join('\n')
    : '(none yet)';

  const turnInstruction = input.turnTrigger === 'greeting_timeout'
    ? 'No valid opening utterance was received from the callee. Start the conversation now.'
    : "Respond to the callee's latest utterance.";

  return [
    `SYSTEM RULES\n${SYSTEM_RULES}`,
    `ROLE / PERSONA\n${input.prompt ?? DEFAULT_PROMPT}`,
    `OBJECTIVE\n${input.objective}`,
    `HARD CONSTRAINTS\n${HARD_CONSTRAINTS}`,
    `CONVERSATION HISTORY\n${historyText}`,
    `TURN INSTRUCTION\n${turnInstruction}`,
  ].join('\n\n');
}
