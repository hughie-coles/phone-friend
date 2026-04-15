// src/backend/media/media-runtime.ts
import type { SpeechAdapter, TranscriptionSession } from '../speech/speech-adapter.js';
import type { ConversationRuntime, TranscriptEntry } from '../runtime/conversation-runtime.js';
import type { EventPublisher } from '../events/event-publisher.js';
import type { CallSession } from '../calls/call-session.js';
import { TurnManager } from '../runtime/turn-manager.js';
import {
  DISCLOSURE_MESSAGE,
  SILENCE_REPROMPT,
  CLOSING_COMPLETED,
  CLOSING_DECLINED,
  CLOSING_ASKED_TO_END,
  CLOSING_DO_NOT_CONTACT,
  CLOSING_UNPRODUCTIVE,
} from '../../shared/constants/templates.js';

export interface MediaRuntimeConfig {
  session: CallSession;
  speechAdapter: SpeechAdapter;
  conversationRuntime: ConversationRuntime;
  publisher: EventPublisher;
  onCallEnd: (endReason: string) => void;
  sendAudio: (chunk: Buffer) => void;
}

export class MediaRuntime {
  private history: TranscriptEntry[] = [];
  private turnManager: TurnManager;
  private transcriptionSession: TranscriptionSession | undefined;
  private activeTurnId: string | undefined;
  private abortedTurnId: string | undefined;
  private pendingEndCall: string | undefined;

  constructor(private cfg: MediaRuntimeConfig) {
    const session = cfg.session;

    this.turnManager = new TurnManager(
      {
        greetingTimeoutSeconds: session.config.greetingTimeoutSeconds,
        postTurnSilenceSeconds: session.config.postTurnSilenceSeconds,
      },
      {
        onGenerate: async (trigger, turnId) => {
          this.activeTurnId = turnId;
          // Reset per-turn state. If a previous end-call utterance was interrupted,
          // the callee barge-in cancels the pending termination — the new turn takes over.
          this.pendingEndCall = undefined;
          cfg.publisher.publish({
            type: 'agent.generation_started',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: turnId,
            trigger,
          });

          const result = await cfg.conversationRuntime.generateResponse({
            callId: session.callId,
            objective: session.config.objective,
            prompt: session.config.prompt,
            history: this.history,
            turnTrigger: trigger,
          });

          cfg.publisher.publish({
            type: 'agent.generation_completed',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: turnId,
            text: result.text,
            should_end_call: result.shouldEndCall,
            end_reason: result.endReason,
          });

          if (result.shouldEndCall) {
            this.pendingEndCall = result.endReason ?? 'agent_completed';
            return this.resolveClosingTemplate(result.endReason);
          }

          return result.text;
        },

        onSpeak: async (text, turnId) => {
          cfg.publisher.publish({
            type: 'agent.speaking_started',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: turnId,
            text,
          });

          this.addToHistory('agent', text);
          cfg.publisher.publish({
            type: 'transcript.finalized',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            speaker: 'agent',
            text,
            final: true,
          });

          for await (const chunk of cfg.speechAdapter.synthesize(text, session.config.voice)) {
            if (this.abortedTurnId === turnId) break;
            cfg.sendAudio(chunk);
          }

          if (this.pendingEndCall && this.abortedTurnId !== turnId) {
            const reason = this.pendingEndCall;
            this.pendingEndCall = undefined;
            cfg.onCallEnd(reason);
          }
        },

        onInterrupt: (turnId) => {
          this.abortedTurnId = turnId;
          cfg.publisher.publish({
            type: 'agent.speaking_interrupted',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: turnId,
            reason: 'callee_barge_in',
          });
        },

        onSilenceReprompt: async () => {
          const repromptTurnId = `turn_reprompt_${Date.now()}`;
          cfg.publisher.publish({
            type: 'agent.speaking_started',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: repromptTurnId,
            text: SILENCE_REPROMPT,
          });
          for await (const chunk of cfg.speechAdapter.synthesize(SILENCE_REPROMPT, session.config.voice)) {
            cfg.sendAudio(chunk);
          }
        },

        onEndCall: (reason) => {
          cfg.onCallEnd(reason);
        },
      },
    );
  }

