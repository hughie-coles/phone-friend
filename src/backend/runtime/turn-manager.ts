import type { TurnTrigger } from '../../shared/schema/events.js';

type TurnState = 'IDLE' | 'GENERATING' | 'SPEAKING' | 'INTERRUPTED' | 'FAILED';

export interface TurnManagerConfig {
  greetingTimeoutSeconds: number;
  postTurnSilenceSeconds: number;
}

export interface TurnManagerCallbacks {
  onGenerate: (trigger: TurnTrigger, turnId: string) => Promise<string>;
  onSpeak: (text: string, turnId: string) => Promise<void>;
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

  async onCalleeUtterance(text: string, isFromGreetingWindow: boolean): Promise<void> {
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

    try {
      const text = await this.callbacks.onGenerate(trigger, turnId);
      if (this.state !== 'GENERATING' || this.currentTurnId !== turnId) return;

      this.state = 'SPEAKING';
      await this.callbacks.onSpeak(text, turnId);

      if (this.state === 'SPEAKING' && this.currentTurnId === turnId) {
        this.state = 'IDLE';
        this.startSilenceTimer();
      }
    } catch (_err) {
      this.state = 'FAILED';
      this.callbacks.onEndCall('media_error');
    }
  }

  private startSilenceTimer(): void {
    this.silenceRepromptFiredForCurrentTurn = false;
    this.silenceTimer = setTimeout(async () => {
      if (this.state === 'IDLE' && !this.silenceRepromptFiredForCurrentTurn) {
        this.silenceRepromptFiredForCurrentTurn = true;
        await this.callbacks.onSilenceReprompt();
      }
    }, this.config.postTurnSilenceSeconds * 1000);
  }

  dispose(): void {
    clearTimeout(this.greetingTimer);
    clearTimeout(this.silenceTimer);
  }
}
