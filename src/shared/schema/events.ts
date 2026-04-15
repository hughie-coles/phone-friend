export type CallState =
  | 'VALIDATING'
  | 'DIALING'
  | 'RINGING'
  | 'ANSWERED'
  | 'DISCLOSURE_PLAYING'
  | 'ACTIVE'
  | 'COMPLETED'
  | 'FAILED';

export type EndReason =
  | 'remote_hangup'
  | 'operator_hangup'
  | 'busy'
  | 'no_answer'
  | 'invalid_number'
  | 'provider_error'
  | 'media_error'
  | 'max_duration_reached'
  | 'compliance_block'
  | 'voicemail'
  | 'agent_completed';

export type Speaker = 'agent' | 'callee' | 'system';
export type TurnTrigger = 'callee_utterance' | 'greeting_timeout' | 'repair_followup';
export type CaptionMode = 'off' | 'final' | 'partial';

interface BaseEvent {
  type: string;
  call_id: string;
  timestamp: string;
}

export interface CallStateChangedEvent extends BaseEvent {
  type: 'call.state_changed';
  state: CallState;
  previous_state?: CallState;
}

export interface CallEndedEvent extends BaseEvent {
  type: 'call.ended';
  state: 'COMPLETED' | 'FAILED';
  end_reason: EndReason;
  duration_seconds?: number;
  message?: string;
}

export interface TranscriptSegmentEvent extends BaseEvent {
  type: 'transcript.segment';
  speaker: Speaker;
  text: string;
  final: false;
}

export interface TranscriptFinalizedEvent extends BaseEvent {
  type: 'transcript.finalized';
  speaker: Speaker;
  text: string;
  final: true;
}

export interface AgentGenerationStartedEvent extends BaseEvent {
  type: 'agent.generation_started';
  turn_id: string;
  trigger?: TurnTrigger;
}

export interface AgentGenerationCompletedEvent extends BaseEvent {
  type: 'agent.generation_completed';
  turn_id: string;
  text: string;
  should_end_call?: boolean;
  end_reason?: string;
}

export interface AgentSpeakingStartedEvent extends BaseEvent {
  type: 'agent.speaking_started';
  turn_id: string;
  text: string;
}

export interface AgentSpeakingInterruptedEvent extends BaseEvent {
  type: 'agent.speaking_interrupted';
  turn_id: string;
  reason?: 'callee_barge_in';
}

export interface MediaWarningEvent extends BaseEvent {
  type: 'media.warning';
  code: string;
  message: string;
}

export interface MediaErrorEvent extends BaseEvent {
  type: 'media.error';
  code: string;
  message: string;
}

export interface CallHeartbeatEvent extends BaseEvent {
  type: 'call.heartbeat';
}

export type CallEvent =
  | CallStateChangedEvent
  | CallEndedEvent
  | TranscriptSegmentEvent
  | TranscriptFinalizedEvent
  | AgentGenerationStartedEvent
  | AgentGenerationCompletedEvent
  | AgentSpeakingStartedEvent
  | AgentSpeakingInterruptedEvent
  | MediaWarningEvent
  | MediaErrorEvent
  | CallHeartbeatEvent;
