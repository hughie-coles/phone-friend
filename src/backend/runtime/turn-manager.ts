import type { TurnTrigger } from '../../shared/schema/events.js';

type TurnState = 'IDLE' | 'GENERATING' | 'SPEAKING' | 'INTERRUPTED' | 'FAILED';

export interface TurnManagerConfig {
  greetingTimeoutSeconds: number;
  postTurnSilenceSeconds: number;
  postSpeakCooldownSeconds: number;
}

export interface TurnManagerCallbacks {
  onTurn: (trigger: TurnTrigger, turnId: string, setSpeaking: () => void) => Promise<void>;
  onInterrupt: (turnId: string) => void;
  onSilenceReprompt: () => Promise<void>;
  onEndCall: (reason: string) => void;
}

export class TurnManager {
  private state: TurnState = 'IDLE';
  private currentTurnId: string | undefined;
  private greetingWindowActive = false;
  private greetingTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceRepromptFiredForCurrentTurn = false;
  private postSpeakCooldownActive = false;
  private postSpeakCooldownTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private config: TurnManagerConfig,
    private callbacks: TurnManagerCallbacks,
  ) {}

  startGreetingWindow(): void {
    this.greetingWindowActive = true;
    this.greetingTimer = setTimeout(() => {
      this.greetingWindowActive = false;
      if (this.state === 'IDLE') {
        void this.triggerGeneration('greeting_timeout');
      }
    }, this.config.greetingTimeoutSeconds * 1000);
  }

  onCalleeBargeIn(): void {
    clearTimeout(this.silenceTimer);
    if (this.state === 'SPEAKING' && this.currentTurnId) {
      this.callbacks.onInterrupt(this.currentTurnId);
      this.state = 'INTERRUPTED';
    }
  }

  async onCalleeUtterance(text: string, isFromGreetingWindow: boolean): Promise<void> {
    process.stderr.write(`[TurnManager] onCalleeUtterance state=${this.state} cooldown=${this.postSpeakCooldownActive} text="${text.slice(0, 50)}"\n`);
    clearTimeout(this.silenceTimer);
    if (this.postSpeakCooldownActive) return;
    if (this.greetingWindowActive && isFromGreetingWindow) {
      clearTimeout(this.greetingTimer);
      this.greetingWindowActive = false;
    }
    clearTimeout(this.silenceTimer);
    this.silenceRepromptFiredForCurrentTurn = false;

    if (this.state === 'SPEAKING' && this.currentTurnId) {
      this.callbacks.onInterrupt(this.currentTurnId);
      this.state = 'INTERRUPTED';
    }

    if (this.state === 'IDLE' || this.state === 'INTERRUPTED') {
      await this.triggerGeneration('callee_utterance');
    }
  }

  private async triggerGeneration(trigger: TurnTrigger): Promise<void> {
    const turnId = `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    this.currentTurnId = turnId;
    this.state = 'GENERATING';
    process.stderr.write(`[TurnManager] triggerGeneration trigger=${trigger} turnId=${turnId}\n`);

    try {
      await this.callbacks.onTurn(trigger, turnId, () => {
        if (this.state === 'GENERATING' && this.currentTurnId === turnId) {
          this.state = 'SPEAKING';
        }
      });
    } catch (err) {
      console.error('[TurnManager] turn failed:', err);
      this.state = 'FAILED';
      this.callbacks.onEndCall('media_error');
      return;
    }

    const stateAfter = this.state as TurnState;
    if (this.currentTurnId === turnId && stateAfter !== 'INTERRUPTED' && stateAfter !== 'FAILED') {
      this.state = 'IDLE';
      this.startPostSpeakCooldown();
      this.startSilenceTimer();
    }
  }

  private startPostSpeakCooldown(): void {
    this.postSpeakCooldownActive = true;
    clearTimeout(this.postSpeakCooldownTimer);
    this.postSpeakCooldownTimer = setTimeout(() => {
      this.postSpeakCooldownActive = false;
    }, this.config.postSpeakCooldownSeconds * 1000);
  }

  private startSilenceTimer(): void {
    this.silenceRepromptFiredForCurrentTurn = false;
    this.silenceTimer = setTimeout(() => { void this.fireSilenceReprompt(); }, this.config.postTurnSilenceSeconds * 1000);
  }

  private async fireSilenceReprompt(): Promise<void> {
    if (this.state !== 'IDLE' || this.silenceRepromptFiredForCurrentTurn) return;
    this.silenceRepromptFiredForCurrentTurn = true;

    const repromptId = `turn_reprompt_${Date.now()}`;
    this.currentTurnId = repromptId;
    this.state = 'SPEAKING';
    process.stderr.write(`[TurnManager] fireSilenceReprompt repromptId=${repromptId}\n`);

    try {
      await this.callbacks.onSilenceReprompt();
    } catch (err) {
      console.error('[TurnManager] silence reprompt failed:', err);
    }

    if (this.state === 'SPEAKING' && this.currentTurnId === repromptId) {
      this.state = 'IDLE';
    }
  }

  dispose(): void {
    clearTimeout(this.greetingTimer);
    clearTimeout(this.silenceTimer);
    clearTimeout(this.postSpeakCooldownTimer);
  }
}
