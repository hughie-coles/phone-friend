// src/backend/media/media-runtime.ts
import type { SpeechAdapter, TranscriptionSession } from '../speech/speech-adapter.js';
import type { ConversationRuntime, TranscriptEntry } from '../runtime/conversation-runtime.js';
import { popSentences } from '../runtime/conversation-runtime.js';
import type { EventPublisher } from '../events/event-publisher.js';
import type { CallSession } from '../calls/call-session.js';
import { TurnManager } from '../runtime/turn-manager.js';
import {
  DISCLOSURE_MESSAGE,
  SILENCE_REPROMPT,
} from '../../shared/constants/templates.js';

export interface MediaRuntimeConfig {
  session: CallSession;
  speechAdapter: SpeechAdapter;
  conversationRuntime: ConversationRuntime;
  publisher: EventPublisher;
  onCallEnd: (endReason: string) => void;
  sendAudio: (chunk: Buffer) => void;
  clearAudio: () => void;
}

export class MediaRuntime {
  private history: TranscriptEntry[] = [];
  private turnManager: TurnManager;
  private transcriptionSession: TranscriptionSession | undefined;
  private activeTurnId: string | undefined;
  private abortedTurnId: string | undefined;
  private lastSttFinalAt = 0;

  constructor(private cfg: MediaRuntimeConfig) {
    const session = cfg.session;

    this.turnManager = new TurnManager(
      {
        greetingTimeoutSeconds: session.config.greetingTimeoutSeconds,
        postTurnSilenceSeconds: session.config.postTurnSilenceSeconds,
        postSpeakCooldownSeconds: 0.5,
      },
      {
        onTurn: async (trigger, turnId, setSpeaking) => {
          this.activeTurnId = turnId;
          const turnStart = Date.now();
          const sttGapMs = this.lastSttFinalAt ? turnStart - this.lastSttFinalAt : null;
          process.stderr.write(`[Latency] turn start turnId=${turnId} trigger=${trigger}${sttGapMs !== null ? ` sttGap=${sttGapMs}ms` : ''}\n`);

          cfg.publisher.publish({
            type: 'agent.generation_started',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: turnId,
            trigger,
          });

          const { textChunks, result } = cfg.conversationRuntime.streamResponse({
            callId: session.callId,
            objective: session.config.objective,
            prompt: session.config.prompt,
            history: this.history,
            turnTrigger: trigger,
          });
          // Prevent unhandled rejection if llmTask fails before result is awaited below
          void result.catch(() => {});

          let pendingText = '';
          let totalBytesSent = 0;
          let speakingStarted = false;
          let firstAudioSent = false;

          const speakSentence = async (sentence: string): Promise<void> => {
            if (!speakingStarted) {
              setSpeaking();
              speakingStarted = true;
            }
            const ttsStart = Date.now();
            let ttsFirstChunk = true;
            for await (const chunk of cfg.speechAdapter.synthesize(sentence, session.config.voice)) {
              if (this.abortedTurnId === turnId) return;
              if (ttsFirstChunk) {
                ttsFirstChunk = false;
                process.stderr.write(`[Latency] TTS synthesis turnId=${turnId} ttsMs=${Date.now() - ttsStart}ms\n`);
              }
              if (!firstAudioSent) {
                firstAudioSent = true;
                const e2eMs = this.lastSttFinalAt ? Date.now() - this.lastSttFinalAt : null;
                process.stderr.write(`[Latency] TTS first audio turnId=${turnId} fromTurnStart=${Date.now() - turnStart}ms${e2eMs !== null ? ` fromSttFinal=${e2eMs}ms` : ''}\n`);
              }
              totalBytesSent += chunk.length;
              cfg.sendAudio(chunk);
            }
          };

          const sentenceQueue: string[] = [];
          let llmDone = false;
          let firstTokenLogged = false;
          let firstSentenceLogged = false;

          const llmTask = (async () => {
            for await (const chunk of textChunks) {
              if (this.abortedTurnId === turnId) break;
              if (!firstTokenLogged) {
                firstTokenLogged = true;
                process.stderr.write(`[Latency] LLM first token turnId=${turnId} elapsed=${Date.now() - turnStart}ms\n`);
              }
              pendingText += chunk;
              const [sentences, remainder] = popSentences(pendingText);
              pendingText = remainder;
              if (!firstSentenceLogged && sentences.length > 0) {
                firstSentenceLogged = true;
                process.stderr.write(`[Latency] LLM first sentence turnId=${turnId} elapsed=${Date.now() - turnStart}ms\n`);
              }
              sentenceQueue.push(...sentences);
            }
            if (pendingText.trim() && this.abortedTurnId !== turnId) {
              sentenceQueue.push(pendingText.trim());
              pendingText = '';
            }
            llmDone = true;
          })();

          const ttsTask = (async () => {
            while (!llmDone || sentenceQueue.length > 0) {
              if (sentenceQueue.length > 0 && this.abortedTurnId !== turnId) {
                await speakSentence(sentenceQueue.shift()!);
              } else {
                await new Promise<void>(r => setTimeout(r, 10));
              }
            }
          })();

          await Promise.all([llmTask, ttsTask]);

          // Wait for buffered audio to finish playing (ulaw_8000 = 8000 bytes/sec)
          if (totalBytesSent > 0 && this.abortedTurnId !== turnId) {
            const playbackMs = Math.ceil(totalBytesSent / 8) + 200;
            const deadline = Date.now() + playbackMs;
            while (this.abortedTurnId !== turnId && Date.now() < deadline) {
              await new Promise<void>(r => setTimeout(r, Math.min(50, deadline - Date.now())));
            }
          }

          const turnResult = await result;

          cfg.publisher.publish({
            type: 'agent.generation_completed',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            turn_id: turnId,
            text: turnResult.text,
            should_end_call: turnResult.shouldEndCall,
            end_reason: turnResult.endReason,
          });

          this.addToHistory('agent', turnResult.text);
          cfg.publisher.publish({
            type: 'transcript.finalized',
            call_id: session.callId,
            timestamp: new Date().toISOString(),
            speaker: 'agent',
            text: turnResult.text,
            final: true,
          });

          if (turnResult.shouldEndCall && this.abortedTurnId !== turnId) {
            cfg.onCallEnd(turnResult.endReason ?? 'agent_completed');
          }
        },

        onInterrupt: (turnId) => {
          this.abortedTurnId = turnId;
          cfg.clearAudio();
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
          this.turnManager.onCalleeBargeIn();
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

        if (!segment.text.trim()) return;

        this.lastSttFinalAt = Date.now();
        process.stderr.write(`[Latency] STT final callId=${session.callId}\n`);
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

  dispose(): void {
    // Abort any in-flight synthesis so TTS loops exit cleanly.
    this.abortedTurnId = this.activeTurnId;
    this.transcriptionSession?.close();
    this.turnManager.dispose();
  }
}
