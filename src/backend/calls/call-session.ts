import { randomUUID } from 'node:crypto';
import type { CallState, EndReason, CaptionMode } from '../../shared/schema/events.js';
import { isTerminalState, transition } from './state-machine.js';

export interface CallSessionConfig {
  destination: string;
  from: string;
  voice: string;
  objective: string;
  prompt?: string;
  disclosure: boolean;
  transcript: boolean;
  recording: boolean;
  maxDurationSeconds: number;
  greetingTimeoutSeconds: number;
  postTurnSilenceSeconds: number;
  captionMode: CaptionMode;
}

export class CallSession {
  readonly callId: string;
  readonly config: CallSessionConfig;
  readonly startedAt: string;

  private _state: CallState = 'VALIDATING';
  private _endReason?: EndReason;
  private _answeredAt?: string;
  private _endedAt?: string;
  private _providerCallId?: string;

  constructor(config: CallSessionConfig, callId?: string) {
    this.callId = callId ?? `call_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    this.config = config;
    this.startedAt = new Date().toISOString();
  }

  get state(): CallState { return this._state; }
  get endReason(): EndReason | undefined { return this._endReason; }
  get answeredAt(): string | undefined { return this._answeredAt; }
  get endedAt(): string | undefined { return this._endedAt; }
  get providerCallId(): string | undefined { return this._providerCallId; }

  setProviderCallId(id: string): void {
    this._providerCallId = id;
  }

  transitionTo(next: CallState, endReason?: EndReason): void {
    this._state = transition(this._state, next);
    if (next === 'ANSWERED') this._answeredAt = new Date().toISOString();
    if (isTerminalState(next)) {
      this._endedAt = new Date().toISOString();
      if (endReason) this._endReason = endReason;
    }
  }

  isTerminal(): boolean {
    return isTerminalState(this._state);
  }

  durationSeconds(): number | undefined {
    if (!this._endedAt) return undefined;
    return Math.round(
      (new Date(this._endedAt).getTime() - new Date(this.startedAt).getTime()) / 1000,
    );
  }
}