  start(): void {
    const session = this.cfg.session;
    if (session.config.disclosure) {
      session.transitionTo('DISCLOSURE_PLAYING');
      this.cfg.publisher.publish({
        type: 'call.state_changed',
        call_id: session.callId,
        timestamp: new Date().toISOString(),
        state: 'DISCLOSURE_PLAYING',
        previous_state: 'ANSWERED',
      });
      void this.playDisclosure();
    } else {
      session.transitionTo('ACTIVE');
      this.cfg.publisher.publish({
        type: 'call.state_changed',
        call_id: session.callId,
        timestamp: new Date().toISOString(),
        state: 'ACTIVE',
        previous_state: 'ANSWERED',
      });
      this.startConversation();
    }
  }

  private async playDisclosure(): Promise<void> {
    const session = this.cfg.session;
    const text = DISCLOSURE_MESSAGE;
    this.addToHistory('system', text);
    this.cfg.publisher.publish({
      type: 'transcript.finalized',
      call_id: session.callId,
      timestamp: new Date().toISOString(),
      speaker: 'system',
      text,
      final: true,
    });
    for await (const chunk of this.cfg.speechAdapter.synthesize(text, session.config.voice)) {
      this.cfg.sendAudio(chunk);
    }
    session.transitionTo('ACTIVE');
    this.cfg.publisher.publish({
      type: 'call.state_changed',
      call_id: session.callId,
      timestamp: new Date().toISOString(),
      state: 'ACTIVE',
      previous_state: 'DISCLOSURE_PLAYING',
    });
    this.startConversation();
  }

  private startConversation(): void {
    this.turnManager.startGreetingWindow();
  }

  receiveAudio(chunk: Buffer): void {
    this.transcriptionSession?.sendAudio(chunk);
  }

  startTranscription(): void {
    const session = this.cfg.session;
    let greetingWindowOpen = true;
    setTimeout(() => { greetingWindowOpen = false; }, session.config.greetingTimeoutSeconds * 1000);

    this.transcriptionSession = this.cfg.speechAdapter.startTranscription(
      session.callId,
      (segment) => {
        if (!segment.final) {
          if (session.config.captionMode === 'partial') {
            this.cfg.publisher.publish({
              type: 'transcript.segment',
              call_id: session.callId,
              timestamp: segment.timestamp,
              speaker: 'callee',
              text: segment.text,
              final: false,
            });
          }
          return;
        }

        this.addToHistory('callee', segment.text);
        this.cfg.publisher.publish({
          type: 'transcript.finalized',
          call_id: session.callId,
          timestamp: segment.timestamp,
          speaker: 'callee',
          text: segment.text,
          final: true,
        });

        void this.turnManager.onCalleeUtterance(segment.text, greetingWindowOpen);
      },
    );
  }

  private addToHistory(speaker: 'agent' | 'callee' | 'system', text: string): void {
    this.history.push({ speaker, text, timestamp: new Date().toISOString() });
  }

  private resolveClosingTemplate(endReason?: string): string {
    switch (endReason) {
      case 'recipient_declined': return CLOSING_DECLINED;
      case 'recipient_asked_to_end': return CLOSING_ASKED_TO_END;
      case 'do_not_contact': return CLOSING_DO_NOT_CONTACT;
      case 'irrecoverable': return CLOSING_UNPRODUCTIVE;
      default: return CLOSING_COMPLETED;
    }
  }

  dispose(): void {
    // Abort any in-flight synthesis so onSpeak's for-await loop exits cleanly.
    this.abortedTurnId = this.activeTurnId;
    this.pendingEndCall = undefined;
    this.transcriptionSession?.close();
    this.turnManager.dispose();
  }
}
